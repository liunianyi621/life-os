const notebookIconPaths={
  inbox:'<path d="M22 12h-6l-2 3h-4l-2-3H2m0 0 3.5-8h13l3.5 8v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/>',
  folder:'<path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 3h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2z"/>',
  briefcase:'<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M2 13a24 24 0 0 0 20 0M12 14v3"/>',
  camera:'<path d="M14 4h-4L8 7H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18z"/>',
  book:'<path d="M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0 0 4h13M4 19h15"/>',
  list:'<path d="M9 6h12M9 12h12M9 18h12M3 6h.01M3 12h.01M3 18h.01"/>',
  undo:'<path d="M9 14 4 9l5-5M4 9h10a5 5 0 0 1 0 10h-3"/>',
  grip:'<path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01"/>'
};
const notebookIconLabels={folder:'文件夹',briefcase:'公文包',camera:'相机',globe:'地球',book:'书本'};
const notebookIcon=name=>lucideIconSvg(name,notebookIconPaths[name]);
const notebookUI={project:null, editor:null, dirty:null, expanded:false, completed:false, sorting:false, editing:null,
  menu:null, press:null, suppressed:null, drag:null, refs:new Set()};
const notebookHost=()=>document.getElementById('workbenchList');
const notebookPage=()=>notebookHost().closest('.workbench-page');
const notebookProjects=()=>workbenchData().projects.filter(p=>p.status!=='deleted');
const notebookBook=()=>workbenchData().notebook;

function notebookButton(attribute,label,icon) {
  return `<button type="button" class="notebook-icon-button" ${attribute} aria-label="${label}" title="${label}">${icon}</button>`;
}
function notebookPreview(doc) {
  const headings=[],body=[];let pending=0;
  const visit=node=>{
    if(node.type==='workbench_task'){
      const task=wbTask(node.attrs.id);
      if(task){body.push(wbTaskName(task));if(wbEffectiveStatus(task)!=='completed')pending++;}
    }
    if(node.type==='todo'&&!node.attrs.checked&&node.content?.length)pending++;
    const text=node.content?.map(item=>item.text||'').join('').trim();
    if(text)(node.type==='heading'?headings:body).push(text);
    node.content?.forEach(visit);
  };
  visit(doc);
  return {lines:headings.length?headings:body,pending};
}
function notebookInboxRows() {
  const legacy=workbenchData().tasks.filter(t=>t.status!=='deleted'&&t.projectId===null)
    .map(t=>({id:t.id,text:wbTaskName(t),done:wbEffectiveStatus(t)==='completed',legacy:true}));
  return [...(notebookBook()?.inbox||[]),...legacy];
}
function notebookInboxRow(item) {
  const id=escapeAttr(item.id), legacy=item.legacy?' data-notebook-legacy':'';
  return `<div class="notebook-inbox-row" data-notebook-item="${id}"${legacy}>
    <button class="notebook-check" type="button" data-notebook-toggle aria-pressed="${item.done}" aria-label="${item.done?'恢复待办':'完成'}：${escapeAttr(item.text)}"></button>
    <button class="notebook-inbox-text" type="button" data-notebook-text title="${escapeAttr(item.text)}">${escapeHtml(item.text)}</button>
  </div>`;
}
function renderNotebookHome() {
  const host=notebookHost();
  if(host.dataset.notebookView!=='home'){
    host.dataset.notebookView='home';
    host.innerHTML=`<section class="notebook-inbox" aria-label="随手记">
      <div class="notebook-inbox-header"><h2>${notebookIcon('inbox')}随手记</h2><span data-notebook-count></span></div>
      <div data-notebook-rows></div>
      <form data-notebook-add class="notebook-inbox-add">
        <button type="submit" aria-label="添加随手记">${actionIcons.plus}</button>
        <input name="text" type="text" aria-label="想到什么就写下来" placeholder="想到什么就写下来" autocomplete="off" enterkeyhint="done" required>
      </form></section>
      <section class="notebook-projects"><div class="notebook-project-heading"><h2>项目</h2><button type="button" data-notebook-sort-done hidden>完成</button></div>
      <div class="notebook-bento"></div></section>`;
  }
  const items=notebookInboxRows(),open=items.filter(i=>!i.done),closed=items.filter(i=>i.done);
  host.querySelector('[data-notebook-count]').textContent=String(open.length);
  const rows=(notebookUI.expanded?open:open.slice(0,4)).map(notebookInboxRow).join('')
    +(open.length>4?`<button type="button" class="notebook-quiet" data-notebook-expand>${notebookUI.expanded?'收起':`展开其余 ${open.length-4} 条`}</button>`:'')
    +(closed.length?`<button type="button" class="notebook-quiet" data-notebook-completed aria-expanded="${notebookUI.completed}">已完成 ${closed.length}</button>`:'')
    +(notebookUI.completed?closed.map(notebookInboxRow).join(''):'');
  const rowsHost=host.querySelector('[data-notebook-rows]');
  if(!notebookUI.editing && rowsHost.dataset.rendered!==rows){rowsHost.innerHTML=rows;rowsHost.dataset.rendered=rows;}
  const grid=host.querySelector('.notebook-bento'), projects=notebookProjects();
  const cards=projects.map(project=>{
    const note=notebookProject(project),preview=notebookPreview(note.doc),id=escapeAttr(project.id);
    return `<article class="notebook-card${note.wide?' notebook-card-wide':''}" data-notebook-card="${id}">
      <button type="button" class="notebook-card-content" data-notebook-open="${id}"${notebookUI.sorting?' tabindex="-1"':''}>
        <span class="notebook-card-top">${notebookIcon(note.icon)}${preview.pending?`<small>${preview.pending} 项待办</small>`:''}</span>
        <strong>${escapeHtml(project.name)}</strong>
        ${preview.lines.length?`<span class="notebook-preview">${preview.lines.slice(0,note.wide?3:1).map(escapeHtml).join(' · ')}</span>`:''}
      </button>
      ${notebookUI.sorting?notebookButton('data-notebook-handle','拖动排序，可用方向键',notebookIcon('grip')):''}
    </article>`;
  }).join('');
  if(!notebookUI.drag && grid.dataset.rendered!==cards){grid.innerHTML=cards;grid.dataset.rendered=cards;}
  grid.classList.toggle('notebook-sorting',notebookUI.sorting);
  host.querySelector('[data-notebook-sort-done]').hidden=!notebookUI.sorting;
}
function saveNotebookDraft() {
  if(!notebookUI.dirty)return true;
  const draft=notebookUI.dirty;
  try{
    const project=notebookProjects().find(p=>p.id===draft.id);
    if(!project || JSON.stringify(notebookProject(project).doc)!==notebookUI.savedDoc)throw Error('笔记已在其他操作中修改，未覆盖原记录');
    editNotebookProject(draft.id,note=>{note.doc=draft.doc;});
    notebookUI.savedDoc=JSON.stringify(draft.doc);
    notebookUI.dirty=null;
    notebookHost().querySelector('[data-notebook-save-error]').hidden=true;
    return true;
  }catch(error){
    const message=notebookHost().querySelector('[data-notebook-save-error]');
    if(message){message.textContent=error.message;message.hidden=false;}
    return false;
  }
}
function notebookLegacyView(id) {
  const dom=document.createElement('div');dom.className='notebook-linked-task';dom.contentEditable='false';
  const check=document.createElement('button'),text=document.createElement('button');
  check.type=text.type='button'; check.className='notebook-check';text.className='notebook-linked-name';
  dom.append(check,text);
  const refresh=()=>{
    const task=wbTask(id);dom.hidden=!task;if(!task)return;
    const done=wbEffectiveStatus(task)==='completed', name=wbTaskName(task);
    text.textContent=name;check.setAttribute('aria-pressed',String(done));
    check.setAttribute('aria-label',(done?'恢复待办：':'完成：')+name);
  };
  check.onclick=()=>{try{toggleNotebookLegacy(id);refresh();}catch(error){reportWorkbenchError(error);}};
  text.onclick=()=>openWorkbenchDetail(id);
  notebookUI.refs.add(refresh);refresh();
  return {dom,stopEvent:()=>true,ignoreMutation:()=>true,destroy:()=>notebookUI.refs.delete(refresh)};
}
function toggleNotebookLegacy(id) {
  const task=wbTask(id);if(!task)return;
  if(wbEffectiveStatus(task)!=='completed'){completeWorkbenchTask(id);return;}
  const undo=pendingUndo;
  if(undo&&((undo.type==='workbench_completed'&&undo.taskId===id)||
    (undo.type==='daily_task_completed'&&task.executionIds.includes(undo.taskId)))) {
    undoLastAction();return;
  }
  wbMutate(()=>{
    task.reopenedExecutionIds=wbExecutions(task).filter(e=>e.status==='completed').map(e=>e.id);
    task.status='todo';task.completedAt=null;task.updatedAt=new Date().toISOString();
  });
  render();
}
function renderNotebookEditor(project) {
  const host=notebookHost(),note=notebookProject(project);
  if(notebookUI.editor&&!notebookUI.dirty&&JSON.stringify(note.doc)!==notebookUI.savedDoc){
    notebookUI.editor.destroy();host.removeAttribute('data-notebook-view');
  }
  if(host.dataset.notebookView!=='editor'){
    host.dataset.notebookView='editor';
    host.innerHTML=`<div class="notebook-editor">
      <header class="notebook-editor-header">${notebookButton('data-notebook-back','返回工作台',actionIcons['arrow.left'])}<h1></h1></header>
      <div class="notebook-toolbar" role="toolbar" aria-label="笔记格式">
        ${notebookButton('data-notebook-command="heading"','切换标题级别','<span aria-hidden="true">Aa</span>')}
        ${notebookButton('data-notebook-command="todo"','待办',actionIcons['list-todo'])}
        ${notebookButton('data-notebook-command="bullets"','无序列表',notebookIcon('list'))}
        ${notebookButton('data-notebook-command="undo"','撤销',notebookIcon('undo'))}
      </div>
      <p data-notebook-save-error role="alert" hidden></p>
      <div data-notebook-editor></div>
    </div>`;
    notebookUI.savedDoc=JSON.stringify(note.doc);
    notebookUI.editor=LifeOSNotebookEditor.mount(host.querySelector('[data-notebook-editor]'),{
      doc:note.doc,legacyView:notebookLegacyView,
      validDocument:doc=>notebookDocumentValid(doc,project.id,new Map(workbenchData().tasks.map(t=>[t.id,t.projectId]))),
      onChange:doc=>{notebookUI.dirty={id:project.id,doc};saveNotebookDraft();}
    });
  }
  host.querySelector('.notebook-editor-header h1').textContent=project.name;
  notebookUI.refs.forEach(refresh=>refresh());
}
function renderWorkbenchNotebook() {
  const host=notebookHost();if(!host)return;
  const project=notebookProjects().find(p=>p.id===notebookUI.project);
  if(!project&&notebookUI.project){notebookUI.editor?.destroy();notebookUI.editor=null;notebookUI.project=null;}
  notebookPage().querySelector(':scope > header').hidden=Boolean(project);
  if(project)renderNotebookEditor(project);else renderNotebookHome();
}

function startNotebookInboxEdit(row) {
  if(notebookUI.editing)return;
  const item=notebookInboxRows().find(i=>i.id===row.dataset.notebookItem);if(!item)return;
  const button=row.querySelector('[data-notebook-text]'), form=document.createElement('form'), input=document.createElement('input');
  form.dataset.notebookInline='';input.name='text';input.value=item.text;input.enterKeyHint='done';input.setAttribute('aria-label','编辑随手记');
  form.append(input);button.replaceWith(form);
  notebookUI.editing={item,form,input,button};
  input.focus();
}
function finishNotebookInboxEdit(cancel=false) {
  const edit=notebookUI.editing;if(!edit)return true;
  const text=edit.input.value.trim();
  try{
    if(!cancel&&text&&text!==edit.item.text){
      if(edit.item.legacy){
        wbMutate(()=>{
          const task=wbTask(edit.item.id);if(!task)throw Error('任务已不存在');
          const stamp=new Date().toISOString(),execution=wbTodayExecution(task);
          task.name=text;task.updatedAt=stamp;
          if(execution&&!dailyTaskSettled(execution)){execution.name=text;execution.updatedAt=stamp;}
        });
      }else editNotebookInbox(edit.item.id,item=>{item.text=text;});
      edit.button.textContent=edit.button.title=text;
      edit.form.parentElement.querySelector('[data-notebook-toggle]').setAttribute('aria-label',(edit.item.done?'恢复待办：':'完成：')+text);
    }
  }catch(error){reportWorkbenchError(error);return false;}
  notebookUI.editing=null;
  edit.form.replaceWith(edit.button);
  return true;
}
function openNotebookInboxMenu(row) {
  const id=row.dataset.notebookItem, item=notebookInboxRows().find(i=>i.id===id);if(!item)return;
  notebookUI.menu={id,legacy:item.legacy};
  workbenchActionSheet(item.text,`<button type="button" data-notebook-menu="edit">编辑</button>
    <button type="button" data-notebook-menu="move">移动到项目</button><button type="button" data-notebook-menu="delete-item">删除</button>`);
}
function openNotebookProjectMenu(id) {
  const project=notebookProjects().find(p=>p.id===id);if(!project)return;
  notebookUI.menu={id};
  workbenchActionSheet(project.name,`<button type="button" data-wb-project="${escapeAttr(id)}">编辑名称</button>
    <button type="button" data-notebook-menu="icon">更换图标</button>
    <button type="button" data-notebook-menu="size">切换为${notebookProject(project).wide?'半宽':'全宽'}</button>
    <button type="button" data-notebook-menu="sort">拖动排序</button><button type="button" data-notebook-menu="delete-project">删除项目</button>`);
}
function openNotebookPage(id) {
  notebookUI.project=id;
  renderWorkbenchNotebook();
  window.scrollTo(0,0);
}
function closeNotebookPage() {
  if(!saveNotebookDraft())return;
  notebookUI.editor?.destroy();notebookUI.editor=null;notebookUI.project=null;
  renderWorkbenchNotebook();
  window.scrollTo(0,0);
}
function moveNotebookCard(id,target){
  reorderWorkbenchOutline('project',id,target);
  renderNotebookHome();
}
async function handleNotebookMenu(action) {
  const selection=notebookUI.menu;if(!selection)return;
  const {id,legacy}=selection;
  if(action==='move'){
    workbenchActionSheet('移动到项目',notebookProjects().map(p=>`<button type="button" data-notebook-move="${escapeAttr(p.id)}">${escapeHtml(p.name)}</button>`).join('')||'暂无项目');
    return;
  }
  if(action==='edit'){
    closeSheet();
    const row=[...notebookHost().querySelectorAll('[data-notebook-item]')].find(row=>row.dataset.notebookItem===id);
    if(row)startNotebookInboxEdit(row);
    return;
  }
  if(action==='icon'){
    workbenchActionSheet('更换图标',`<div class="notebook-icon-options">${NOTEBOOK_ICONS.map(icon=>notebookButton('data-notebook-icon="'+icon+'"',notebookIconLabels[icon],notebookIcon(icon))).join('')}</div>`);
    return;
  }
  if(action==='sort')notebookUI.sorting=true;
  if(action==='size')editNotebookProject(id,note=>{note.wide=!note.wide;});
  if(action==='delete-item'){
    closeSheet();
    if(!await askForConfirmation({title:'删除这条随手记？',message:legacy?'已结算的历史记录将保留。':'',confirmText:'删除'}))return;
    if(legacy)deleteWorkbenchTask(id);else editNotebookInbox(id,(_,items,i)=>items.splice(i,1));
  }
  if(action==='delete-project'){
    closeSheet();
    if(!await askForConfirmation({title:'删除项目？',message:'此项目将从工作台移除，历史及已关联的今日任务仍保留。',confirmText:'删除'}))return;
    editNotebookProject(id,(_,project)=>{project.status='deleted';});
  }
  closeSheet();render();
}
document.addEventListener('submit',event=>{
  const form=event.target;
  if(!form.matches('[data-notebook-add],[data-notebook-inline]'))return;
  event.preventDefault();
  if(form.matches('[data-notebook-inline]')){finishNotebookInboxEdit();return;}
  const input=form.elements.text;
  try{if(addNotebookInbox(input.value)){input.value='';renderNotebookHome();}input.focus();}
  catch(error){reportWorkbenchError(error);}
});
document.addEventListener('focusout',event=>{
  if(event.target===notebookUI.editing?.input)finishNotebookInboxEdit();
  if(event.target.closest('.notebook-editor'))saveNotebookDraft();
  requestAnimationFrame(syncNotebookViewport);
});
document.addEventListener('click',event=>{
  if(notebookUI.suppressed?.until>performance.now()){
    notebookUI.suppressed=null;event.preventDefault();event.stopImmediatePropagation();return;
  }
  if(!notebookUI.dirty || !event.target.closest('[data-nav]'))return;
  if(!saveNotebookDraft())event.stopImmediatePropagation();
},true);
document.addEventListener('click',async event=>{
  const b=event.target.closest('button');if(!b)return;
  const data=b.dataset,row=b.closest('[data-notebook-item]');
  try{
    if(data.notebookToggle!==undefined && row){
      const id=row.dataset.notebookItem;
      if(row.hasAttribute('data-notebook-legacy'))toggleNotebookLegacy(id);
      else editNotebookInbox(id,item=>{item.done=!item.done;});
      renderNotebookHome();
    }else if(data.notebookText!==undefined && row)startNotebookInboxEdit(row);
    else if(data.notebookExpand!==undefined){notebookUI.expanded=!notebookUI.expanded;renderNotebookHome();}
    else if(data.notebookCompleted!==undefined){notebookUI.completed=!notebookUI.completed;renderNotebookHome();}
    else if(data.notebookOpen && !notebookUI.sorting && finishNotebookInboxEdit())openNotebookPage(data.notebookOpen);
    else if(data.notebookBack!==undefined)closeNotebookPage();
    else if(data.notebookCommand)notebookUI.editor?.command(data.notebookCommand);
    else if(data.notebookSortDone!==undefined){notebookUI.sorting=false;renderNotebookHome();}
    else if(data.notebookMenu)await handleNotebookMenu(data.notebookMenu);
    else if(data.notebookIcon){editNotebookProject(notebookUI.menu.id,note=>{note.icon=data.notebookIcon;});closeSheet();render();}
    else if(data.notebookMove){const {id,legacy}=notebookUI.menu;moveNotebookInbox(id,data.notebookMove,legacy);closeSheet();render();}
  }catch(error){reportWorkbenchError(error);}
});

function notebookPressButton(target) {
  return target.closest('[data-notebook-text],[data-notebook-open]');
}
function triggerNotebookPress(button) {
  if(notebookUI.sorting || !finishNotebookInboxEdit())return;
  if(button.dataset.notebookOpen)openNotebookProjectMenu(button.dataset.notebookOpen);
  else openNotebookInboxMenu(button.closest('[data-notebook-item]'));
}
function clearNotebookPress() {
  clearTimeout(notebookUI.press?.timer);notebookUI.press=null;
}
document.addEventListener('pointerdown',event=>{
  clearNotebookPress();notebookUI.suppressed=null;
  if(event.button!==0 || event.isPrimary===false)return;
  const handle=event.target.closest('[data-notebook-handle]');
  if(handle){
    const card=handle.closest('[data-notebook-card]');
    handle.setPointerCapture(event.pointerId);card.classList.add('notebook-dragging');
    notebookUI.drag={card,pointer:event.pointerId,target:null};
    return;
  }
  const button=notebookPressButton(event.target);
  if(!button || notebookUI.sorting)return;
  notebookUI.press={x:event.clientX,y:event.clientY,timer:setTimeout(()=>{
    clearNotebookPress();notebookUI.suppressed={button,until:performance.now()+850};triggerNotebookPress(button);
  },450)};
});
document.addEventListener('pointermove',event=>{
  const {press,drag}=notebookUI;
  if(press&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>9)clearNotebookPress();
  if(!drag||drag.pointer!==event.pointerId)return;
  const target=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-notebook-card]');
  drag.target?.classList.remove('notebook-drag-target');
  drag.target=target!==drag.card?target:null;drag.target?.classList.add('notebook-drag-target');
  if(event.clientY<68)window.scrollBy(0,-10);
  else if(event.clientY>innerHeight-98)window.scrollBy(0,10);
});
function endNotebookPointer(event) {
  clearNotebookPress();
  const drag=notebookUI.drag;if(!drag||drag.pointer!==event.pointerId)return;
  notebookUI.drag=null;
  drag.target?.classList.remove('notebook-drag-target');drag.card.classList.remove('notebook-dragging');
  if(event.type==='pointerup'&&drag.target)try{moveNotebookCard(drag.card.dataset.notebookCard,drag.target.dataset.notebookCard);}
  catch(error){reportWorkbenchError(error);}
}
document.addEventListener('pointerup',endNotebookPointer);
document.addEventListener('pointercancel',endNotebookPointer);
window.addEventListener('scroll',clearNotebookPress,{passive:true});
document.addEventListener('contextmenu',event=>{
  const button=notebookPressButton(event.target);if(!button)return;
  event.preventDefault();
  if(notebookUI.suppressed?.button!==button){clearNotebookPress();notebookUI.suppressed={button,until:performance.now()+850};triggerNotebookPress(button);}
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&event.target===notebookUI.editing?.input){event.preventDefault();finishNotebookInboxEdit(true);return;}
  const button=notebookPressButton(event.target);
  if(button && (event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))){event.preventDefault();triggerNotebookPress(button);return;}
  const handle=event.target.closest('[data-notebook-handle]');
  if(!handle || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))return;
  event.preventDefault();
  const cards=[...notebookHost().querySelectorAll('[data-notebook-card]')],card=handle.closest('[data-notebook-card]');
  const target=cards[cards.indexOf(card)+(['ArrowUp','ArrowLeft'].includes(event.key)?-1:1)];
  if(target)try{
    const id=card.dataset.notebookCard;
    moveNotebookCard(id,target.dataset.notebookCard);
    [...notebookHost().querySelectorAll('[data-notebook-card]')].find(card=>card.dataset.notebookCard===id)?.querySelector('[data-notebook-handle]')?.focus();
  }catch(error){reportWorkbenchError(error);}
});

function syncNotebookViewport() {
  const page=notebookPage(), active=document.activeElement, viewport=window.visualViewport;
  const editing=page.classList.contains('active')&&page.contains(active)&&active.matches('input,.ProseMirror');
  const height=viewport?.height||innerHeight, top=viewport?.offsetTop||0;
  const offset=editing?Math.max(0,innerHeight-height-top):0;
  page.classList.toggle('notebook-keyboard',offset>80);
  page.style.setProperty('--notebook-keyboard',Math.round(offset)+'px');
  if(offset>80){
    const bounds=active.matches('.ProseMirror')?notebookUI.editor?.caret():active.getBoundingClientRect();
    if(bounds?.bottom>top+height-20)window.scrollBy(0,bounds.bottom-top-height+20);
  }
}
document.addEventListener('focusin',syncNotebookViewport);
window.visualViewport?.addEventListener('resize',syncNotebookViewport);
window.visualViewport?.addEventListener('scroll',syncNotebookViewport);
