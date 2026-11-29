const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),server=http.createServer((req,res)=>{const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));if(!file.startsWith(root+'/'))return res.writeHead(403).end();try{res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
 ...(process.env.LIFEOS_TEST_PROXY?{proxy:{server:process.env.LIFEOS_TEST_PROXY,bypass:'localhost,127.0.0.1'}}:{})});
 for(const [width,height] of [[375,812],[390,844],[402,874],[430,932]]){
   const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,timezoneId:'Asia/Shanghai'});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(7000);
   await page.clock.setFixedTime(new Date('2026-11-29T10:00:00+08:00'));
   await page.goto(process.env.LIFEOS_TEST_URL||'http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>LifeOSPersistence.writable);
   await page.addStyleTag({content:'.view.active{animation:none!important}'});
   const ids=await page.evaluate(()=>{
     const p=saveOutlineProject({name:'已有项目'}),g=saveWorkbenchGroup(p,{name:'原有分类'}),q=saveOutlineProject({name:'另一个项目'});
     saveWorkbenchNote({projectId:p,groupId:g,text:'已有第一行\n已有第二行'});
     const task=saveWorkbenchTask({projectId:p,groupId:g,name:'已关联任务'});
     saveSprintRange(10,18);const execution=addWorkbenchToday(task,{hour:10});return {p,q,task,execution};
   });
   await page.locator('[data-nav=workbench]').tap();
   const cards=page.locator('[data-notebook-card]'), textbox=page.getByRole('textbox',{name:'想到什么就写下来'});
   assert.equal(await cards.count(),2);assert.equal(await page.locator('[data-outline-row],[data-notebook-handle]').count(),0);
   for(const text of ['移到笔记','需要修改','待办三','待办四','待办五']){
     await textbox.fill(text);await textbox.press('Enter');assert.equal(await textbox.inputValue(),'');
     assert.ok(await textbox.evaluate(el=>document.activeElement===el));
   }
   assert.equal(await page.locator('[data-notebook-item]').count(),4);
   await page.locator('[data-notebook-expand]').tap();assert.equal(await page.locator('[data-notebook-item]').count(),5);
   await page.getByRole('button',{name:'需要修改',exact:true}).tap();
   const edit=page.getByRole('textbox',{name:'编辑随手记'});await edit.fill('已直接编辑');await edit.press('Enter');
   await page.getByRole('button',{name:'完成：已直接编辑',exact:true}).tap();
   assert.equal(await page.getByRole('button',{name:'已直接编辑',exact:true}).count(),0);
   await page.locator('[data-notebook-completed]').tap();
   await page.getByRole('button',{name:'恢复待办：已直接编辑',exact:true}).tap();
   await page.getByRole('button',{name:'已直接编辑',exact:true}).waitFor();
   const openMenu=async(locator)=>{
     const cdp=await context.newCDPSession(page);
     await locator.scrollIntoViewIfNeeded();const box=await locator.boundingBox(),point={x:box.x+box.width/2,y:box.y+box.height/2};
     await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
     await page.waitForTimeout(530);
     assert.ok(await page.locator('#sheetBackdrop').isVisible(),JSON.stringify(await page.evaluate(({x,y})=>({hit:document.elementFromPoint(x,y)?.outerHTML?.slice(0,150),press:Boolean(notebookUI.press),menu:notebookUI.menu}),point)));
     await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
     await cdp.detach();
   };
   await openMenu(page.getByRole('button',{name:'移到笔记',exact:true}));
   await page.locator('[data-notebook-menu=move]').tap();await page.locator('[data-notebook-move="'+ids.p+'"]').tap();
   assert.equal(await page.getByRole('button',{name:'移到笔记',exact:true}).count(),0);
   await page.getByRole('button',{name:'新建项目'}).tap();
   await page.getByRole('textbox',{name:'项目名称'}).fill('新笔记');
   await page.locator('#sheetForm').getByRole('button',{name:'保存',exact:true}).tap();assert.equal(await cards.count(),3);
   const first=page.locator('[data-notebook-open="'+ids.p+'"]');
   await openMenu(first);await page.getByRole('button',{name:'编辑名称'}).tap();
   await page.getByRole('textbox',{name:'项目名称'}).fill('项目新名称');
   await page.locator('#sheetForm').getByRole('button',{name:'保存',exact:true}).tap();
   await openMenu(first);await page.locator('[data-notebook-menu=icon]').tap();await page.getByRole('button',{name:'相机',exact:true}).tap();
   await openMenu(first);await page.locator('[data-notebook-menu=size]').tap();
   assert.equal(await first.locator('svg').getAttribute('data-lucide'),'camera');
   assert.equal(await page.locator('.notebook-card-wide').count(),1);
   await openMenu(first);await page.locator('[data-notebook-menu=sort]').tap();
   const firstHandle=cards.first().locator('[data-notebook-handle]'), target=cards.nth(1);
   if(width===390){
     const cdp=await context.newCDPSession(page),a=await firstHandle.boundingBox(),b=await target.boundingBox();
     const from={x:a.x+a.width/2,y:a.y+a.height/2},to={x:b.x+b.width/2,y:b.y+b.height/2};
     await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});
     await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[to]});
     await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   }else{await firstHandle.focus();await firstHandle.press('ArrowDown');}
   assert.equal(await cards.first().getAttribute('data-notebook-card'),ids.q);
   await page.locator('[data-notebook-sort-done]').tap();
   assert.equal(await page.locator('[data-notebook-handle]').count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   const evidence=process.env.LIFEOS_EVIDENCE_DIR||path.join(root,'outputs/life-rpg/test-evidence');
   fs.mkdirSync(evidence,{recursive:true});await page.screenshot({path:path.join(evidence,'workbench-'+width+'.png')});
   await first.tap();
   const editor=page.getByRole('textbox',{name:'项目笔记'});
   assert.match(await editor.innerText(),/原有分类[\s\S]*已关联任务[\s\S]*已有第一行[\s\S]*已有第二行[\s\S]*移到笔记/);
   await editor.locator('.notebook-linked-task button').first().tap();
   assert.equal(await page.evaluate(id=>state.dailyTasks.find(t=>t.id===id).status,ids.execution),'completed');
   assert.equal(await page.evaluate(()=>state.coins),50);
   await editor.press('End');
   await editor.locator('p').last().tap();
   await page.keyboard.insertText('拍摄笔记');await page.locator('[data-notebook-command=heading]').tap();
   assert.equal(await editor.locator('h1').innerText(),'拍摄笔记');
   await page.locator('[data-notebook-command=heading]').tap();
   assert.match(await editor.locator('h2').last().innerText(),/拍摄笔记/);
   await page.keyboard.press('End');await page.keyboard.press('Enter');
   await page.locator('[data-notebook-command=bullets]').tap();await page.keyboard.insertText('器材');
   await page.keyboard.press('Enter');await page.keyboard.insertText('脚架');
   assert.equal(await editor.locator('li').count(),2);
   await page.keyboard.press('Enter');await page.keyboard.press('Enter');
   await page.locator('[data-notebook-command=todo]').tap();await page.keyboard.insertText('检查电池');
   await page.keyboard.press('Enter');await page.keyboard.press('Enter');await page.keyboard.insertText('新的段落');
   assert.equal(await editor.locator('.notebook-todo').count(),2);
   const check=editor.locator('.notebook-todo').last().getByRole('button');await check.tap();
   assert.equal(await check.getAttribute('aria-pressed'),'true');assert.equal(await page.evaluate(()=>state.coins),50);
   await page.locator('[data-notebook-command=undo]').tap();assert.equal(await check.getAttribute('aria-pressed'),'false');
   assert.equal(await editor.locator('p').last().innerText(),'新的段落');
   if(width===402){
     const cdp=await context.newCDPSession(page);
     await editor.locator('p').last().tap();await page.keyboard.press('End');await page.keyboard.press('Enter');
     await cdp.send('Input.imeSetComposition',{text:'zhongwen',selectionStart:8,selectionEnd:8});
     await cdp.send('Input.insertText',{text:'中文输入'});
     await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent.includes('中文输入'));
     assert.doesNotMatch(await editor.innerText(),/zhongwen/);
     await page.evaluate(()=>{
       Object.defineProperty(visualViewport,'height',{configurable:true,value:400});
       visualViewport.dispatchEvent(new Event('resize'));
     });
     assert.equal(await page.locator('.bottom-nav').isVisible(),false);
     await page.waitForFunction(()=>notebookUI.editor.caret().bottom<=visualViewport.height+visualViewport.offsetTop);
     await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));});
     assert.equal(await page.locator('.bottom-nav').isVisible(),true);
     await cdp.detach();
   }
   await page.screenshot({path:path.join(evidence,'workbench-note-'+width+'.png')});
   await page.reload();await page.waitForFunction(()=>LifeOSPersistence.writable);
   await page.locator('[data-nav=workbench]').tap();assert.equal(await cards.first().getAttribute('data-notebook-card'),ids.q);
   await first.tap();assert.match(await editor.innerText(),/拍摄笔记[\s\S]*脚架[\s\S]*检查电池[\s\S]*新的段落/);
   assert.equal(await page.evaluate(()=>createLifeOSBackup().data.workbench.notebook.version),1);
   if(width===402)assert.match(await editor.innerText(),/中文输入/);
   await page.getByRole('button',{name:'返回工作台'}).tap();
   await openMenu(page.getByRole('button',{name:'新笔记',exact:true}));
   await page.locator('[data-notebook-menu=delete-project]').tap();
   await page.locator('#confirmAcceptBtn').tap();
   assert.equal(await cards.count(),2);
   assert.ok(await page.evaluate(()=>state.workbench.projects.some(p=>p.name==='新笔记'&&p.status==='deleted')));
   assert.equal(await page.evaluate(()=>state.coins),50);assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,inbox:true,move:true,note:true,sort:true,linkedOnce:true,reload:true}));
   await context.close();
 }
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
