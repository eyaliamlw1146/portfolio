// Offline, single-browser smoke tests for the portfolio. CI supplies its
// installed Chrome and pinned JS test dependencies; no browser download.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const deps = process.env.PORTFOLIO_TEST_MODULES || path.join(root, 'node_modules');
const puppeteer = require(path.join(deps, 'puppeteer-core'));
const axe = path.join(deps, 'axe-core', 'axe.min.js');
const browserPath = process.env.BROWSER_PATH || (process.platform === 'win32'
  ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  : '/usr/bin/google-chrome');
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.js':'application/javascript; charset=utf-8','.json':'application/json','.svg':'image/svg+xml',
  '.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg',
  '.gif':'image/gif','.ico':'image/x-icon','.mp3':'audio/mpeg','.mp4':'video/mp4',
  '.wav':'audio/wav','.vtt':'text/vtt; charset=utf-8','.pdf':'application/pdf',
  '.woff':'font/woff','.woff2':'font/woff2'};

const server = http.createServer((req, res) => {
  try {
    let request = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!request.startsWith('/portfolio/')) { res.writeHead(404).end(); return; }
    let file = path.resolve(root, request.slice('/portfolio/'.length));
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    const size = fs.statSync(file).size;
    const headers = {'Content-Type':mime[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Accept-Ranges':'bytes','Cache-Control':'no-store'};
    let start=0, end=size-1, status=200;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      start=Number(range[1]); end=range[2] ? Math.min(end,Number(range[2])) : end;
      if (start>end || start>=size) { res.writeHead(416,{'Content-Range':'bytes */'+size}).end(); return; }
      status=206; headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
    }
    headers['Content-Length']=size===0?0:end-start+1;
    res.writeHead(status,headers);
    if (req.method==='HEAD'||!size) { res.end(); return; }
    const stream=fs.createReadStream(file,{start,end});
    res.on('close',()=>stream.destroy());
    stream.on('error',()=>res.destroy());
    stream.pipe(res);
  } catch { if(!res.headersSent)res.writeHead(404); res.end(); }
});

async function run() {
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  const failures=[];
  try {
    browser=await puppeteer.launch({executablePath:browserPath,headless:true,
      args:['--disable-background-networking','--no-first-run','--mute-audio']});
    const page=(await browser.pages())[0]||await browser.newPage();
    await page.setCacheEnabled(false);
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    // The test is deliberately offline except for the loopback static server.
    // External links and provider availability are reviewed separately.
    await page.setRequestInterception(true);
    const cdp = await page.createCDPSession();
    await cdp.send('Network.enable');
    let blocked=0, errors=[], bad=[], audioBytes=0;
    const audioReqs=new Set();
    cdp.on('Network.requestWillBeSent',e=>{
      if(/\.(mp3|m4a|wav)(\?|$)/i.test(e.request.url))audioReqs.add(e.requestId);
    });
    cdp.on('Network.dataReceived',e=>{
      if(audioReqs.has(e.requestId))audioBytes+=(e.encodedDataLength||e.dataLength||0);
    });
    page.on('request',r=>{
      if(r.url().startsWith(origin+'/') || /^(data:|blob:|about:)/.test(r.url()))r.continue();
      else { blocked++; r.abort(); }
    });
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.url().startsWith(origin+'/')&&r.status()>=400)bad.push(r.status()+' '+r.url());});
    page.on('requestfailed',r=>{
      const reason=r.failure()?.errorText||'request failed';
      if(r.url().startsWith(origin+'/')&&!reason.includes('ERR_ABORTED'))bad.push(reason+' '+r.url());
    });
    const cases=[
      ['Ian-Wood/index.html',390,844],
      ['Ian-Wood/index.html',1440,900],
      ['Ian-Wood/broadcast.html',390,844],
      ['Ian-Wood/transcripts/2018-04-03.html',390,844],
      ['Ian-Wood/transcripts/2018-04-03.html',320,640],
      ['galleries/dei-ecosystem/index.html',390,844],
      ['galleries/dei-ecosystem/index.html',1440,900],
      ['galleries/greeting-cards/index.html',1440,900],
      ['Ian-Wood/collection.html#dei',390,844],
      ['Ian-Wood/discourse.html',1440,900],
      ['Ian-Wood/discourse.html',390,844],
      ['Ian-Wood/discourse.html#jan18',390,844],
      ['Ian-Wood/discourse.html#apr18',390,844],
      ['Ian-Wood/scholarship-accessible.html',320,640],
    ];
    for(const [file,width,height] of cases){
      errors=[];bad=[];blocked=0;audioBytes=0;audioReqs.clear();
      await page.setViewport({width,height});
      await page.goto(origin+'/portfolio/'+file,{waitUntil:'load',timeout:30000});
      // Allow lazy resources already in the viewport and layout to settle.
      await new Promise(resolve=>setTimeout(resolve,600));
      const result=await page.evaluate(()=>{
        const nav=performance.getEntriesByType('navigation')[0];
        return {viewport:innerWidth,scroll:document.documentElement.scrollWidth,
          bytes:(nav?.transferSize||0)+performance.getEntriesByType('resource')
            .filter(r=>r.name.startsWith(location.origin+'/')).reduce((n,r)=>n+r.transferSize,0),
          brokenImages:[...document.images].filter(i=>i.complete&&i.currentSrc&&!i.naturalWidth)
            .filter(i=>i.currentSrc.startsWith(location.origin+'/')).map(i=>i.currentSrc),
          reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches};
      });
      await page.addScriptTag({path:axe});
      const audit=await page.evaluate(async()=>await axe.run(document,{runOnly:{type:'tag',
        values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
      const label=file+' @ '+width+'px';
      const violations=audit.violations.map(v=>v.id);
      if(result.scroll>result.viewport+1)failures.push(label+': horizontal overflow '+result.scroll);
      if(!result.reducedMotion)failures.push(label+': reduced-motion emulation not active');
      if(errors.length||bad.length||result.brokenImages.length)failures.push(label+': '+JSON.stringify({errors,bad,images:result.brokenImages}));
      if(violations.length)failures.push(label+': axe '+violations.join(', '));
      if(audioBytes>0)
        failures.push(label+': cold-load audio transfer '+audioBytes+' bytes (expected 0)');
      if(file==='Ian-Wood/index.html'&&width===1440&&result.bytes>460800)
        failures.push(label+': initial local transfer '+result.bytes+' exceeds 450 KiB');
      if(file.includes('dei-ecosystem')&&width===1440&&result.bytes>950000)
        failures.push(label+': initial local transfer '+result.bytes+' exceeds 950 KB');
      if(file.includes('greeting-cards')&&width===1440&&result.bytes>950000)
        failures.push(label+': initial local transfer '+result.bytes+' exceeds 950 KB');
      if(file.includes('/transcripts/')){
        // Confirm keyboard access to the transcript without needing pointer input.
        await page.keyboard.press('Tab');
        const skip=await page.evaluate(()=>document.activeElement?.getAttribute('href')==='#transcript-main');
        if(!skip)failures.push(label+': transcript skip link not reachable as first Tab stop');
      }
      if(file==='Ian-Wood/discourse.html'){
        const covers=await page.evaluate(()=>[...document.querySelectorAll('.cover img')].map(img=>{
          const r=img.getBoundingClientRect();
          return {src:img.getAttribute('src'),width:r.width,height:r.height,ratio:r.height?r.width/r.height:0};
        }));
        const expected=560/725;
        if(covers.length<6)failures.push(label+': expected 6 Discourse covers, found '+covers.length);
        for(const c of covers){
          if(!c.width||!c.height||Math.abs(c.ratio-expected)>0.03)
            failures.push(label+': cover '+c.src+' aspect ratio '+c.ratio.toFixed(3)+' ('+Math.round(c.width)+'x'+Math.round(c.height)+') outside 560/725 tolerance');
        }
      }
      if(file==='Ian-Wood/index.html'){
        const state=()=>page.evaluate(()=>{
          const b=document.querySelector('#motion');
          return {label:b?.getAttribute('aria-label'),text:b?.querySelector('span')?.textContent,
            pressed:b?.getAttribute('aria-pressed')};
        });
        const before=await state();
        await page.focus('#motion'); await page.keyboard.press('Space');
        const after=await state();
        if(before.label!==before.text||after.label!==after.text||before.pressed===after.pressed)
          failures.push(label+': motion toggle accessible label/pressed state did not follow keyboard activation');
        await page.keyboard.press('Space');
      }
      console.log(JSON.stringify({label,...result,audioBytes,axeViolations:violations.length,externalRequestsBlocked:blocked}));
    }
  } finally {
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
  if(failures.length){for(const f of failures)console.error('FAIL:',f);process.exitCode=1;}
  else console.log('PASS: browser reflow, local runtime, axe, reduced motion, transcript keyboard and DEI cold-load budget.');
}
run().catch(e=>{console.error(e);process.exitCode=1;server.close();});
