const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(root + '/')) return res.writeHead(403).end();
  fs.readFile(file, (error, data) => {
    if (error) return res.writeHead(404).end();
    res.setHeader('Content-Type', ({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'})[path.extname(file)] || 'application/json');
    res.end(data);
  });
});
(async () => {
  let browser;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      ...(process.env.LIFEOS_TEST_PROXY ? {proxy:{server:process.env.LIFEOS_TEST_PROXY,bypass:'localhost,127.0.0.1'}} : {})
    });
    for (const [width,height] of [[375,812],[390,844],[393,852],[402,874],[430,932]]) {
      const context = await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,timezoneId:'Asia/Shanghai'});
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-11-27T20:51:00+08:00'));
      await page.goto(process.env.LIFEOS_TEST_URL || `http://127.0.0.1:${server.address().port}`);
      await page.waitForFunction(()=>LifeOSPersistence.writable);
      await page.addStyleTag({content:`
        .q-screen:has(> .q-stats-page.active) { --stats-safe-top: 59px; --stats-safe-bottom: 34px; }
        .bottom-nav { bottom: 34px; }
        .view.active { animation: none; }
      `});
      await page.evaluate(() => {
        state.coins=80.75;
        state.streak=11;state.lastCompletedDate=dateKey();
        state.rewards=[{id:'a',name:'一个首饰',currentCoins:0,totalCoins:200},{id:'b',name:'一件衣服',currentCoins:90,totalCoins:200}];
        state.achievements=[];
        state.dailyReviews['2026-10-27']={dailyScore:8};
        recordCoinEvent({type:'task_completed',amount:50,date:dateKey(),history:{name:'测试完成',taskId:'done'}});
        recordCoinEvent({type:'task_failed',amount:-20,date:'2026-11-23',history:{name:'测试未完成',taskId:'failed'}});
        recordCoinEvent({type:'task_completed',amount:5,date:'2026-11-24',history:{name:'测试小额',taskId:'small'}});
        saveState();render();
      });
      await page.locator('[data-nav="stats"]').tap();
      const stats=page.locator('.q-stats-page');
      assert.equal(await stats.locator('#dailyScoreTrendChart,[data-stats-range]').count(),0);
      assert.equal(await stats.locator('#statStreak').innerText(),'11');
      assert.equal(await stats.locator('#statCoins').innerText(),'115');
      assert.deepEqual(await stats.locator('progress').evaluateAll(nodes=>nodes.map(n=>n.value)),[0,45]);
      assert.equal(await stats.locator('.calendar-day.today.net-4').count(),1);
      assert.equal(await stats.locator('.calendar-day.bad-3').count(),1);
      assert.equal(await stats.locator('.calendar-day.net-1').count(),1);
      const evidence=process.env.LIFEOS_EVIDENCE_DIR || path.join(root,'outputs/life-rpg/test-evidence');fs.mkdirSync(evidence,{recursive:true});
      for (const [weeks,days,leading] of [[6,30,6],[5,31,3]]) {
        const layout = await stats.evaluate(el => {
          const rect = node => node.getBoundingClientRect();
          const blocks=[...el.children].map(n=>[n.className,Math.round(rect(n).top),Math.round(rect(n).height)]);
          const grid=el.querySelector('.calendar-grid'), legend=el.querySelector('.heat-legend');
          return {
            blocks,weeks:new Set([...grid.children].map(n=>rect(n).top)).size,
            days:grid.querySelectorAll('button').length,leading:grid.querySelectorAll('.calendar-empty').length,
            legendBottom:Math.round(rect(legend).bottom),cardBottom:Math.round(rect(el.querySelector('.chart-card')).bottom),navTop:Math.round(rect(document.querySelector('.bottom-nav')).top),
            legendRows:new Set([...legend.children].map(n=>rect(n).top)).size,
            metricHeight:Math.round(rect(el.querySelector('.stat-card')).height),
            cellHeight:Math.round(rect(grid.querySelector('button')).height),
            cellWidth:Math.round(rect(grid.querySelector('button')).width),
            overflow:document.documentElement.scrollWidth>innerWidth,scroll:window.scrollY
          };
        });
        assert.equal(layout.weeks,weeks);assert.equal(layout.days,days);assert.equal(layout.leading,leading);
        assert.equal(layout.overflow,false);assert.equal(layout.scroll,0);assert.equal(layout.legendRows,1);
        assert.ok(layout.cellHeight>=32 && layout.cellHeight/layout.cellWidth>=0.75 && layout.cellHeight/layout.cellWidth<=1.18,JSON.stringify(layout));
        assert.ok(layout.metricHeight>=80&&layout.metricHeight<=95);
        await page.screenshot({path:path.join(evidence,`stats-${width}-${weeks}weeks.png`)});
        console.log(JSON.stringify({width,height,...layout}));
        assert.ok(layout.legendBottom+8<=layout.navTop && layout.cardBottom<=layout.navTop,JSON.stringify(layout));
        if(width>=390)assert.ok(layout.navTop-layout.cardBottom>=16 && layout.navTop-layout.cardBottom<=24,JSON.stringify(layout));
        await page.locator(`[data-heat-month="${weeks===6?'prev':'next'}"]`).tap();
      }
      await stats.locator('.calendar-day.today').tap();
      await page.locator('#dayDetailBackdrop').waitFor({state:'visible'});
      assert.match(await page.locator('#dayDetailContent').innerText(),/测试完成/);
      await page.evaluate(()=>closeDayDetail());
      assert.equal(await page.evaluate(()=>validateLifeOSBackup(createLifeOSBackup()).dailyReviews['2026-10-27'].dailyScore),8);
      await page.evaluate(()=>{
        state.rewards.push(...Array.from({length:14},(_,i)=>({id:'extra-'+i,name:'额外基金 '+i,currentCoins:0,totalCoins:100})));
        render();
      });
      assert.equal(await stats.locator('progress').count(),16);
      await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
      const legend = await stats.locator('.heat-legend').boundingBox(), nav = await page.locator('.bottom-nav').boundingBox();
      assert.ok(legend.y>=0 && legend.y+legend.height+8<=nav.y);
      assert.deepEqual(errors,[]);
      await context.close();
    }
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode=1; });
