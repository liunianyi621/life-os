let sprintRendering=false;
function modeIcon(mode){return {vacation:'coffee',sprint:'clock'}[mode];}
function renderDayMode(){
  const mode=dayMode(),holiday=mode==='vacation';
  const bar=document.getElementById('todayModeBar');if(!bar)return;
  bar.querySelectorAll('[data-select-day-mode]').forEach(button=>{
    const option=button.dataset.selectDayMode;
    button.setAttribute('aria-pressed',String(option===mode));
    button.querySelector('[data-mode-icon]').innerHTML=actionIcons[modeIcon(option)];
  });
  document.querySelector('.today-page').dataset.dayMode=mode;
  document.querySelector('.vacation-message').hidden=!holiday;
  document.querySelector('.home-memo-section').hidden=holiday;
  const tasks=dailyTasksForToday().filter(t=>t.sprintWindow).sort((a,b)=>Date.parse(a.sprintWindow.startsAt)-Date.parse(b.sprintWindow.startsAt));
  const timeline=document.getElementById('sprintSection');timeline.hidden=holiday;
  const memo=document.querySelector('.home-memo-section');
  if(bar.nextElementSibling!==memo)bar.after(memo);
  let columns=document.getElementById('todayExecutionColumns');
  if(!columns){
    columns=document.createElement('div');columns.id='todayExecutionColumns';columns.className='today-execution-columns';
    timeline.before(columns);columns.append(timeline,document.querySelector('.today-habit-section'));
  }
  columns.hidden=holiday;
  columns.classList.toggle('is-dual',!holiday);
  document.querySelector('.today-daily-task-section').hidden=holiday||!dailyTasksForToday().some(t=>!t.sprintWindow);
  const range=state.dayModes?.sprintRanges?.[dateKey()],rangeButton=document.getElementById('sprintRangeButton');
  rangeButton.innerHTML=`${actionIcons.clock}<span>${range?`${sprintHourLabel(range.startHour)} – ${sprintHourLabel(range.endHour)}`:'设置时间'}</span><span class="sprint-range-chevron" aria-hidden="true">⌄</span>`;
  if(!holiday)renderSprintHours(tasks);
}
function sprintLegacyRows(tasks){return tasks.map(t=>{
    const pending=!dailyTaskSettled(t),active=Date.now()>=Date.parse(t.sprintWindow.startsAt);
    const label=t.status==='completed'?'已完成':t.status==='failed'?'已失败':active?'进行中':'等待中';
    return `<div class="sprint-row"><div class="sprint-row-title"><time>${historyTimeLabel(t.sprintWindow.startsAt)}–${historyTimeLabel(t.sprintWindow.endsAt)}</time><span>${label}</span></div><strong>${escapeHtml(t.name)}</strong><small>+${t.reward} / −${t.penalty}</small>${pending?`<div class="sprint-row-actions"><button type="button" data-complete-daily-task="${escapeAttr(t.id)}">完成</button><button type="button" data-fail-sprint="${escapeAttr(t.id)}">失败</button><button type="button" data-edit-sprint="${escapeAttr(t.id)}">编辑</button><button type="button" data-delete-daily-task="${escapeAttr(t.id)}">删除</button></div>`:''}</div>`;
  }).join('');}
function renderSprintHours(tasks){
  const list=document.getElementById('sprintList'),day=dateKey(),range=state.dayModes?.sprintRanges?.[day];
  const active=document.activeElement,focused=active?.matches('[data-sprint-hour]')?{hour:active.dataset.sprintHour,value:active.value,start:active.selectionStart,end:active.selectionEnd}:null;
  const mapped=new Set(),rows=[];
  if(range)for(let hour=range.startHour;hour<range.endHour;hour++){
    const task=sprintHourTask(day,hour),settled=task&&dailyTaskSettled(task);
    if(task)mapped.add(task.id);
    const current=new Date().getHours()===hour;
    const window=sprintHourWindow(day,hour),past=window&&Date.parse(window.endsAt)<=Date.now();
    const disabled=settled||!window||(!task&&past);
    const scheduled=habitTimelineEntries(day,hour);
    const scheduledHtml=scheduled.length?`<div class="sprint-hour-habits" aria-label="${sprintHourLabel(hour)}已安排习惯">${scheduled.map(entry=>{
      const habit=state.habits.find(item=>item.id===entry.habitId);
      const name=habit?.name||entry.habitName||'已删除习惯';
      return `<div class="sprint-scheduled-habit${entry.completed?' is-complete':''}" data-scheduled-habit-row="${escapeAttr(entry.id)}" data-hour="${hour}"><div class="sprint-scheduled-habit-main"><button type="button" class="sprint-scheduled-habit-handle" data-habit-timeline-handle="${escapeAttr(entry.id)}" aria-label="拖动${escapeAttr(name)}的排程"><span aria-hidden="true">≡</span></button><span class="sprint-scheduled-habit-name" title="${escapeAttr(name)}">${escapeHtml(name)}</span><button type="button" class="habit-complete-control sprint-scheduled-habit-complete" data-complete-timeline-habit="${escapeAttr(entry.id)}" aria-label="${entry.completed?'取消完成':'完成'} ${escapeAttr(name)}"><span class="habit-empty-circle" aria-hidden="true"></span></button></div><button type="button" class="sprint-scheduled-habit-delete" data-delete-timeline-habit="${escapeAttr(entry.id)}" aria-label="从时间线移除${escapeAttr(name)}">删除</button></div>`;
    }).join('')}</div>`:'';
    const hourHeading=`<div class="sprint-hour-heading"><span>${sprintHourLabel(hour)}–${sprintHourLabel(hour+1)}</span><span>${scheduled.length} 个习惯</span></div>`;
    rows.push(`<div class="sprint-hour-group" data-habit-timeline-hour="${hour}">${hourHeading}<form class="sprint-hour-row${current?' is-current':''}" data-sprint-hour-form data-day="${day}"><time aria-label="${sprintHourLabel(hour)}"><span class="sprint-hour-full">${sprintHourLabel(hour)}</span><span class="sprint-hour-short" aria-hidden="true">${String(hour).padStart(2,'0')}</span></time><input data-sprint-hour="${hour}" data-day="${day}" aria-label="${sprintHourLabel(hour)}任务" value="${escapeAttr(task?.name||'')}" ${disabled?'disabled':''} enterkeyhint="done" autocomplete="off">${settled?`<span class="sprint-hour-status ${task.status==='completed'?'is-complete':''}">${task.status==='completed'?'已完成':'已失败'}</span>`:task?`<button type="button" class="habit-complete-control" data-complete-daily-task="${escapeAttr(task.id)}" aria-label="完成 ${escapeAttr(task.name)}"><span class="habit-empty-circle" aria-hidden="true"></span></button>`:'<button class="habit-complete-control sprint-hour-empty" type="button" disabled aria-label="该时段暂无任务"><span class="habit-empty-circle" aria-hidden="true"></span></button>'}</form>${scheduledHtml}</div>`);
  }
  const legacy=tasks.filter(t=>!mapped.has(t.id));
  // Replacing an input is not a user blur; preserve its draft and keyboard focus.
  sprintRendering=true;
  try{list.innerHTML=(rows.length?`<div class="sprint-hours">${rows.join('')}</div>`:'')+(legacy.length?`<div class="sprint-legacy"><h3>已有时间任务</h3>${sprintLegacyRows(legacy)}</div>`:'');}
  finally{sprintRendering=false;}
  if(focused){const input=list.querySelector(`[data-sprint-hour="${focused.hour}"]`);if(input&&!input.disabled){input.value=focused.value;input.focus({preventScroll:true});input.setSelectionRange(focused.start,focused.end);}}
}
function openSprintRangeSheet(){
  if(dayMode()!=='sprint')return;
  const day=dateKey(),range=state.dayModes?.sprintRanges?.[day];
  const options=(from,to,selected)=>Array.from({length:to-from+1},(_,i)=>`<option value="${i+from}" ${i+from===selected?'selected':''}>${sprintHourLabel(i+from)}</option>`).join('');
  sheetMode='sprint-range';editingId=null;els.sheetTitle.textContent='设置时间范围';
  els.sheetForm.innerHTML=keyboardFormSheetHtml({bodyHtml:`<input type="hidden" name="localDateKey" value="${day}"><div class="sprint-range-fields"><label><span>开始</span><select name="startHour" aria-label="开始时间">${options(0,23,range?.startHour??new Date().getHours())}</select></label><label><span>结束</span><select name="endHour" aria-label="结束时间">${options(1,24,range?.endHour??Math.min(24,new Date().getHours()+1))}</select></label></div><p class="sprint-error" data-sprint-range-error role="alert" hidden></p>`,submitLabel:'保存'});
  openSheet({position:'bottom',kind:'sprint-range',keyboardForm:true});
}
function openSprintSheet(id=null){
  if(dayMode()!=='sprint'){showToast('请切换到冲刺模式编辑时间');return;}
  runAutomaticChecks({showToast:false});const task=state.dailyTasks.find(t=>t.id===id);
  if(id&&(!task||dailyTaskSettled(task)))return;
  sheetMode='sprint-edit';editingId=id;els.sheetTitle.textContent=id?'编辑时间任务':'新建时间任务';
  els.sheetForm.innerHTML=keyboardFormSheetHtml({bodyHtml:`<label class="field"><span>任务名称</span><input name="name" value="${escapeAttr(task?.name||'')}" required></label><div class="sprint-time-pair"><label class="field"><span>开始</span><input name="start" type="time" value="${task?historyTimeLabel(task.sprintWindow.startsAt):''}" required></label><label class="field"><span>结束</span><input name="end" type="time" value="${task?historyTimeLabel(task.sprintWindow.endsAt):''}" required></label></div><p class="field-help">完成 +50 / 未完成 −200 · 时间范围为当天</p>`,submitLabel:'保存任务'});
  openSheet({position:'bottom',kind:'sprint-edit',keyboardForm:true});
}
document.addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b)return;
  try{
    if(b.dataset.selectDayMode && b.dataset.selectDayMode!==dayMode()){
      saveDayModes(dateKey(),dateKey(),b.dataset.selectDayMode);
      render();
    }
    if(b.hasAttribute('data-edit-sprint-range'))openSprintRangeSheet();
    if(b.dataset.editSprint)openSprintSheet(b.dataset.editSprint);
    if(b.dataset.failSprint)failSprintTask(b.dataset.failSprint);
  }catch(error){showToast(error.message);render();}
});
document.addEventListener('submit',event=>{
  if(event.target===els.sheetForm&&sheetMode==='sprint-range'){
    event.preventDefault();const form=event.target,data=new FormData(form);
    try{saveSprintRange(data.get('startHour'),data.get('endHour'),data.get('localDateKey'));closeSheet();render();}
    catch(error){const message=form.querySelector('[data-sprint-range-error]');message.hidden=false;message.textContent=error.message;}
    return;
  }
  if(event.target.matches('[data-sprint-hour-form]')){event.preventDefault();event.target.querySelector('input').blur();return;}
  if(event.target!==els.sheetForm||sheetMode!=='sprint-edit')return;
  event.preventDefault();const data=Object.fromEntries(new FormData(els.sheetForm));
  try{saveSprintTask({...data,id:editingId});closeSheet();render();}
  catch(error){showToast(error.message);}
});
document.addEventListener('focusout',event=>{
  if(sprintRendering)return;
  const input=event.target;if(!input.matches('[data-sprint-hour]'))return;
  try{saveSprintHour(input.dataset.day,Number(input.dataset.sprintHour),input.value);}
  catch(error){showToast(error.message);}
  if(!event.relatedTarget?.closest('[data-complete-daily-task]'))render();
});
