const NOTEBOOK_ICONS = ['folder', 'briefcase', 'camera', 'globe', 'book'];
function notebookText(type, text, attrs) {
  return {type, ...(attrs ? {attrs} : {}), ...(text ? {content:[{type:'text',text}]} : {})};
}
function notebookTaskRef(id) { return {type:'workbench_task',attrs:{id}}; }
function notebookDocumentValid(doc, owner, tasks) {
  const refs = new Set();
  function check(node, allowed, depth) {
    if (!wbObject(node) || !allowed.includes(node.type) || depth>40 || node.marks!==undefined) return false;
    const content=node.content===undefined?[]:node.content;
    if (!Array.isArray(content)) return false;
    switch(node.type) {
      case 'doc':
        return content.length>0 && content.every(n=>check(n,['paragraph','heading','bullet_list','todo','workbench_task'],depth+1));
      case 'bullet_list':
        return content.length>0 && content.every(n=>check(n,['list_item'],depth+1));
      case 'list_item':
        return content.length>0 && content.every((n,i)=>check(n,i?['paragraph','bullet_list']:['paragraph'],depth+1));
      case 'text':
        return typeof node.text==='string' && node.text.length>0 && !content.length;
      case 'workbench_task': {
        const id=node.attrs?.id;
        if (!tasks.has(id) || tasks.get(id)!==owner || refs.has(id) || content.length) return false;
        refs.add(id);return true;
      }
      default:
        if (node.type==='heading' && ![1,2,3].includes(node.attrs?.level)) return false;
        if (node.type==='todo' && (typeof node.attrs?.checked!=='boolean' ||
          !(node.attrs.inboxId==null || typeof node.attrs.inboxId==='string'))) return false;
        return content.every(n=>check(n,['text','hard_break'],depth+1));
      case 'hard_break':
        return content.length===0;
    }
  }
  return check(doc,['doc'],0);
}
function notebookValid(data) {
  const book=data.notebook;
  if (!wbObject(book) || book.version!==1 || !Array.isArray(book.projects) || !Array.isArray(book.inbox)) return false;
  const projects=new Set(data.projects.map(p=>p.id)), tasks=new Map(data.tasks.map(t=>[t.id,t.projectId]));
  return new Set(book.projects.map(p=>p?.id)).size===book.projects.length
    && book.projects.every(p=>wbObject(p)&&projects.has(p.id)&&NOTEBOOK_ICONS.includes(p.icon)&&typeof p.wide==='boolean'
      && notebookDocumentValid(p.doc,p.id,tasks))
    && new Set(book.inbox.map(item=>item?.id)).size===book.inbox.length
    && book.inbox.every(item=>wbObject(item)&&typeof item.id==='string'&&item.id&&typeof item.text==='string'&&item.text.trim()
      && typeof item.done==='boolean');
}
function legacyNotebookProject(project) {
  const content=[], refs=new Set();
  for(const group of wbProjectGroups(project.id)) {
    content.push(notebookText('heading',group.name,{level:2}));
    for(const {kind,item} of wbOutlineContents(project.id,group.id)) {
      if (kind==='task') {content.push(notebookTaskRef(item.id));refs.add(item.id);}
      else content.push(...item.text.split(/\r\n|\n|\r/).map(line=>notebookText('paragraph',line)));
    }
  }
  for(const task of state.workbench?.tasks||[]) {
    if(task.projectId===project.id && task.status!=='deleted' && !refs.has(task.id))content.push(notebookTaskRef(task.id));
  }
  return {id:project.id,icon:'folder',wide:false,doc:{type:'doc',content:content.length?content:[notebookText('paragraph','')]}};
}
function notebookProject(project) {
  return state.workbench?.notebook?.projects.find(item=>item.id===project.id) || legacyNotebookProject(project);
}
function changeNotebook(change) {
  return wbMutate(data=>{
    data.notebook ||= {version:1,projects:[],inbox:[]};
    for(const project of data.projects) {
      if(!data.notebook.projects.some(p=>p.id===project.id))data.notebook.projects.push(legacyNotebookProject(project));
    }
    return change(data.notebook,data);
  });
}
function editNotebookProject(id, change) {
  return changeNotebook((book,data)=>{
    const project=data.projects.find(p=>p.id===id&&p.status!=='deleted');
    const entry=book.projects.find(p=>p.id===id);
    if(!project || !entry)throw Error('项目已不存在');
    return change(entry,project);
  });
}
function addNotebookInbox(text) {
  text=String(text||'').trim();
  if(!text)return false;
  return changeNotebook(book=>book.inbox.push({id:createId('inbox'),text,done:false}));
}
function editNotebookInbox(id, change) {
  return changeNotebook(book=>{
    const index=book.inbox.findIndex(item=>item.id===id);
    if(index<0)return false;
    return change(book.inbox[index],book.inbox,index);
  });
}
function moveNotebookInbox(id, projectId, legacy=false) {
  return changeNotebook((book,data)=>{
    const destination=book.projects.find(p=>p.id===projectId);
    if(!destination || !data.projects.some(p=>p.id===projectId&&p.status!=='deleted'))throw Error('项目已不存在');
    let block;
    if(legacy) {
      const task=data.tasks.find(t=>t.id===id&&t.projectId===null&&t.status!=='deleted');
      if(!task)return false;
      task.projectId=projectId;
      delete task.groupId;
      block=notebookTaskRef(task.id);
    } else {
      const index=book.inbox.findIndex(item=>item.id===id);
      if(index<0)return false;
      const item=book.inbox[index];
      block=notebookText('todo',item.text,{checked:item.done,inboxId:item.id});
      book.inbox.splice(index,1);
    }
    const items=destination.doc.content;
    const last=items.at(-1);
    if(last?.type==='paragraph'&&!last.content?.length)items.pop();
    items.push(block,notebookText('paragraph',''));
    return true;
  });
}
