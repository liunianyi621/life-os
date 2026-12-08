const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function runtime(time = '2026-10-18T10:00:00') {
  const clock = { time }, store = new Map();
  const context = vm.createContext({ console, setTimeout, clearTimeout,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [clock.time])); }
      static now() { return new Date(clock.time).getTime(); }
    }, window: { setTimeout, clearTimeout }, document: {},
    localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) }
  });
  for (const name of ['storage', 'backup', 'tasks', 'habits', 'economy', 'daily-tasks', 'focus', 'settlement', 'memos', 'priority-plan', 'unified-priorities', 'day-modes']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), context);
  }
  const run = source => vm.runInContext(source, context);
  run(`state=cloneEmptyState();state.coins=1000;
    render=()=>{};scheduleRender=()=>{};showToast=()=>{};updatePrimaryReadouts=()=>{};closeSheet=()=>{};hideToast=()=>{};
    showUndoToast=data=>{pendingUndo=data};els={dayDetailBackdrop:{classList:{contains:()=>true}}};
    runAutomaticChecks({initializeDailyHabits:true,showToast:false});`);
  return { run, context, at: time => { clock.time = time; } };
}


test('Sprint default, reversible same-day vacation and old reservations',()=>{
 const {run,at}=runtime();
 assert.equal(run('dayMode()'),'sprint');assert.equal(run("dayMode('2026-10-17')"),'normal');
 run("saveDayModes(dateKey(),dateKey(),'vacation');state=loadState()");
 assert.equal(run('dayMode()'),'vacation');assert.equal(run("dayMode('2026-10-19')"),'sprint');
 at('2026-10-18T11:00:00');
 run("saveDayModes(dateKey(),dateKey(),'sprint');state=loadState()");
 assert.equal(run('dayMode()'),'sprint');assert.equal(run('state.coins'),1000);
 assert.throws(()=>run("saveDayModes(dateKey(),dateKey(),'normal')"));
});
test('Vacation exempts habits and priorities and pauses the streak across days',()=>{
 const {run,at}=runtime();
 run("state.habits=[{id:'n',name:'正常',coins:10,createdDate:dateKey()},{id:'v',name:'旧休假习惯',coins:5,createdDate:dateKey(),modeScope:'vacation'}];completeHabit('n');saveDayModes('2026-10-19','2026-10-19','vacation');state.dailyTasks.push(unifiedPriorityTask('预先安排','2026-10-19'));saveState()");
 at('2026-10-19T10:00:00');
 run("runAutomaticChecks();state=loadState();completeHabit('n');completeHabit('v');saveHabit({name:'不创建',coins:1})");
 assert.equal(run('habitsDueToday().length'),0);assert.equal(run('state.coins'),1010);
 assert.equal(run('currentStreak()'),1);assert.equal(run('state.habits.length'),2);
 at('2026-10-20T10:00:00');run('runAutomaticChecks();state=loadState();runAutomaticChecks()');
 assert.equal(run('visibleHabitsToday().map(h=>h.id).join()'),'n');
 assert.equal(run('state.coins'),1010);assert.equal(run('state.dailyTasks[0].status'),'pending');
 assert.equal(run('currentStreak()'),1);run("completeHabit('n')");assert.equal(run('currentStreak()'),2);
 assert.equal(run('state.coins'),1020);assert.equal(run("state.history.filter(e=>e.date==='2026-10-19').length"),0);
});
test('A habit can be scheduled once per day, while multiple habits share one sprint hour',()=>{
 const {run}=runtime();
 run("state.habits=[{id:'room',name:'收拾房间',coins:10,createdDate:dateKey()},{id:'drive',name:'网盘',coins:5,createdDate:dateKey()}];saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(10,12)");
 assert.equal(run("scheduleHabitOnTimeline('room',dateKey(),10)"),true);
 assert.equal(run("scheduleHabitOnTimeline('drive',dateKey(),10)"),true);
 assert.equal(run("scheduleHabitOnTimeline('room',dateKey(),10)"),false);
 assert.equal(run("scheduleHabitOnTimeline('room',dateKey(),11)"),false);
 assert.equal(run("habitTimelineEntries(dateKey(),10).map(e=>e.habitName).join(',')"),'收拾房间,网盘');
 assert.equal(run("habitTimelineEntries(dateKey(),11).length"),0);
 assert.equal(run("visibleHabitsToday().length"),0);
 assert.equal(run("state.dailyTasks.length"),0);assert.equal(run("state.history.length"),0);assert.equal(run("state.coins"),1000);
 run("state=loadState();const backup=createLifeOSBackup();restoreLifeOSBackup(backup);state=loadState()");
 assert.equal(run("habitTimelineEntries(dateKey(),10).length"),2);
 assert.equal(run("habitCompletedToday('room')"),false);
});
test('Habit timeline drops reject dates, hours outside range and vacation mode',()=>{
 const {run}=runtime();
 run("state.habits=[{id:'room',name:'收拾房间',coins:10,createdDate:dateKey()}];saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(10,12)");
 assert.equal(run("scheduleHabitOnTimeline('room',dateKey(),12)"),false);
 assert.equal(run("scheduleHabitOnTimeline('room',shiftDateKey(dateKey(),1),10)"),false);
 run("saveDayModes(dateKey(),dateKey(),'vacation')");
 assert.equal(run("scheduleHabitOnTimeline('room',dateKey(),10)"),false);
 assert.equal(run("habitTimelineEntries(dateKey()).length"),0);
});
test('Timeline scheduling renders immediately and keeps ten independent habits in one hour',()=>{
 const {run}=runtime();
 run("state.habits=Array.from({length:10},(_,i)=>({id:'h'+i,name:'习惯'+i,coins:10,createdDate:dateKey()}));saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(10,12);let timelineRenders=0;render=()=>timelineRenders++");
 for(let i=0;i<10;i++)assert.equal(run(`scheduleHabitOnTimeline('h${i}',dateKey(),10)`),true);
 assert.equal(run("habitTimelineEntries(dateKey(),10).length"),10);
 assert.equal(run("new Set(habitTimelineEntries(dateKey(),10).map(entry=>entry.id)).size"),10);
 assert.equal(run("habitTimelineEntries(dateKey(),10).map(entry=>entry.order).join(',')"),'0,1,2,3,4,5,6,7,8,9');
 assert.equal(run('timelineRenders'),10);
 assert.equal(run('state.coins'),1000);assert.equal(run('state.history.length'),0);
});
test('Sprint timeline renders one interactive row per scheduled identity with an hour count',()=>{
 const {run,context}=runtime();const list={innerHTML:'',querySelector:()=>null};
 context.escapeAttr=value=>String(value);context.escapeHtml=value=>String(value);
 context.document={activeElement:null,addEventListener(){},getElementById:()=>list};
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/ui/day-modes.js'),'utf8'),context);
 run("state.habits=Array.from({length:10},(_,i)=>({id:'h'+i,name:'习惯'+i,coins:10,createdDate:dateKey()}));saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(10,12);for(let i=0;i<10;i++)scheduleHabitOnTimeline('h'+i,dateKey(),10);renderSprintHours([])");
 assert.equal((list.innerHTML.match(/data-scheduled-habit-row=/g)||[]).length,10);
 assert.equal((list.innerHTML.match(/data-habit-timeline-handle=/g)||[]).length,10);
 assert.equal((list.innerHTML.match(/data-complete-timeline-habit=/g)||[]).length,10);
 assert.match(list.innerHTML,/10 个习惯/);
 assert.match(list.innerHTML,/data-delete-timeline-habit=/);
 assert.doesNotMatch(list.innerHTML,/data-sprint-hour=|data-complete-daily-task=|sprint-hour-row/);
});
test('Timeline completion uses the existing reward and Undo ledger; schedule CRUD survives reload',()=>{
 const {run}=runtime();
 run("state.habits=[{id:'a',name:'收拾房间',coins:10,createdDate:dateKey()},{id:'b',name:'网盘',coins:5,createdDate:dateKey()},{id:'c',name:'洗衣服',coins:10,createdDate:dateKey()}];saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(10,12);scheduleHabitOnTimeline('a',dateKey(),10);scheduleHabitOnTimeline('b',dateKey(),10);scheduleHabitOnTimeline('c',dateKey(),10);const ids=habitTimelineEntries(dateKey(),10).map(entry=>entry.id)");
 assert.equal(run("toggleHabitTimelineSchedule(ids[1])"),true);
 assert.equal(run("habitCompletedOnDate('b',dateKey())"),true);
 assert.equal(run('state.coins'),1005);
 assert.equal(run("toggleHabitTimelineSchedule(ids[1])"),false);
 assert.equal(run('state.coins'),1005);
 assert.equal(run("state.history.filter(item=>item.type==='habit_completed').length"),1);
 run('undoLastAction()');
 assert.equal(run("habitCompletedOnDate('b',dateKey())"),false);
 assert.equal(run('state.coins'),1000);
 assert.equal(run("toggleHabitTimelineSchedule(ids[1])"),true);
 assert.equal(run('state.coins'),1005);
 assert.equal(run("reorderHabitTimelineSchedule(ids[2],dateKey(),ids[0],false)"),true);
 assert.equal(run("habitTimelineEntries(dateKey(),10).map(entry=>entry.habitId).join(',')"),'c,a,b');
 assert.equal(run("moveHabitTimelineSchedule(ids[1],dateKey(),11)"),true);
 assert.equal(run("habitTimelineEntries(dateKey(),10).map(entry=>entry.habitId).join(',')"),'c,a');
 assert.equal(run("habitTimelineEntries(dateKey(),11).map(entry=>entry.habitId).join(',')"),'b');
 assert.equal(run("deleteHabitTimelineSchedule(ids[2])"),true);
 assert.equal(run("habitTimelineEntries(dateKey(),10).map(entry=>entry.habitId).join(',')"),'a');
 run('state=loadState()');
 assert.equal(run("habitTimelineEntries(dateKey(),10).map(entry=>entry.habitId).join(',')"),'a');
 assert.equal(run("habitCompletedOnDate('b',dateKey())"),true);
 assert.equal(run('state.habits.map(habit=>habit.id).join(",")'),'a,b,c');
 assert.equal(run('state.coins'),1005);assert.equal(run("state.history.filter(item=>item.type==='habit_completed').length"),1);
});
test('Timeline plans stay in yesterday history and all active habits return to the library next day',()=>{
 const {run,at}=runtime();
 run("state.habits=[{id:'a',name:'俄语',coins:10,createdDate:dateKey()},{id:'b',name:'看书',coins:5,createdDate:dateKey()}];saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(10,12);scheduleHabitOnTimeline('a',dateKey(),10);scheduleHabitOnTimeline('b',dateKey(),11)");
 const yesterday=run('dateKey()');
 assert.equal(run('visibleHabitsToday().length'),0);
 run("const entries=habitTimelineEntries(dateKey());toggleHabitTimelineSchedule(entries[0].id);toggleHabitTimelineSchedule(entries[1].id)");
 at('2026-10-19T10:00:00');run('runAutomaticChecks();state=loadState()');
 assert.equal(run('visibleHabitsToday().map(item=>item.id).join(",")'),'a,b');
 assert.equal(run('habitTimelineEntries(shiftDateKey(dateKey(),-1)).length'),2);
 assert.equal(run('habitTimelineEntries(dateKey()).length'),0);
 assert.equal(run(`habitCompletedOnDate('a','${yesterday}') && habitCompletedOnDate('b','${yesterday}')`),true);
 assert.equal(run(`habitTimelineEntries('${yesterday}').length`),2);
});
test('Timeline persistence failure rolls back schedule edits without touching habits or coins',()=>{
 const {run,context}=runtime();
 run("state.habits=[{id:'a',name:'收拾房间',coins:10,createdDate:dateKey()}];saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(10,12);scheduleHabitOnTimeline('a',dateKey(),10);const before=JSON.stringify(state)");
 context.localStorage.setItem=()=>{throw Error('quota')};
 assert.equal(run("toggleHabitTimelineSchedule(habitTimelineEntries(dateKey())[0].id)"),false);
 assert.equal(run('JSON.stringify(state)'),run('before'));
});
test('Legacy backups without habit timeline records still restore unchanged',()=>{
 const {run}=runtime();
 run("const backup=createLifeOSBackup();delete backup.data.habitTimelineSchedulesByDate;restoreLifeOSBackup(backup)");
 assert.equal(run("JSON.stringify(state.habitTimelineSchedulesByDate)"),'{}');
});
test('Sprint timeout / Undo / scanner / complete reuses one canonical task and one reward',()=>{
 const {run,at}=runtime();
 run("saveDayModes(dateKey(),dateKey(),'sprint');const id=saveSprintTask({name:'冲刺',start:'10:00',end:'11:00'});startFocusSession('dailyTask',id)");
 assert.throws(()=>run("saveDayModes(dateKey(),dateKey(),'normal')"));
 at('2026-10-18T10:59:59');run('completeDailyTask(id)');assert.equal(run('state.coins'),1050);
 run('undoLastAction()');at('2026-10-18T11:00:00');run('runAutomaticChecks()');assert.equal(run('state.coins'),800);
 run('undoLastAction();runAutomaticChecks();state=loadState();runAutomaticChecks()');assert.equal(run('state.coins'),1050);
 run('completeDailyTask(id);completeDailyTask(id)');assert.equal(run('state.coins'),1050);
 assert.equal(run('unifiedCompletedRecords(dateKey()).length'),1);
 run("saveDayModes(dateKey(),dateKey(),'vacation')");assert.equal(run('dayMode()'),'vacation');
 assert.equal(run("state.history[0].dayMode"),'sprint');
});
test('Manual sprint reversal still reactivates a changed deadline and permits deletion',()=>{
 const {run,at}=runtime();
 run("saveDayModes(dateKey(),dateKey(),'sprint');const id=saveSprintTask({name:'A',start:'10:00',end:'11:00'})");
 run('failSprintTask(id);undoLastAction();saveSprintTask({id,name:"A",start:"11:00",end:"12:00"})');
 assert.equal(run('state.coins'),1000);
 at('2026-10-18T11:30:00');run('failSprintTask(id)');assert.equal(run('state.coins'),800);
 run('undoLastAction();deleteDailyTask(id)');assert.equal(run('state.coins'),1000);
 run("saveDayModes(dateKey(),dateKey(),'vacation')");assert.equal(run('dayMode()'),'vacation');
});
test('Vacation missed obligations never settle offline; backups retain schedule, scopes and sprint fields',()=>{
 const {run,at}=runtime();
 run("state.habits=[{id:'n',name:'正常',coins:5,createdDate:dateKey()},{id:'v',name:'休假',coins:10,createdDate:dateKey(),modeScope:'vacation'}];completeHabit('n');saveDayModes('2026-10-19','2026-10-20','vacation');const backup=createLifeOSBackup();restoreLifeOSBackup(backup)");
 at('2026-10-21T10:00:00');run('runAutomaticChecks();state=loadState();runAutomaticChecks()');
 assert.equal(run('state.coins'),1005);assert.equal(run("state.history.filter(e=>e.type==='habit_failed'&&e.habitId==='v').length"),0);assert.equal(run("state.habits.find(h=>h.id==='v').modeScope"),'vacation');
 run("const backup2=createLifeOSBackup();restoreLifeOSBackup(backup2)");assert.equal(run("dayMode('2026-10-20')"),'vacation');
});
test('Observed vacation dates cannot be cancelled after local time moves backward',()=>{
 const {run,at}=runtime();run("saveDayModes('2026-10-19','2026-10-20','vacation')");
 at('2026-10-20T10:00:00');run('runAutomaticChecks();state=loadState()');
 at('2026-10-19T10:00:00');assert.throws(()=>run("saveDayModes('2026-10-20','2026-10-20','sprint')"));
 assert.equal(run("dayMode('2026-10-20')"),'vacation');
});
test('Same-day return preserves completed work and exempts only deadlines that passed on vacation',()=>{
 const {run,at}=runtime();
 run("saveSprintRange(10,14);const done=saveSprintHour(dateKey(),10,'完成'),rest=saveSprintHour(dateKey(),11,'休假期间'),after=saveSprintHour(dateKey(),12,'恢复之后');completeDailyTask(done);saveDayModes(dateKey(),dateKey(),'vacation')");
 at('2026-10-18T12:30:00');
 run("runAutomaticChecks();state=loadState();completeDailyTask(rest);failSprintTask(after)");
 assert.equal(run('state.coins'),1050);assert.equal(run('state.history.length'),1);
 run("saveDayModes(dateKey(),dateKey(),'sprint');runAutomaticChecks();saveSprintHour(dateKey(),11,'恢复后仍可编辑');completeDailyTask(rest);completeDailyTask(rest)");
 assert.equal(run('state.coins'),1100);assert.equal(run('state.dailyTasks[1].status'),'completed');
 at('2026-10-18T13:00:00');run('runAutomaticChecks();runAutomaticChecks();state=loadState()');
 assert.equal(run('state.coins'),900);assert.equal(run('state.dailyTasks[2].status'),'failed');
});
test('Legacy ordinary-mode upgrade preserves existing history, old backup and overdue tasks without new settlement',()=>{
 const {run}=runtime();
 run(`state.dayModes={version:1,byDate:{[dateKey()]:{mode:'normal',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}},log:[]};
 state.dailyTasks.push(unifiedPriorityTask('旧时间线',dateKey(),'old',{sprintWindow:sprintWindowForDay(dateKey(),'08:00','09:00')}));
 recordCoinEvent({type:'task_completed',amount:10,date:yesterdayKey(),history:{dayMode:'normal',taskId:'past'}});
 const old=createLifeOSBackup();restoreLifeOSBackup(old);const before=JSON.stringify(state.history);
 runAutomaticChecks();state=loadState();runAutomaticChecks();`);
 assert.equal(run('dayMode()'),'sprint');assert.equal(run('dayMode(yesterdayKey())'),'normal');
 assert.equal(run('JSON.stringify(state.history)'),run('before'));assert.equal(run('state.coins'),1010);
 assert.equal(run('state.dailyTasks[0].status'),'pending');assert.equal(run('state.dayModes.log.length'),1);
});
test('A real completion before switching to vacation still counts towards the next sprint streak',()=>{
 const {run,at}=runtime();
 run("state.habits=[{id:'n',name:'习惯',coins:5,createdDate:dateKey()}];completeHabit('n');saveDayModes(dateKey(),dateKey(),'vacation')");
 at('2026-10-19T11:00:00');run("state=loadState();runAutomaticChecks();completeHabit('n')");
 assert.equal(run('currentStreak()'),2);assert.equal(run('state.coins'),1010);
});
test('Previous-day sprint correction grants the reward on its original date exactly once',()=>{
 const {run,at}=runtime();run("saveDayModes(dateKey(),dateKey(),'sprint');const id=saveSprintTask({name:'昨日',start:'10:00',end:'11:00'})");
 at('2026-10-19T10:00:00');run('runAutomaticChecks();undoLastAction();state=loadState();runAutomaticChecks()');
 assert.equal(run('state.coins'),1050);assert.equal(run('completeDailyTask(id)'),false);
 assert.equal(run('state.history.length'),1);
 assert.equal(run('state.history[0].date'),'2026-10-18');
 assert.equal(run('state.history[0].reversedSprintFailure.refundedCoins'),200);
});
test('Settlement itself rejects a completion crossing the deadline, even before the scanner runs',()=>{
 const {run,at}=runtime();run("saveDayModes(dateKey(),dateKey(),'sprint');saveSprintTask({name:'边界',start:'10:00',end:'11:00'})");
 at('2026-10-18T11:00:00');assert.equal(run("settleDailyTask(state.dailyTasks[0],'completed')"),null);
 assert.equal(run('state.coins'),1000);run('runAutomaticChecks();runAutomaticChecks()');assert.equal(run('state.coins'),800);
});

test('History correction makes one atomic write, uses original debit and task reward, and can retry',async()=>{
 const {run,at}=runtime();
 run("saveDayModes(dateKey(),dateKey(),'sprint');saveSprintTask({name:'旧金额任务',start:'10:00',end:'11:00'})");
 at('2026-10-18T11:00:00');
 run(`runAutomaticChecks({showToast:false});const failure=state.history[0].id;
 Object.assign(state.dailyTasks[0],{ruleVersion:1,reward:17.5,penalty:175});saveState();
 const original=JSON.stringify(state);
 askForConfirmation=async()=>true;let writes=0;const write=localStorage.setItem;
 localStorage.setItem=()=>{writes++;throw Error('storage full');};`);
 await run('deleteHistoryDayRecord(failure)');
 assert.equal(run('JSON.stringify(state)===original'),true);
 assert.equal(run('loadState().dailyTasks[0].status'),'failed');
 assert.equal(run('loadState().coins'),800);
 run('localStorage.setItem=(...args)=>{writes++;write(...args);};');
 await run('Promise.all([deleteHistoryDayRecord(failure),deleteHistoryDayRecord(failure)])');
 assert.equal(run('writes'),2);
 assert.equal(run('state.coins'),1017.5);
 assert.equal(run('state.dailyTasks[0].status'),'completed');
 assert.equal(run('state.history.length'),1);
 assert.equal(run('state.history[0].coinDelta'),17.5);
 assert.equal(run('state.history[0].reversedSprintFailure.original.coinDelta'),-200);
 assert.equal(run('state.totals.coinsPenalty'),0);
 run('const backup=createLifeOSBackup();restoreLifeOSBackup(backup);state=loadState();runAutomaticChecks()');
 assert.equal(run('state.coins'),1017.5);
 assert.equal(run('state.history[0].reversedSprintFailure.original.id'),run('failure'));
});

test('Old refund with the original result removed is ambiguous and must never issue more coins',()=>{
 const {run,at}=runtime();
 run("saveDayModes(dateKey(),dateKey(),'sprint');saveSprintTask({name:'旧记录',start:'10:00',end:'11:00'})");
 at('2026-10-18T11:00:00');
 run(`runAutomaticChecks({showToast:false});const oldFailure=state.history[0];
 recordDeletionCorrection({originalEntries:[oldFailure],amount:200,day:dateKey(),title:'任务失败纠错'});
 removeHistoryEntry(oldFailure);applyHistoryRecordDeletion(oldFailure,dateKey());saveState();
 state=loadState();runAutomaticChecks();state=loadState();runAutomaticChecks();`);
 assert.equal(run('state.coins'),1000);
 assert.equal(run('state.dailyTasks[0].status'),'failed');
 assert.equal(run('state.history.length'),1);
 assert.equal(run('state.history[0].type'),'day_record_correction');
});

test('Undoing an automatic batch corrects sprint tasks without changing how habits are undone',()=>{
 const {run,at}=runtime();
 run(`saveDayModes(dateKey(),dateKey(),'sprint');
 state.habits=[{id:'h',name:'普通习惯',coins:5,createdDate:dateKey()}];
 saveSprintTask({name:'跨日冲刺',start:'23:00',end:'24:00'});`);
 at('2026-10-19T00:00:00');
 run('runAutomaticChecks()');
 assert.equal(run('state.coins'),750);
 assert.equal(run('pendingUndo.habitEntries.length'),1);
 run('undoLastAction();state=loadState();runAutomaticChecks();');
 assert.equal(run('state.coins'),1050);
 assert.equal(run('state.dailyTasks[0].status'),'completed');
 assert.equal(run('state.history.length'),1);
 assert.equal(run("Boolean(state.habitFailures['2026-10-18'].h)"),true);
});

test('Hourly range creates no empty obligations; expansion, shortening and 24:00 retain data',()=>{
 const {run}=runtime();run("saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(12,21)");
 assert.equal(run('state.dayModes.sprintRanges[dateKey()].endHour-state.dayModes.sprintRanges[dateKey()].startHour'),9);
 assert.equal(run('state.dailyTasks.length'),0);
 assert.throws(()=>run('saveSprintRange(21,12)'));assert.throws(()=>run('saveSprintRange(12,12)'));assert.throws(()=>run('saveSprintRange(12.5,21)'));
 run("const hourId=saveSprintHour(dateKey(),12,'剪辑');saveSprintRange(10,22);state=loadState()");
 assert.equal(run('sprintHourTask(dateKey(),12).id'),run('hourId'));
 assert.throws(()=>run('saveSprintRange(13,22)'));
 run("saveSprintHour(dateKey(),12,'修改');saveSprintHour(dateKey(),12,'');saveSprintRange(13,24)");
 assert.equal(run('state.dailyTasks[0].status'),'deleted');assert.equal(run('state.history.length'),0);
 assert.equal(run("dateKey(new Date(sprintWindowForDay(dateKey(),'23:00','24:00').endsAt))"),'2026-10-19');
 run('const b=createLifeOSBackup();restoreLifeOSBackup(b)');assert.equal(run('state.dayModes.sprintRanges[dateKey()].endHour'),24);
});
test('Hourly completion, Undo and timeout share stable settlement; settled slots cannot be recycled',()=>{
 const {run,at}=runtime();run("saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(10,14);const hourId=saveSprintHour(dateKey(),10,'工作');completeDailyTask(hourId);completeDailyTask(hourId)");
 assert.equal(run('state.coins'),1050);assert.throws(()=>run("saveSprintHour(dateKey(),10,'')"));assert.throws(()=>run('saveSprintRange(11,14)'));
 run('undoLastAction();completeDailyTask(hourId)');assert.equal(run('state.coins'),1050);
 run("saveSprintHour(dateKey(),11,'后续')");at('2026-10-18T12:00:00');run('runAutomaticChecks();state=loadState();runAutomaticChecks()');
 assert.equal(run('state.coins'),850);assert.equal(run("state.history.filter(h=>h.type==='task_failed').length"),1);
 run('undoLastAction();state=loadState();runAutomaticChecks()');assert.equal(run('state.coins'),1100);
 run('completeDailyTask(sprintHourTask(dateKey(),11).id)');assert.equal(run('state.coins'),1100);
 run("saveDayModes(dateKey(),dateKey(),'vacation');saveDayModes(dateKey(),dateKey(),'sprint')");assert.equal(run('sprintHourTask(dateKey(),11).status'),'completed');
 at('2026-10-19T12:00:00');run('runAutomaticChecks();state=loadState();runAutomaticChecks()');assert.equal(run('state.coins'),1100);assert.equal(run('state.dayModes.sprintRanges[dateKey()]'),undefined);
});
test('Empty hours never settle; year-boundary deadlines retain one historical penalty',()=>{
 const {run,at}=runtime('2026-12-31T22:00:00');
 run("saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(0,24);saveSprintHour(dateKey(),23,'年末行动')");
 at('2027-01-01T00:00:00');run('runAutomaticChecks();state=loadState();runAutomaticChecks()');
 assert.equal(run('state.coins'),800);assert.equal(run('state.history.length'),1);
 assert.equal(run('state.history[0].date'),'2026-12-31');assert.equal(run('dailyTasksForToday().length'),0);
 assert.throws(()=>run("saveSprintHour('2026-12-31',23,'修改历史')"));
 const empty=runtime();empty.run("saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(0,24)");empty.at('2026-10-19T10:00:00');empty.run('runAutomaticChecks();state=loadState();runAutomaticChecks()');
 assert.equal(empty.run('state.coins'),1000);assert.equal(empty.run('state.history.length'),0);
});
test('A nonexistent daylight-saving hour cannot crash or create a billable obligation',()=>{
 const {run}=runtime('2026-03-29T00:00:00');run("saveDayModes(dateKey(),dateKey(),'sprint');saveSprintRange(0,24)");
 assert.equal(run('sprintHourWindow(dateKey(),1)'),null);
 assert.throws(()=>run("saveSprintHour(dateKey(),1,'不存在的小时')"));
 assert.equal(run('state.dailyTasks.length'),0);assert.equal(run('state.coins'),1000);
});
