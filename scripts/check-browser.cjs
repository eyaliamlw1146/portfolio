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
  '.js':'application/javascript; charset=utf-8','.json':'application/json',
  '.webmanifest':'application/manifest+json','.svg':'image/svg+xml',
  '.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg',
  '.gif':'image/gif','.ico':'image/x-icon','.mp3':'audio/mpeg','.mp4':'video/mp4',
  '.wav':'audio/wav','.vtt':'text/vtt; charset=utf-8','.pdf':'application/pdf',
  '.woff':'font/woff','.woff2':'font/woff2'};

function parseRgba(str) {
  const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(str || '');
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}
function compositeOver(fg, bg) {
  const a = fg[3];
  return [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a),
    1,
  ];
}
function relLuminance([r, g, b]) {
  const lin = v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrastRatio(c1, c2) {
  const l1 = relLuminance(c1), l2 = relLuminance(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function stylesDiffer(a, b) {
  if (!a || !b) return false;
  return ['backgroundColor','color','borderTopColor','borderTopWidth','borderBottomColor','borderBottomWidth','outlineStyle','outlineColor','textDecorationLine']
    .some(k => a[k] !== b[k]);
}
async function settleFrames(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function getAccessibleName(cdp, selector) {
  const { root: doc } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.nodeId, selector });
  if (!nodeId) return null;
  try {
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    const node = (nodes || []).find(n => !n.ignored) || nodes?.[0];
    return node?.name?.value ?? '';
  } finally {
    await cdp.send('Accessibility.disable').catch(() => {});
  }
}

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
    let blocked=0, errors=[], bad=[], audioBytes=0, blockAccessibilityCss=false;
    const audioReqs=new Set();
    cdp.on('Network.requestWillBeSent',e=>{
      if(/\.(mp3|m4a|wav)(\?|$)/i.test(e.request.url))audioReqs.add(e.requestId);
    });
    cdp.on('Network.dataReceived',e=>{
      if(audioReqs.has(e.requestId))audioBytes+=(e.encodedDataLength||e.dataLength||0);
    });
    page.on('request',r=>{
      if(blockAccessibilityCss && r.url().endsWith('/Ian-Wood/accessibility.css')){
        r.abort();
      } else if(r.url().startsWith(origin+'/') || /^(data:|blob:|about:)/.test(r.url())){
        r.continue();
      } else {
        blocked++;
        r.abort();
      }
    });
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.url().startsWith(origin+'/')&&r.status()>=400)bad.push(r.status()+' '+r.url());});
    page.on('requestfailed',r=>{
      if(blockAccessibilityCss && r.url().endsWith('/Ian-Wood/accessibility.css'))return;
      const reason=r.failure()?.errorText||'request failed';
      if(r.url().startsWith(origin+'/')&&!reason.includes('ERR_ABORTED'))bad.push(reason+' '+r.url());
    });
    const cases=[
      ['Ian-Wood/index.html',390,844],
      ['Ian-Wood/index.html',768,1024],
      ['Ian-Wood/index.html',820,1180],
      ['Ian-Wood/index.html',1440,900],
      ['Ian-Wood/constellation.html',1440,900],
      ['Ian-Wood/constellation.html',390,844],
      ['Ian-Wood/constellation.html',320,640],
      ['Ian-Wood/confirmed-evidence.html',1280,800],
      ['Ian-Wood/savories-sweets-back.html',1280,800],
      ['Ian-Wood/savories-sweets-back.html',390,844],
      ['Ian-Wood/savories-sweets-back.html',320,640],
      ['Ian-Wood/classic.html',1280,800],
      ['Ian-Wood/classic.html',390,844],
      ['Ian-Wood/classic.html',320,640],
      ['Ian-Wood/conversation.html',390,844],
      ['Ian-Wood/work.html',1280,800],
      ['Ian-Wood/work.html',390,844],
      ['Ian-Wood/work.html',320,640],
      ['Ian-Wood/skills.html',390,844],
      ['Ian-Wood/experience.html',1280,800],
      ['Ian-Wood/experience.html',390,844],
      ['Ian-Wood/community.html',1280,800],
      ['Ian-Wood/community.html',390,844],
      ['Ian-Wood/community.html',320,640],
      ['Ian-Wood/about.html',1440,900],
      ['Ian-Wood/about.html',768,1024],
      ['Ian-Wood/about.html',390,844],
      ['Ian-Wood/about.html',320,640],
      ['Ian-Wood/design.html',1440,900],
      ['Ian-Wood/design.html',1280,800],
      ['Ian-Wood/design.html',768,1024],
      ['Ian-Wood/design.html',390,844],
      ['Ian-Wood/design.html',320,640],
      ['Ian-Wood/research.html',1440,900],
      ['Ian-Wood/research.html',768,1024],
      ['Ian-Wood/research.html',390,844],
      ['Ian-Wood/research.html',320,640],
      ['Ian-Wood/editorial.html',390,844],
      ['Ian-Wood/cookies.html',1440,900],
      ['Ian-Wood/cookies.html',390,844],
      ['Ian-Wood/technology.html',1280,800],
      ['Ian-Wood/technology.html',390,844],
      ['Ian-Wood/technology.html',320,640],
      ['Ian-Wood/contact.html',1440,900],
      ['Ian-Wood/contact.html',390,844],
      ['Ian-Wood/broadcast.html',390,844],
      ['Ian-Wood/transcripts/2018-04-03.html',390,844],
      ['Ian-Wood/transcripts/2018-04-03.html',320,640],
      ['galleries/dei-ecosystem/index.html',390,844],
      ['galleries/dei-ecosystem/index.html',1440,900],
      ['galleries/iw-community/index.html',390,844],
      ['galleries/greeting-cards/index.html',1440,900],
      ['Ian-Wood/collection.html#dei',390,844],
      ['Ian-Wood/collection.html#films',1280,800],
      ['Ian-Wood/discourse.html',1440,900],
      ['Ian-Wood/discourse.html',390,844],
      ['Ian-Wood/discourse.html#jan18',390,844],
      ['Ian-Wood/discourse.html#apr18',390,844],
      ['Ian-Wood/scholarship-accessible.html',320,640],
      ['404.html',1440,900],
      ['404.html',390,844],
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
      // Wave 5: Display heading typography — hyphens: none and zero mid-word line breaks
      const headingCheck=await page.evaluate(checkBreaks=>{
        const badHyphens=[];
        const midWordBreaks=[];
        for(const el of [...document.querySelectorAll('h1, h2, h3')]){
          const r=el.getBoundingClientRect();
          const s=getComputedStyle(el);
          if(r.width<=0||r.height<=0||s.visibility==='hidden'||s.display==='none')continue;
          const text=(el.textContent||'').trim().replace(/\s+/g,' ').slice(0,60);
          if(s.hyphens!=='none')badHyphens.push({tag:el.tagName,hyphens:s.hyphens,text});
          if(!checkBreaks)continue;
          const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
          let node;
          while((node=walker.nextNode())){
            const str=node.nodeValue||'';
            const re=/[A-Za-z0-9]{2,}/g;
            let m;
            while((m=re.exec(str))){
              const range=document.createRange();
              range.setStart(node,m.index);
              range.setEnd(node,m.index+m[0].length);
              const rects=[...range.getClientRects()].filter(cr=>cr.width>0.5&&cr.height>0.5);
              const lineTops=[];
              for(const cr of rects){
                if(!lineTops.some(t=>Math.abs(t-cr.top)<=2))lineTops.push(cr.top);
              }
              if(lineTops.length>1)midWordBreaks.push({tag:el.tagName,word:m[0],lines:lineTops.length,text});
            }
          }
        }
        return {badHyphens,midWordBreaks};
      },(file==='Ian-Wood/about.html'||file==='Ian-Wood/design.html'||file==='Ian-Wood/research.html')&&width>=390);
      if(headingCheck.badHyphens.length)
        failures.push(label+': visible heading computed hyphens !== none '+JSON.stringify(headingCheck.badHyphens[0]));
      if(headingCheck.midWordBreaks.length)
        failures.push(label+': visible heading mid-word line break '+JSON.stringify(headingCheck.midWordBreaks[0]));
      if(file==='404.html'){
        const check404Layout=async modeLabel=>{
          const info=await page.evaluate(()=>{
            const header=document.querySelector('header.iw-return');
            const nav=document.querySelector('header.iw-return > nav');
            const links=nav?[...nav.querySelectorAll('a')]:[];
            const skip=document.querySelector('a.iw-skip');
            if(!header||!nav||links.length<2||!skip)return {missing:true};
            const navStyle=getComputedStyle(nav);
            const hRect=header.getBoundingClientRect();
            const nRect=nav.getBoundingClientRect();
            const iwRect=links[0].getBoundingClientRect();
            const workRect=links[1].getBoundingClientRect();
            const skipBefore=skip.getBoundingClientRect();
            skip.focus();
            const skipAfter=skip.getBoundingClientRect();
            skip.blur();
            return {
              display:navStyle.display,
              headerWidth:hRect.width,
              navWidth:nRect.width,
              iwRight:iwRect.right,
              workLeft:workRect.left,
              skipBeforeBottom:skipBefore.bottom,
              skipAfterTop:skipAfter.top,
              skipAfterBottom:skipAfter.bottom,
              scrollWidth:document.documentElement.scrollWidth,
              viewport:innerWidth
            };
          });
          if(info.missing){failures.push(label+' ('+modeLabel+'): missing 404 header/nav/skip elements');return;}
          if(info.display!=='flex')failures.push(label+' ('+modeLabel+'): header.iw-return > nav display is '+info.display+' (expected flex)');
          if(info.workLeft<=info.iwRight+8)failures.push(label+' ('+modeLabel+'): IW link not clearly separated left of Work ('+Math.round(info.iwRight)+' vs '+Math.round(info.workLeft)+')');
          if(info.navWidth<info.headerWidth*0.75)failures.push(label+' ('+modeLabel+'): header.iw-return > nav collapsed to '+Math.round(info.navWidth)+'px of '+Math.round(info.headerWidth)+'px');
          if(info.skipBeforeBottom>0)failures.push(label+' ('+modeLabel+'): .iw-skip visible before focus (bottom='+Math.round(info.skipBeforeBottom)+')');
          if(info.skipAfterTop<0||info.skipAfterBottom<=0)failures.push(label+' ('+modeLabel+'): .iw-skip not visible on focus (top='+Math.round(info.skipAfterTop)+', bottom='+Math.round(info.skipAfterBottom)+')');
          if(info.scrollWidth>info.viewport+1)failures.push(label+' ('+modeLabel+'): horizontal overflow '+info.scrollWidth);
        };
        await check404Layout('with accessibility.css');
        blockAccessibilityCss=true;
        try{
          errors=[];bad=[];
          await page.goto(origin+'/portfolio/'+file,{waitUntil:'load',timeout:30000});
          await new Promise(resolve=>setTimeout(resolve,200));
          if(errors.length||bad.length)failures.push(label+' (without accessibility.css): '+JSON.stringify({errors,bad}));
          await check404Layout('without accessibility.css');
        } finally {
          blockAccessibilityCss=false;
        }
      }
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
      if(file==='Ian-Wood/design.html'){
        const covers=await page.evaluate(()=>[...document.querySelectorAll('.cover-scene img')].map(img=>{
          const cw=img.clientWidth, ch=img.clientHeight;
          const nw=img.naturalWidth, nh=img.naturalHeight;
          return {
            src:img.getAttribute('src'),
            cw, ch, nw, nh,
            ratio:ch?cw/ch:0,
            expected:nh?nw/nh:0
          };
        }));
        if(covers.length<2)failures.push(label+': expected 2 .cover-scene images, found '+covers.length);
        for(const c of covers){
          if(!c.cw||!c.ch||!c.nw||!c.nh||Math.abs(c.ratio-c.expected)>0.03)
            failures.push(label+': hero cover '+c.src+' aspect ratio '+c.ratio.toFixed(3)+' ('+c.cw+'x'+c.ch+') outside natural '+c.expected.toFixed(3)+' tolerance');
        }
      }
      if(file==='Ian-Wood/index.html'){
        const sphereNav=await page.evaluate(()=>{
          const a=document.querySelector('header nav a[href="#sphere"]');
          if(!a)return null;
          const s=getComputedStyle(a), r=a.getBoundingClientRect();
          return {display:s.display,width:r.width,height:r.height};
        });
        if(!sphereNav||sphereNav.display==='none'||sphereNav.width<=0||sphereNav.height<=0)
          failures.push(label+': header nav a[href="#sphere"] not visible '+JSON.stringify(sphereNav));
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
      if(file==='Ian-Wood/index.html'&&width===1440){
        const placeholderInfo=await page.evaluate(()=>{
          const getEffectiveBg=el=>{
            const layers=[];
            for(let cur=el;cur&&cur.nodeType===1;cur=cur.parentElement){
              const bg=getComputedStyle(cur).backgroundColor;
              if(bg&&bg!=='rgba(0, 0, 0, 0)'&&bg!=='transparent'){
                layers.push(bg);
                if(!bg.startsWith('rgba(')||/,\s*1\s*\)$/.test(bg))break;
              }
            }
            return layers.length?layers:['rgb(16, 14, 13)'];
          };
          const resolveTrackColor=(container,selectorNeedle)=>{
            let raw=null;
            for(const sheet of [...document.styleSheets]){
              let rules;
              try{rules=[...sheet.cssRules];}catch{continue;}
              for(const rule of rules){
                if(rule.type===CSSRule.STYLE_RULE&&rule.selectorText&&rule.selectorText.includes(selectorNeedle)){
                  const val=rule.style.backgroundColor||rule.style.background;
                  if(val)raw=val;
                }
              }
            }
            if(!raw)return null;
            const probe=document.createElement('span');
            probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none';
            probe.style.backgroundColor=raw;
            container.appendChild(probe);
            const resolved=getComputedStyle(probe).backgroundColor;
            probe.remove();
            return resolved;
          };
          const readPlaceholder=sel=>{
            const el=document.querySelector(sel);
            if(!el)return null;
            const ps=getComputedStyle(el,'::placeholder');
            return {sel,color:ps.color,opacity:Number(ps.opacity),bgLayers:getEffectiveBg(el)};
          };
          const quick=readPlaceholder('#quick > input');
          const libBtn=document.querySelector('.library');
          if(libBtn)libBtn.click();
          const search=readPlaceholder('input#search');
          const dlg=document.getElementById('archive');
          if(dlg&&dlg.open)dlg.close();
          const dock=document.querySelector('.iw-audio-dock');
          let dockTrack=null;
          if(dock){
            const wasHidden=dock.hidden;
            dock.hidden=false;
            dockTrack={
              webkit:resolveTrackColor(dock,'.iw-audio-dock input[type="range"]::-webkit-slider-runnable-track'),
              dockBg:getComputedStyle(dock).backgroundColor
            };
            dock.hidden=wasHidden;
          }
          return {quick,search,dockTrack};
        });
        for(const item of [placeholderInfo.quick,placeholderInfo.search]){
          if(!item){failures.push(label+': missing expected placeholder input');continue;}
          let bg=[16,14,13,1];
          for(let i=item.bgLayers.length-1;i>=0;i--){
            const parsed=parseRgba(item.bgLayers[i]);
            if(parsed)bg=compositeOver(parsed,bg);
          }
          const fg=parseRgba(item.color);
          if(!fg){failures.push(label+': could not parse placeholder color for '+item.sel);continue;}
          const effFg=compositeOver([fg[0],fg[1],fg[2],fg[3]*item.opacity],bg);
          const ratio=contrastRatio(effFg,bg);
          if(ratio<4.5)failures.push(label+': placeholder contrast on '+item.sel+' is '+ratio.toFixed(2)+':1 (< 4.5:1)');
        }
        if(placeholderInfo.dockTrack){
          const dockBg=compositeOver(parseRgba(placeholderInfo.dockTrack.dockBg)||[23,20,18,1],[16,14,13,1]);
          const track=parseRgba(placeholderInfo.dockTrack.webkit);
          if(!track||contrastRatio(compositeOver(track,dockBg),dockBg)<3.0)
            failures.push(label+': .iw-audio-dock slider track contrast below 3.0:1 ('+placeholderInfo.dockTrack.webkit+')');
        }
        const originalLabelText=await page.evaluate(()=>{
          const a=document.getElementById('original');
          const ids=(a?.getAttribute('aria-labelledby')||'').trim().split(/\s+/).filter(Boolean);
          return ids.map(id=>document.getElementById(id)?.textContent||'').join(' ').trim();
        });
        if(originalLabelText.toLowerCase()!=='in my own voice')
          failures.push(label+': #original audio aria-labelledby text is '+JSON.stringify(originalLabelText)+' (expected "In my own voice")');
        const bioPlayName=await getAccessibleName(cdp,'#meet .iw-bio-player .iw-bio-play');
        if((bioPlayName||'').trim().toLowerCase()!=='play in my own voice')
          failures.push(label+': #meet .iw-bio-play accessible name is '+JSON.stringify(bioPlayName)+' (expected "Play In my own voice")');
        const bioRangeName=await getAccessibleName(cdp,'#meet .iw-bio-player .iw-bio-range');
        if((bioRangeName||'').trim().toLowerCase()!=='seek within in my own voice')
          failures.push(label+': #meet .iw-bio-range accessible name is '+JSON.stringify(bioRangeName)+' (expected "Seek within In my own voice")');
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
        try{
          await page.evaluate(()=>{const b=document.querySelector('.library');if(b)b.click();});
          await page.waitForSelector('#archive[open] #filters button[aria-pressed="true"]',{timeout:5000});
          const fc=await page.evaluate(()=>{
            const snap=el=>{
              if(!el)return null;
              const s=getComputedStyle(el);
              return {backgroundColor:s.backgroundColor,color:s.color,borderTopColor:s.borderTopColor,
                borderTopWidth:s.borderTopWidth,borderTopStyle:s.borderTopStyle,borderBottomColor:s.borderBottomColor,
                borderBottomWidth:s.borderBottomWidth,outlineStyle:s.outlineStyle,
                outlineColor:s.outlineColor,textDecorationLine:s.textDecorationLine};
            };
            const choicesActive=snap(document.querySelector('#choices button[aria-pressed="true"]'));
            const choicesInactive=snap(document.querySelector('#choices button[aria-pressed="false"]'));
            const nodeActive=snap(document.querySelector('#constellation .node[aria-pressed="true"]'));
            const nodeInactive=snap(document.querySelector('#constellation .node[aria-pressed="false"]'));
            const nodeDotActive=snap(document.querySelector('#constellation .node[aria-pressed="true"] i'));
            const nodeDotInactive=snap(document.querySelector('#constellation .node[aria-pressed="false"] i'));
            const filtersActive=snap(document.querySelector('#filters button[aria-pressed="true"]'));
            const filtersInactive=snap(document.querySelector('#filters button[aria-pressed="false"]'));
            const dlg=document.getElementById('archive');
            if(dlg&&dlg.open)dlg.close();
            const freeze=document.getElementById('freeze');
            const motion=document.getElementById('motion');
            const wasStill=document.documentElement.classList.contains('still');
            let freezePressed=null,freezeUnpressed=null;
            if(freeze){
              const initialPressed=freeze.getAttribute('aria-pressed')==='true';
              const firstSnap=snap(freeze);
              freeze.click();
              const secondSnap=snap(freeze);
              if(initialPressed){
                freezePressed=firstSnap;
                freezeUnpressed=secondSnap;
                if(wasStill&&motion)motion.click();
                else freeze.click();
              } else {
                freezeUnpressed=firstSnap;
                freezePressed=secondSnap;
                freeze.click();
              }
            }
            return {choicesActive,choicesInactive,nodeActive,nodeInactive,nodeDotActive,nodeDotInactive,filtersActive,filtersInactive,freezePressed,freezeUnpressed};
          });
          if(!stylesDiffer(fc.choicesActive,fc.choicesInactive))
            failures.push(label+': forced-colors active #choices button matches inactive sibling');
          if(!stylesDiffer(fc.nodeActive,fc.nodeInactive)&&!stylesDiffer(fc.nodeDotActive,fc.nodeDotInactive))
            failures.push(label+': forced-colors active #constellation .node matches inactive sibling');
          if(!stylesDiffer(fc.filtersActive,fc.filtersInactive))
            failures.push(label+': forced-colors active #filters button matches inactive sibling');
          if(!fc.freezeUnpressed||!(parseFloat(fc.freezeUnpressed.borderTopWidth)>0)||fc.freezeUnpressed.borderTopStyle==='none')
            failures.push(label+': forced-colors unpressed #freeze missing visible border '+JSON.stringify(fc.freezeUnpressed));
          if(!fc.freezePressed||!(parseFloat(fc.freezePressed.borderTopWidth)>0)||fc.freezePressed.borderTopStyle==='none')
            failures.push(label+': forced-colors pressed #freeze missing visible border '+JSON.stringify(fc.freezePressed));
          if(!stylesDiffer(fc.freezePressed,fc.freezeUnpressed))
            failures.push(label+': forced-colors pressed #freeze matches unpressed state');
        } finally {
          await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        }
      }
      if(file==='Ian-Wood/constellation.html'){
        const ph=await page.evaluate(()=>{
          const el=document.querySelector('input#query');
          if(!el)return null;
          const ps=getComputedStyle(el,'::placeholder');
          return {color:ps.color,opacity:Number(ps.opacity),bg:getComputedStyle(el).backgroundColor};
        });
        if(!ph){failures.push(label+': missing input#query');}
        else{
          const bg=compositeOver(parseRgba(ph.bg)||[32,25,18,1],[16,14,11,1]);
          const fg=parseRgba(ph.color);
          const ratio=fg?contrastRatio(compositeOver([fg[0],fg[1],fg[2],fg[3]*ph.opacity],bg),bg):0;
          if(ratio<4.5)failures.push(label+': input#query placeholder contrast '+ratio.toFixed(2)+':1 (< 4.5:1)');
        }
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
        try{
          await page.click('.nodes button:first-child');
          const fc=await page.evaluate(()=>{
            const snap=el=>{
              if(!el)return null;
              const s=getComputedStyle(el);
              return {backgroundColor:s.backgroundColor,color:s.color,borderTopColor:s.borderTopColor,
                borderTopWidth:s.borderTopWidth,borderBottomColor:s.borderBottomColor,
                borderBottomWidth:s.borderBottomWidth,outlineStyle:s.outlineStyle,
                outlineColor:s.outlineColor,textDecorationLine:s.textDecorationLine};
            };
            return {
              active:snap(document.querySelector('.nodes button[aria-pressed="true"]')),
              inactive:snap(document.querySelector('.nodes button[aria-pressed="false"]'))
            };
          });
          if(!stylesDiffer(fc.active,fc.inactive))
            failures.push(label+': forced-colors active .nodes button matches inactive sibling');
        } finally {
          await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        }
        if(width<=390){
          const tb=await page.evaluate(()=>{
            const lbl=document.querySelector('.toolbar label');
            const inp=document.querySelector('.toolbar input#query');
            const clr=document.querySelector('.toolbar button#clear');
            if(!lbl||!inp||!clr)return {missing:true};
            const lr=lbl.getBoundingClientRect(), ir=inp.getBoundingClientRect(), cr=clr.getBoundingClientRect();
            return {
              labelBottom:lr.bottom, inputTop:ir.top, inputWidth:ir.width,
              clearTop:cr.top, clearHeight:cr.height,
              scrollWidth:document.documentElement.scrollWidth, viewport:window.innerWidth
            };
          });
          if(tb.missing){failures.push(label+': missing .toolbar controls');}
          else{
            if(tb.labelBottom>tb.inputTop+1)
              failures.push(label+': .toolbar label not stacked above input#query (labelBottom='+Math.round(tb.labelBottom)+' > inputTop='+Math.round(tb.inputTop)+')');
            if(tb.clearHeight<44)
              failures.push(label+': button#clear height '+Math.round(tb.clearHeight)+'px < 44px');
            if(width===390&&Math.abs(tb.clearTop-tb.inputTop)>10)
              failures.push(label+': button#clear wrapped below input#query at 390px ('+Math.round(tb.clearTop)+' vs '+Math.round(tb.inputTop)+')');
            if(tb.scrollWidth>tb.viewport+1)
              failures.push(label+': toolbar horizontal overflow '+tb.scrollWidth+' > '+tb.viewport);
          }
        }
      }
      if(file==='Ian-Wood/editorial.html'||file==='Ian-Wood/experience.html'){
        const ctaCheck=await page.evaluate(pageFile=>{
          const links=[...document.querySelectorAll('.cta-links a')];
          const minCount=pageFile==='Ian-Wood/editorial.html'?2:3;
          const issues=[];
          if(links.length<minCount)issues.push('expected at least '+minCount+' .cta-links a elements, found '+links.length);
          for(const a of links){
            const s=getComputedStyle(a);
            const hasTextUnderline=s.textDecorationLine.includes('underline');
            const borderBottom=parseFloat(s.borderBottomWidth)||0;
            if(hasTextUnderline&&borderBottom>0)
              issues.push('double underline on CTA "'+(a.textContent||'').trim()+'"');
            if(borderBottom<1)
              issues.push('missing border-bottom underline on CTA "'+(a.textContent||'').trim()+'"');
          }
          return issues;
        },file);
        for(const issue of ctaCheck)failures.push(label+': '+issue);
      }
      if(file==='Ian-Wood/collection.html#dei'){
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
        try{
          const fc=await page.evaluate(()=>{
            const snap=el=>{
              if(!el)return null;
              const s=getComputedStyle(el);
              return {backgroundColor:s.backgroundColor,color:s.color,borderTopColor:s.borderTopColor,
                borderTopWidth:s.borderTopWidth,borderBottomColor:s.borderBottomColor,
                borderBottomWidth:s.borderBottomWidth,outlineStyle:s.outlineStyle,
                outlineColor:s.outlineColor,textDecorationLine:s.textDecorationLine};
            };
            return {
              active:snap(document.querySelector('nav a[aria-current]')),
              inactive:snap(document.querySelector('nav a:not([aria-current])'))
            };
          });
          if(!stylesDiffer(fc.active,fc.inactive))
            failures.push(label+': forced-colors active nav a[aria-current] matches inactive sibling');
        } finally {
          await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        }
      }
      if(file==='Ian-Wood/classic.html'||file==='Ian-Wood/community.html'||file==='Ian-Wood/design.html'){
        const incompleteLink=audit.incomplete.filter(i=>i.id==='link-in-text-block');
        if(incompleteLink.length)failures.push(label+': axe incomplete link-in-text-block');
        const linkCheck=await page.evaluate(pageFile=>{
          const hasUnderline=el=>getComputedStyle(el).textDecorationLine.includes('underline');
          if(pageFile==='Ian-Wood/classic.html'){
            const links=[...document.querySelectorAll('p.voice-note a')];
            return {ok:links.length>=2&&links.every(hasUnderline),utilityBad:false};
          }
          if(pageFile==='Ian-Wood/community.html'){
            const prose=document.querySelector('section.research-paper p a[href="design.html"]');
            const util=[...document.querySelectorAll('.casehero p[style*="display:flex"] a')];
            return {ok:Boolean(prose&&hasUnderline(prose)),utilityBad:util.some(hasUnderline)};
          }
          const prose=document.querySelector('#credited-design p a[href="editorial.html#cookbook"]');
          const util=[...document.querySelectorAll('.casehero p[style*="display:flex"] a')];
          return {ok:Boolean(prose&&hasUnderline(prose)),utilityBad:util.some(hasUnderline)};
        },file);
        if(!linkCheck.ok)failures.push(label+': inline prose link missing visible underline');
        if(linkCheck.utilityBad)failures.push(label+': standalone flex utility link row gained unintended underline');
      }
      if(file==='Ian-Wood/design.html'){
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
        try{
          await page.click('.showcase-open');
          await page.waitForSelector('#design-reader[open] #reader-rail button[aria-current="true"]',{timeout:5000});
          await page.click('#reader-zoom');
          const fc=await page.evaluate(()=>{
            const snap=el=>{
              if(!el)return null;
              const s=getComputedStyle(el);
              return {backgroundColor:s.backgroundColor,color:s.color,borderTopColor:s.borderTopColor,
                borderTopWidth:s.borderTopWidth,borderBottomColor:s.borderBottomColor,
                borderBottomWidth:s.borderBottomWidth,outlineStyle:s.outlineStyle,
                outlineColor:s.outlineColor,textDecorationLine:s.textDecorationLine};
            };
            const res={
              railActive:snap(document.querySelector('#reader-rail button[aria-current="true"]')),
              railInactive:snap(document.querySelector('#reader-rail button:not([aria-current="true"])')),
              zoomActive:snap(document.querySelector('#reader-zoom[aria-pressed="true"]')),
              prevInactive:snap(document.querySelector('#reader-prev'))
            };
            const dlg=document.getElementById('design-reader');
            if(dlg&&dlg.open)dlg.close();
            return res;
          });
          if(!stylesDiffer(fc.railActive,fc.railInactive))
            failures.push(label+': forced-colors active #reader-rail button matches inactive sibling');
          if(!stylesDiffer(fc.zoomActive,fc.prevInactive))
            failures.push(label+': forced-colors active #reader-zoom matches inactive control');
        } finally {
          await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        }
      }
      if(file==='Ian-Wood/discourse.html'&&width===1440){
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
        try{
          await page.click('.cover[data-issue="apr18"]');
          await page.waitForSelector('#reader[open] #text-view',{timeout:5000});
          await page.click('#text-view');
          const fc=await page.evaluate(()=>{
            const snap=el=>{
              if(!el)return null;
              const s=getComputedStyle(el);
              return {backgroundColor:s.backgroundColor,color:s.color,borderTopColor:s.borderTopColor,
                borderTopWidth:s.borderTopWidth,borderBottomColor:s.borderBottomColor,
                borderBottomWidth:s.borderBottomWidth,outlineStyle:s.outlineStyle,
                outlineColor:s.outlineColor,textDecorationLine:s.textDecorationLine};
            };
            const res={
              textActive:snap(document.querySelector('#text-view[aria-pressed="true"]')),
              zoomInactive:snap(document.querySelector('#zoom-page[aria-pressed="false"]'))
            };
            const dlg=document.getElementById('reader');
            if(dlg&&dlg.open)dlg.close();
            return res;
          });
          if(!stylesDiffer(fc.textActive,fc.zoomInactive))
            failures.push(label+': forced-colors active #text-view matches inactive sibling');
        } finally {
          await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        }
      }
      if(file==='Ian-Wood/cookies.html'){
        const snapPrefs=()=>page.evaluate(()=>{
          const snap=el=>{
            if(!el)return null;
            const s=getComputedStyle(el);
            const r=el.getBoundingClientRect();
            return {
              choice:el.dataset.choice||'',
              pressed:el.getAttribute('aria-pressed'),
              backgroundColor:s.backgroundColor,color:s.color,
              borderTopColor:s.borderTopColor,borderTopWidth:s.borderTopWidth,
              borderBottomColor:s.borderBottomColor,borderBottomWidth:s.borderBottomWidth,
              outlineStyle:s.outlineStyle,outlineColor:s.outlineColor,
              textDecorationLine:s.textDecorationLine,
              height:r.height
            };
          };
          const btns=[...document.querySelectorAll('#iw-preferences button[data-choice]')].map(snap);
          const status=(document.querySelector('#iw-preferences [role="status"]')?.textContent||'').trim();
          return {btns,status};
        });
        const initPrefs=await snapPrefs();
        const activeInit=initPrefs.btns.find(b=>b.pressed==='true');
        const inactiveInit=initPrefs.btns.find(b=>b.pressed==='false');
        if(initPrefs.btns.length!==4||!activeInit||!inactiveInit){
          failures.push(label+': expected 4 #iw-preferences buttons with 1 active and 3 inactive');
        } else {
          if(!stylesDiffer(activeInit,inactiveInit))
            failures.push(label+': active #iw-preferences button matches inactive sibling');
          for(const b of initPrefs.btns){
            if(b.height<44)
              failures.push(label+': #iw-preferences button[data-choice="'+b.choice+'"] height '+Math.round(b.height)+'px < 44px');
            const bg=parseRgba(b.backgroundColor),fg=parseRgba(b.color);
            if(!bg||!fg){
              failures.push(label+': unparseable color on #iw-preferences button '+b.choice);
            } else {
              const effBg=compositeOver(bg,[36,30,24,1]);
              const ratio=contrastRatio(compositeOver(fg,effBg),effBg);
              if(ratio<4.5)
                failures.push(label+': #iw-preferences button '+b.choice+' contrast '+ratio.toFixed(2)+':1 (< 4.5:1)');
            }
          }
          await page.click('#iw-preferences button[data-choice="on"]');
          const afterClick=await snapPrefs();
          const activeAfter=afterClick.btns.find(b=>b.choice==='on'&&b.pressed==='true');
          const inactiveAfter=afterClick.btns.find(b=>b.choice==='default'&&b.pressed==='false');
          if(!activeAfter||!inactiveAfter||!stylesDiffer(activeAfter,inactiveAfter))
            failures.push(label+': clicking #iw-preferences[data-choice="on"] did not transfer active styles');
          if(!afterClick.status||afterClick.status===initPrefs.status)
            failures.push(label+': clicking #iw-preferences[data-choice="on"] did not update status text');
          await page.click('#iw-preferences button[data-choice="default"]');
          await page.evaluate(()=>{try{localStorage.removeItem('iw-analytics-choice');}catch{}});
        }
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
        try{
          const fcPrefs=await snapPrefs();
          const fcActive=fcPrefs.btns.find(b=>b.pressed==='true');
          const fcInactive=fcPrefs.btns.find(b=>b.pressed==='false');
          if(!stylesDiffer(fcActive,fcInactive))
            failures.push(label+': forced-colors active #iw-preferences button matches inactive sibling');
        } finally {
          await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        }
      }
      if(file==='Ian-Wood/contact.html'){
        const controls=await page.evaluate(()=>{
          return ['#sender-name','#sender-email','#sender-org','#sender-purpose','#sender-message'].map(sel=>{
            const el=document.querySelector(sel);
            const panel=el?.closest('.panel');
            if(!el||!panel)return {sel,missing:true};
            const s=getComputedStyle(el);
            return {sel,border:s.borderTopColor,fill:s.backgroundColor,panel:getComputedStyle(panel).backgroundColor};
          });
        });
        for(const c of controls){
          if(c.missing){failures.push(label+': missing contact control '+c.sel);continue;}
          const border=parseRgba(c.border),fill=parseRgba(c.fill),panel=parseRgba(c.panel);
          if(!border||!fill||!panel){failures.push(label+': unparseable color on '+c.sel);continue;}
          const rPanel=contrastRatio(compositeOver(border,panel),panel);
          const rFill=contrastRatio(compositeOver(border,fill),fill);
          if(rPanel<3.0||rFill<3.0)
            failures.push(label+': '+c.sel+' border contrast '+rPanel.toFixed(2)+':1 (panel) / '+rFill.toFixed(2)+':1 (fill) < 3.0:1');
        }
        // Wave 5: Inline copy-email feedback and compact top-aligned "Get in touch" panel
        const panelGap=await page.evaluate(()=>{
          const panel=document.querySelector('.launch-grid .panel');
          if(!panel)return null;
          const pr=panel.getBoundingClientRect();
          const padBottom=parseFloat(getComputedStyle(panel).paddingBottom)||0;
          const visibleChildren=[...panel.children].filter(el=>el.getBoundingClientRect().height>0);
          const lastBottom=visibleChildren.length?visibleChildren[visibleChildren.length-1].getBoundingClientRect().bottom:pr.top;
          return Math.max(0,(pr.bottom-padBottom)-lastBottom);
        });
        if(width===1440&&(panelGap===null||panelGap>=60))
          failures.push(label+': "Get in touch" panel trailing blank space '+Math.round(panelGap??-1)+'px (>= 60px)');
        await page.evaluate(()=>{
          window.__iwOrigClipboard=navigator.clipboard;
          Object.defineProperty(navigator,'clipboard',{
            configurable:true,
            value:{writeText:async()=>{}}
          });
        });
        try{
          await page.evaluate(()=>document.getElementById('copy-email')?.scrollIntoView({block:'center'}));
          await settleFrames(page);
          await page.click('#copy-email');
          await settleFrames(page);
          const copyOk=await page.evaluate(()=>{
            const btn=document.getElementById('copy-email');
            const st=document.getElementById('copy-email-status');
            const res=document.getElementById('contact-result');
            const sr=st?.getBoundingClientRect();
            return {
              btnText:(btn?.textContent||'').trim(),
              hasClass:Boolean(btn?.classList.contains('is-copied')),
              statusText:(st?.textContent||'').trim(),
              inViewport:Boolean(sr&&sr.height>0&&sr.top>=0&&sr.bottom<=window.innerHeight&&sr.left>=0&&sr.right<=window.innerWidth),
              contactResult:(res?.textContent||'').trim(),
            };
          });
          if(copyOk.btnText!=='Copied'||!copyOk.hasClass)
            failures.push(label+': #copy-email did not update to Copied state '+JSON.stringify(copyOk));
          if(!copyOk.statusText||!copyOk.inViewport)
            failures.push(label+': #copy-email-status not visible in viewport '+JSON.stringify(copyOk));
          if(copyOk.contactResult!=='')
            failures.push(label+': #contact-result was unexpectedly populated on #copy-email click');
          await page.evaluate(()=>{
            Object.defineProperty(navigator,'clipboard',{
              configurable:true,
              value:{writeText:async()=>{throw new Error('denied');}}
            });
          });
          await page.click('#copy-email');
          await settleFrames(page);
          const copyFallback=await page.evaluate(()=>{
            const st=document.getElementById('copy-email-status');
            const res=document.getElementById('contact-result');
            const sr=st?.getBoundingClientRect();
            return {
              statusText:(st?.textContent||'').trim(),
              inViewport:Boolean(sr&&sr.height>0&&sr.top>=0&&sr.bottom<=window.innerHeight),
              contactResult:(res?.textContent||'').trim(),
            };
          });
          if(!copyFallback.statusText.includes('manually')||!copyFallback.inViewport)
            failures.push(label+': #copy-email fallback not visible in viewport '+JSON.stringify(copyFallback));
          if(copyFallback.contactResult!=='')
            failures.push(label+': #contact-result was unexpectedly populated on #copy-email fallback');
        } finally {
          await page.evaluate(()=>{
            if('__iwOrigClipboard' in window){
              Object.defineProperty(navigator,'clipboard',{configurable:true,value:window.__iwOrigClipboard});
              delete window.__iwOrigClipboard;
            }
          });
        }
      }
      if(file==='Ian-Wood/broadcast.html'){
        const sliders=await page.evaluate(()=>{
          const resolveTrackColor=(container,selectorNeedle)=>{
            let raw=null;
            for(const sheet of [...document.styleSheets]){
              let rules;
              try{rules=[...sheet.cssRules];}catch{continue;}
              for(const rule of rules){
                if(rule.type===CSSRule.STYLE_RULE&&rule.selectorText&&rule.selectorText.includes(selectorNeedle)){
                  const val=rule.style.backgroundColor||rule.style.background;
                  if(val)raw=val;
                }
              }
            }
            if(!raw)return null;
            const probe=document.createElement('span');
            probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none';
            probe.style.backgroundColor=raw;
            container.appendChild(probe);
            const resolved=getComputedStyle(probe).backgroundColor;
            probe.remove();
            return resolved;
          };
          const list=[...document.querySelectorAll('.player .seek')];
          const firstPlayer=list[0]?.closest('.player');
          return {
            count:list.length,
            webkit:firstPlayer?resolveTrackColor(firstPlayer,'.seek::-webkit-slider-runnable-track'):null,
            playerBg:firstPlayer?getComputedStyle(firstPlayer).backgroundColor:null
          };
        });
        if(sliders.count!==12)failures.push(label+': expected 12 .seek sliders, found '+sliders.count);
        const bg=parseRgba(sliders.playerBg);
        const track=parseRgba(sliders.webkit);
        if(!track||!bg||contrastRatio(compositeOver(track,bg),bg)<3.0)
          failures.push(label+': .seek track contrast below 3.0:1 ('+sliders.webkit+' on '+sliders.playerBg+')');
        const broadcastEntries=await page.evaluate(()=>[...document.querySelectorAll('.broadcast-entry')].map(entry=>({
          key:entry.dataset.key||'',
          title:(entry.querySelector('h2')?.textContent||'').trim(),
          audioLabel:(entry.querySelector('audio')?.getAttribute('aria-label')||'').trim(),
          seekSr:(entry.querySelector('.seek-label .sr-only')?.textContent||'').trim(),
          seekLabel:(entry.querySelector('.seek')?.getAttribute('aria-label')||'').trim(),
          playLabel:(entry.querySelector('.play')?.getAttribute('aria-label')||'').trim(),
        })));
        if(broadcastEntries.length!==12){
          failures.push(label+': expected 12 .broadcast-entry items, found '+broadcastEntries.length);
        } else {
          const audioNames=new Set(), seekNames=new Set(), playNames=new Set();
          for(const entry of broadcastEntries){
            const expectedSeek='Seek within '+entry.title;
            const expectedPlay='Play '+entry.title;
            if(!entry.title)failures.push(label+': broadcast entry '+entry.key+' missing <h2> title');
            if(entry.audioLabel!==entry.title)failures.push(label+': broadcast '+entry.key+' <audio> aria-label mismatch: '+JSON.stringify(entry.audioLabel));
            if(entry.seekSr!==expectedSeek)failures.push(label+': broadcast '+entry.key+' .seek-label .sr-only mismatch: '+JSON.stringify(entry.seekSr));
            if(entry.seekLabel!==expectedSeek)failures.push(label+': broadcast '+entry.key+' .seek aria-label mismatch: '+JSON.stringify(entry.seekLabel));
            if(entry.playLabel!==expectedPlay)failures.push(label+': broadcast '+entry.key+' .play aria-label mismatch: '+JSON.stringify(entry.playLabel));
            const seekAx=await getAccessibleName(cdp,'.broadcast-entry[data-key="'+entry.key+'"] .seek');
            const playAx=await getAccessibleName(cdp,'.broadcast-entry[data-key="'+entry.key+'"] .play');
            if(seekAx!==expectedSeek)failures.push(label+': broadcast '+entry.key+' .seek AX name mismatch: '+JSON.stringify(seekAx));
            if(playAx!==expectedPlay)failures.push(label+': broadcast '+entry.key+' .play AX name mismatch: '+JSON.stringify(playAx));
            audioNames.add(entry.audioLabel);
            seekNames.add(seekAx);
            playNames.add(playAx);
          }
          if(audioNames.size!==12||seekNames.size!==12||playNames.size!==12)
            failures.push(label+': broadcast accessible names are not unique (audio='+audioNames.size+', seek='+seekNames.size+', play='+playNames.size+')');
        }
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
        try{
          const playBorders=await page.evaluate(()=>[...document.querySelectorAll('.transport .play')].map(btn=>{
            const s=getComputedStyle(btn);
            return {
              key:btn.closest('.broadcast-entry')?.dataset.key||'',
              borderTopWidth:s.borderTopWidth,
              borderTopStyle:s.borderTopStyle,
            };
          }));
          if(playBorders.length!==12){
            failures.push(label+': forced-colors expected 12 .transport .play buttons, found '+playBorders.length);
          } else {
            const badPlay=playBorders.filter(b=>!(parseFloat(b.borderTopWidth)>0)||b.borderTopStyle==='none');
            if(badPlay.length)
              failures.push(label+': forced-colors .transport .play missing visible border: '+JSON.stringify(badPlay[0]));
          }
        } finally {
          await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        }
      }
      // Wave 4 (SC 2.4.7): Focus ring clipping check on transcripts and cards
      const focusClipTargets={
        'Ian-Wood/broadcast.html':'details.iw-transcript > summary',
        'galleries/dei-ecosystem/index.html':'details.iw-transcript > summary',
        'Ian-Wood/index.html':'details.iw-transcript > summary',
        'Ian-Wood/conversation.html':'details.iw-transcript > summary',
        'Ian-Wood/constellation.html':'.projects article > a',
        'Ian-Wood/confirmed-evidence.html':'.edition > a, .edition figure a',
      };
      if(focusClipTargets[file]){
        const clipped=await page.evaluate(sel=>{
          const nodes=[...document.querySelectorAll(sel)].slice(0,20);
          const bad=[];
          for(const el of nodes){
            const r=el.getBoundingClientRect();
            if(!r.width||!r.height)continue;
            for(let anc=el.parentElement;anc&&anc!==document.body&&anc!==document.documentElement;anc=anc.parentElement){
              const s=getComputedStyle(anc);
              const clipX=s.overflowX==='hidden'||s.overflowX==='clip';
              const clipY=s.overflowY==='hidden'||s.overflowY==='clip';
              if(!clipX&&!clipY)continue;
              const ar=anc.getBoundingClientRect();
              if((clipX&&(r.left-ar.left<6||ar.right-r.right<6))||(clipY&&(r.top-ar.top<6||ar.bottom-r.bottom<6))){
                bad.push({tag:anc.tagName,cls:anc.className,text:(el.textContent||'').trim().slice(0,40)});
                break;
              }
            }
          }
          return {checked:nodes.length,bad};
        },focusClipTargets[file]);
        if(clipped.checked===0)failures.push(label+': no focus targets matched '+focusClipTargets[file]);
        if(clipped.bad.length)failures.push(label+': focus ring clipped by ancestor on '+JSON.stringify(clipped.bad[0]));
      }
      // Wave 4 (SC 2.4.11): Fixed header and audio dock focus obscuration check
      if(file==='Ian-Wood/classic.html'||file==='Ian-Wood/index.html'){
        const chromeCheck=await page.evaluate(async isClassic=>{
          const issues=[];
          const htmlStyle=getComputedStyle(document.documentElement);
          if(isClassic){
            const header=document.querySelector('header.header');
            const hRect=header?.getBoundingClientRect();
            const padTop=parseFloat(htmlStyle.scrollPaddingTop)||0;
            if(!hRect||padTop<hRect.height)issues.push('scroll-padding-top '+padTop+' < header height '+(hRect?.height||0));
          }
          const dock=document.querySelector('.iw-audio-dock');
          if(!dock){issues.push('missing .iw-audio-dock');return issues;}
          const wasHidden=dock.hidden;
          const waitFrames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          dock.hidden=false;
          if(window.iwA11y?.syncChromeClearance)window.iwA11y.syncChromeClearance();
          await waitFrames();
          const dRect=dock.getBoundingClientRect();
          const minClear=dRect.height+Math.max(0,window.innerHeight-dRect.bottom);
          const padBottom=parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom)||0;
          if(!document.body.classList.contains('iw-audio-dock-active'))issues.push('body missing iw-audio-dock-active');
          if(padBottom<minClear)issues.push('scroll-padding-bottom '+padBottom+' < dock clearance '+minClear);
          const footerLinks=[...document.querySelectorAll('footer a')];
          for(const link of footerLinks){
            link.focus();
            link.scrollIntoView({block:'nearest'});
            const lr=link.getBoundingClientRect();
            const dr=dock.getBoundingClientRect();
            const ox=Math.max(0,Math.min(lr.right,dr.right)-Math.max(lr.left,dr.left));
            const oy=Math.max(0,Math.min(lr.bottom,dr.bottom)-Math.max(lr.top,dr.top));
            const area=lr.width*lr.height;
            if(area>0&&(ox*oy)>=area*0.99){
              issues.push('footer link completely obscured by audio dock: '+(link.textContent||'').trim());
              break;
            }
          }
          dock.hidden=wasHidden;
          if(window.iwA11y?.syncChromeClearance)window.iwA11y.syncChromeClearance();
          await waitFrames();
          return issues;
        },file==='Ian-Wood/classic.html');
        for(const issue of chromeCheck)failures.push(label+': '+issue);
        if(file==='Ian-Wood/classic.html'&&width<=390){
          const pillCheck=await page.evaluate(()=>{
            const btn=document.querySelector('#welcome-sound-toggle');
            const header=document.querySelector('header.header');
            if(!btn||!header)return {missing:true};
            const hadClass=btn.classList.contains('needs-play');
            btn.classList.add('needs-play');
            const bs=getComputedStyle(btn);
            const padL=parseFloat(bs.paddingLeft)||0;
            const padR=parseFloat(bs.paddingRight)||0;
            const hHeight=header.getBoundingClientRect().height;
            const padTop=parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||0;
            const overflow=document.documentElement.scrollWidth>window.innerWidth+1;
            if(!hadClass)btn.classList.remove('needs-play');
            return {padL,padR,hHeight,padTop,overflow};
          });
          if(pillCheck.missing)failures.push(label+': missing #welcome-sound-toggle or header.header');
          else{
            if(pillCheck.padL<10||pillCheck.padR<10)
              failures.push(label+': .welcome-sound-toggle.needs-play horizontal padding too small ('+pillCheck.padL+'px / '+pillCheck.padR+'px < 10px)');
            if(pillCheck.hHeight>pillCheck.padTop)
              failures.push(label+': header height '+Math.round(pillCheck.hHeight)+'px exceeds scroll-padding-top '+Math.round(pillCheck.padTop)+'px with .needs-play');
            if(pillCheck.overflow)
              failures.push(label+': horizontal overflow with .welcome-sound-toggle.needs-play');
          }
        }
        if(file==='Ian-Wood/classic.html'){
          // Wave 5: Classic hero opt-in welcome audio and unified header pill controls
          const classicHeader=await page.evaluate(()=>{
            const status=document.getElementById('welcome-sound-status');
            const toggle=document.getElementById('welcome-sound-toggle');
            const labelEl=document.getElementById('welcome-sound-label');
            const motion=document.querySelector('header.header .iw-motion-control');
            if(!status||!toggle||!labelEl||!motion)return {missing:true};
            const sr=status.getBoundingClientRect();
            const ts=getComputedStyle(toggle);
            const ms=getComputedStyle(motion);
            const tr=toggle.getBoundingClientRect();
            const mr=motion.getBoundingClientRect();
            return {
              statusText:(status.textContent||'').trim(),
              statusShowPrompt:status.classList.contains('show-prompt'),
              statusWidth:sr.width,
              statusHeight:sr.height,
              togglePressed:toggle.getAttribute('aria-pressed'),
              toggleLabel:(labelEl.textContent||'').trim(),
              toggleNeedsPlay:toggle.classList.contains('needs-play'),
              toggleStyle:{radius:ts.borderRadius,fontSize:ts.fontSize,fontWeight:ts.fontWeight,textTransform:ts.textTransform,color:ts.color,bg:ts.backgroundColor,padL:parseFloat(ts.paddingLeft)||0,padR:parseFloat(ts.paddingRight)||0,height:tr.height},
              motionStyle:{radius:ms.borderRadius,fontSize:ms.fontSize,fontWeight:ms.fontWeight,textTransform:ms.textTransform,color:ms.color,bg:ms.backgroundColor,padL:parseFloat(ms.paddingLeft)||0,padR:parseFloat(ms.paddingRight)||0,height:mr.height},
            };
          });
          if(classicHeader.missing){
            failures.push(label+': missing classic header audio/motion controls');
          } else {
            if(classicHeader.statusText!==''||classicHeader.statusShowPrompt||classicHeader.statusWidth>2||classicHeader.statusHeight>2)
              failures.push(label+': #welcome-sound-status must be hidden on load '+JSON.stringify(classicHeader));
            if(classicHeader.togglePressed!=='false'||classicHeader.toggleLabel!=='Play welcome'||classicHeader.toggleNeedsPlay)
              failures.push(label+': #welcome-sound-toggle not in ready opt-in state '+JSON.stringify(classicHeader));
            const ts=classicHeader.toggleStyle,ms=classicHeader.motionStyle;
            if(ts.radius!=='22px'||ms.radius!=='22px'||ts.fontSize!==ms.fontSize||ts.fontWeight!=='700'||ms.fontWeight!=='700'||ts.textTransform!=='uppercase'||ms.textTransform!=='uppercase')
              failures.push(label+': header pill style mismatch '+JSON.stringify({toggle:ts,motion:ms}));
            const minTarget=width>700?44:40;
            if(ts.height<minTarget||ms.height<minTarget)
              failures.push(label+': header pill height below '+minTarget+'px ('+Math.round(ts.height)+'px / '+Math.round(ms.height)+'px)');
            if(ts.padL<10||ts.padR<10||ms.padL<10||ms.padR<10)
              failures.push(label+': header pill horizontal padding below 10px '+JSON.stringify({toggle:[ts.padL,ts.padR],motion:[ms.padL,ms.padR]}));
            for(const [name,st] of [['#welcome-sound-toggle',ts],['.iw-motion-control',ms]]){
              const fg=parseRgba(st.color),bg=parseRgba(st.bg);
              if(!fg||!bg){failures.push(label+': unparseable color on '+name);}
              else{
                const effBg=compositeOver(bg,[16,14,12,1]);
                const ratio=contrastRatio(compositeOver(fg,effBg),effBg);
                if(ratio<4.5)failures.push(label+': '+name+' text contrast '+ratio.toFixed(2)+':1 < 4.5:1');
              }
            }
          }
          // Verify clicking #welcome-sound-toggle toggles state properly and cleans up
          await page.click('#welcome-sound-toggle');
          await new Promise(resolve=>setTimeout(resolve,150));
          const afterPlay=await page.evaluate(()=>{
            const btn=document.getElementById('welcome-sound-toggle');
            const labelEl=document.getElementById('welcome-sound-label');
            const audio=document.getElementById('landing-welcome');
            const dock=document.querySelector('.iw-audio-dock');
            return {
              pressed:btn?.getAttribute('aria-pressed'),
              label:(labelEl?.textContent||'').trim(),
              paused:Boolean(audio?.paused),
              dockHidden:Boolean(dock?.hidden),
            };
          });
          if(afterPlay.pressed!=='true'||afterPlay.label!=='Pause welcome'||afterPlay.paused||afterPlay.dockHidden)
            failures.push(label+': #welcome-sound-toggle did not start welcome audio on click '+JSON.stringify(afterPlay));
          await page.click('#welcome-sound-toggle');
          await settleFrames(page);
          const afterPause=await page.evaluate(()=>{
            const btn=document.getElementById('welcome-sound-toggle');
            const audio=document.getElementById('landing-welcome');
            return {pressed:btn?.getAttribute('aria-pressed'),paused:Boolean(audio?.paused)};
          });
          if(afterPause.pressed!=='false'||!afterPause.paused)
            failures.push(label+': #welcome-sound-toggle did not pause welcome audio on second click '+JSON.stringify(afterPause));
          await page.evaluate(()=>{
            if(typeof window.resetWelcome==='function')window.resetWelcome();
            const dock=document.querySelector('.iw-audio-dock');
            if(dock)dock.hidden=true;
            if(window.iwA11y?.syncChromeClearance)window.iwA11y.syncChromeClearance();
          });
          // Verify #world #switches relocation of .iw-motion-control
          await page.click('#explore');
          await settleFrames(page);
          const inWorld=await page.evaluate(()=>Boolean(document.querySelector('#world:not([hidden]) #switches .iw-motion-control')));
          if(!inWorld)failures.push(label+': .iw-motion-control did not relocate into #world #switches');
          await page.click('#world-close');
          await settleFrames(page);
          const backInHeader=await page.evaluate(()=>Boolean(document.querySelector('header.header .iw-motion-control')));
          if(!backInHeader)failures.push(label+': .iw-motion-control did not return to header.header after closing #world');

          await page.evaluate(()=>{
            const firstMeet=document.querySelector('#meet-ian a');
            if(firstMeet){firstMeet.scrollIntoView({block:'center'});firstMeet.focus();}
          });
          let obscuredByHeader=null;
          for(let step=0;step<12;step++){
            await page.keyboard.down('Shift');
            await page.keyboard.press('Tab');
            await page.keyboard.up('Shift');
            const hit=await page.evaluate(()=>{
              const el=document.activeElement;
              const h=document.querySelector('header.header');
              if(!el||!h||!el.closest('#selected-work'))return null;
              const er=el.getBoundingClientRect();
              const hr=h.getBoundingClientRect();
              const ox=Math.max(0,Math.min(er.right,hr.right)-Math.max(er.left,hr.left));
              const oy=Math.max(0,Math.min(er.bottom,hr.bottom)-Math.max(er.top,hr.top));
              const area=er.width*er.height;
              if(area>0&&(ox*oy)>=area*0.99)return (el.textContent||'').trim().slice(0,40);
              return null;
            });
            if(hit){obscuredByHeader=hit;break;}
          }
          if(obscuredByHeader)failures.push(label+': Shift+Tab control completely obscured by fixed header: '+obscuredByHeader);
        }
      }
      // Wave 5: Shared warm-gold Meet Ian biography audio player
      if(file==='Ian-Wood/index.html'||file==='Ian-Wood/conversation.html'){
        const expectedTitle=file==='Ian-Wood/index.html'?'In my own voice':'My original recording';
        const audioSel=file==='Ian-Wood/index.html'?'#original':'#ian-speech';
        const bioInfo=await page.evaluate(sel=>{
          const resolveTrackColor=(container,selectorNeedle)=>{
            let raw=null;
            for(const sheet of [...document.styleSheets]){
              let rules;
              try{rules=[...sheet.cssRules];}catch{continue;}
              for(const rule of rules){
                if(rule.type===CSSRule.STYLE_RULE&&rule.selectorText&&rule.selectorText.includes(selectorNeedle)){
                  const val=rule.style.backgroundColor||rule.style.background;
                  if(val)raw=val;
                }
              }
            }
            if(!raw)return null;
            const probe=document.createElement('span');
            probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none';
            probe.style.backgroundColor=raw;
            container.appendChild(probe);
            const resolved=getComputedStyle(probe).backgroundColor;
            probe.remove();
            return resolved;
          };
          const audio=document.querySelector(sel);
          const wrap=audio?.closest('.iw-bio-player');
          if(!audio||!wrap)return {missing:true};
          const play=wrap.querySelector('.iw-bio-play');
          const range=wrap.querySelector('.iw-bio-range');
          const time=wrap.querySelector('.iw-bio-time');
          const pr=play?.getBoundingClientRect();
          const tr=time?.getBoundingClientRect();
          return {
            audioHidden:Boolean(audio.hidden),
            preload:audio.getAttribute('preload'),
            readyState:audio.readyState,
            timeText:(time?.textContent||'').trim(),
            timeVisible:Boolean(tr&&tr.width>0&&tr.height>0),
            playW:pr?.width||0,
            playH:pr?.height||0,
            rangeValueText:range?.getAttribute('aria-valuetext')||'',
            playerBg:getComputedStyle(wrap).backgroundColor,
            trackColor:resolveTrackColor(wrap,'.iw-bio-range::-webkit-slider-runnable-track'),
          };
        },audioSel);
        if(bioInfo.missing){
          failures.push(label+': missing .iw-bio-player wrapper for '+audioSel);
        } else {
          if(!bioInfo.audioHidden)failures.push(label+': native '+audioSel+' not hidden by bio-audio.js');
          if(bioInfo.preload!=='none'||bioInfo.readyState!==0)
            failures.push(label+': '+audioSel+' preload/readyState violated '+JSON.stringify({preload:bioInfo.preload,readyState:bioInfo.readyState}));
          if(!bioInfo.timeVisible||!bioInfo.timeText.includes('3:04'))
            failures.push(label+': .iw-bio-time missing 3:04 duration '+JSON.stringify(bioInfo));
          if(!bioInfo.rangeValueText.includes('3:04'))
            failures.push(label+': .iw-bio-range aria-valuetext missing 3:04 '+JSON.stringify(bioInfo.rangeValueText));
          if(bioInfo.playW<44||bioInfo.playH<44)
            failures.push(label+': .iw-bio-play below 44x44px ('+Math.round(bioInfo.playW)+'x'+Math.round(bioInfo.playH)+')');
          const bg=parseRgba(bioInfo.playerBg),track=parseRgba(bioInfo.trackColor);
          if(!bg||!track||contrastRatio(compositeOver(track,bg),bg)<3.0)
            failures.push(label+': .iw-bio-range track contrast below 3.0:1 ('+bioInfo.trackColor+' on '+bioInfo.playerBg+')');
          const playAx=await getAccessibleName(cdp,'.iw-bio-player .iw-bio-play');
          const rangeAx=await getAccessibleName(cdp,'.iw-bio-player .iw-bio-range');
          if((playAx||'').trim()!=='Play '+expectedTitle)
            failures.push(label+': .iw-bio-play AX name '+JSON.stringify(playAx)+' !== '+JSON.stringify('Play '+expectedTitle));
          if((rangeAx||'').trim()!=='Seek within '+expectedTitle)
            failures.push(label+': .iw-bio-range AX name '+JSON.stringify(rangeAx)+' !== '+JSON.stringify('Seek within '+expectedTitle));
          await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
          try{
            const fcBio=await page.evaluate(()=>{
              const wrap=document.querySelector('.iw-bio-player');
              const play=document.querySelector('.iw-bio-player .iw-bio-play');
              const ws=wrap?getComputedStyle(wrap):null;
              const ps=play?getComputedStyle(play):null;
              return {
                wrapW:ws?.borderTopWidth||'',wrapS:ws?.borderTopStyle||'',
                playW:ps?.borderTopWidth||'',playS:ps?.borderTopStyle||'',
              };
            });
            if(!(parseFloat(fcBio.wrapW)>0)||fcBio.wrapS==='none')
              failures.push(label+': forced-colors .iw-bio-player missing visible border');
            if(!(parseFloat(fcBio.playW)>0)||fcBio.playS==='none')
              failures.push(label+': forced-colors .iw-bio-play missing visible border');
          } finally {
            await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
          }
        }
      }
      // Wave 4 (SC 2.1.1): Scrollable transcript keyboard access
      if(file==='Ian-Wood/index.html'||file==='Ian-Wood/conversation.html'||file==='galleries/dei-ecosystem/index.html'){
        await page.evaluate(()=>{
          const d=document.querySelector('details.iw-transcript');
          if(d&&!d.open)d.querySelector('summary')?.click();
        });
        await settleFrames(page);
        await page.evaluate(()=>{
          const body=document.querySelector('details.iw-transcript .iw-transcript-body');
          if(body){body.scrollIntoView({block:'nearest'});body.focus();}
        });
        await settleFrames(page);
        const tInfo=await page.evaluate(()=>{
          const body=document.querySelector('details.iw-transcript .iw-transcript-body');
          if(!body)return {missing:true};
          return {
            tabIndex:body.tabIndex,
            role:body.getAttribute('role'),
            ariaLabel:body.getAttribute('aria-label'),
            focused:document.activeElement===body,
            overflows:body.scrollHeight>body.clientHeight+1,
            beforeTop:body.scrollTop
          };
        });
        if(tInfo.missing||tInfo.tabIndex!==0||tInfo.role!=='region'||!tInfo.ariaLabel||!tInfo.focused){
          failures.push(label+': transcript region not keyboard focusable '+JSON.stringify(tInfo));
        } else if(tInfo.overflows){
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('PageDown');
          await page.waitForFunction(
            before=>(document.querySelector('details.iw-transcript .iw-transcript-body')?.scrollTop||0)>before,
            {timeout:2000},
            tInfo.beforeTop
          ).catch(()=>{});
          await settleFrames(page);
          const afterTop=await page.evaluate(()=>document.querySelector('details.iw-transcript .iw-transcript-body')?.scrollTop||0);
          if(afterTop<=tInfo.beforeTop)failures.push(label+': transcript region did not scroll on ArrowDown/PageDown');
        }
        await page.evaluate(()=>{
          const d=document.querySelector('details.iw-transcript');
          if(d&&d.open)d.querySelector('summary')?.click();
        });
      }
      if(file==='Ian-Wood/collection.html#films'){
        await page.click('.tile.film');
        await page.waitForSelector('dialog[open] #extras .film-transcript summary',{timeout:5000});
        await page.click('dialog[open] #extras .film-transcript summary');
        await settleFrames(page);
        await page.evaluate(()=>{
          const body=document.querySelector('dialog[open] #extras .transcript-body');
          if(body){body.scrollIntoView({block:'nearest'});body.focus();}
        });
        await settleFrames(page);
        const cInfo=await page.evaluate(()=>{
          const body=document.querySelector('dialog[open] #extras .transcript-body');
          const title=document.querySelector('#pieceTitle')?.textContent||'';
          if(!body)return {missing:true};
          return {
            tabIndex:body.tabIndex,
            role:body.getAttribute('role'),
            ariaLabel:body.getAttribute('aria-label'),
            focused:document.activeElement===body,
            overflows:body.scrollHeight>body.clientHeight+1,
            beforeTop:body.scrollTop,
            title
          };
        });
        if(cInfo.missing||cInfo.tabIndex!==0||cInfo.role!=='region'||!cInfo.ariaLabel||!cInfo.focused){
          failures.push(label+': collection film transcript not keyboard focusable '+JSON.stringify(cInfo));
        } else {
          await page.keyboard.press('ArrowRight');
          const titleAfterArrow=await page.evaluate(()=>document.querySelector('#pieceTitle')?.textContent||'');
          if(titleAfterArrow!==cInfo.title)failures.push(label+': ArrowRight inside .transcript-body switched film');
          if(cInfo.overflows){
            await page.keyboard.press('PageDown');
            await page.waitForFunction(
              before=>(document.querySelector('dialog[open] #extras .transcript-body')?.scrollTop||0)>before,
              {timeout:2000},
              cInfo.beforeTop
            ).catch(()=>{});
            await settleFrames(page);
            const afterTop=await page.evaluate(()=>document.querySelector('dialog[open] #extras .transcript-body')?.scrollTop||0);
            if(afterTop<=cInfo.beforeTop)failures.push(label+': collection .transcript-body did not scroll on PageDown');
          }
        }
        await page.evaluate(()=>{const dlg=document.querySelector('dialog[open]');if(dlg)dlg.close();});
      }
      // Wave 5 (SC 2.5.3 & 1.4.11): Open gallery lightbox axe, button border contrast, overflow, and forced-colors checks
      if(file.startsWith('galleries/')){
        const hasCardLink=await page.evaluate(()=>Boolean(document.querySelector('.card-link')));
        if(!hasCardLink){
          failures.push(label+': missing .card-link to open #iw-lightbox');
        } else {
          await page.click('.card-link');
          await page.waitForSelector('dialog#iw-lightbox[open]',{timeout:5000});
          const lbAudit=await page.evaluate(async()=>await axe.run(document,{runOnly:{type:'tag',
            values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
          const lbViolations=lbAudit.violations.map(v=>v.id);
          if(lbViolations.length)failures.push(label+' (#iw-lightbox open): axe '+lbViolations.join(', '));
          const lbInfo=await page.evaluate(()=>{
            const dlg=document.getElementById('iw-lightbox');
            if(!dlg)return {missing:true};
            const surfaceBg=getComputedStyle(dlg).backgroundColor;
            const btns=[...dlg.querySelectorAll('.iw-lb-btn')].map(btn=>{
              const s=getComputedStyle(btn);
              const r=btn.getBoundingClientRect();
              return {
                id:btn.id,
                text:(btn.textContent||'').trim(),
                ariaLabel:btn.getAttribute('aria-label')||'',
                border:s.borderTopColor,
                fill:s.backgroundColor,
                width:r.width,
                height:r.height,
              };
            });
            return {
              surfaceBg,
              btns,
              scrollWidth:document.documentElement.scrollWidth,
              viewport:window.innerWidth,
            };
          });
          if(lbInfo.missing){
            failures.push(label+': missing #iw-lightbox dialog');
          } else {
            if(lbInfo.scrollWidth>lbInfo.viewport+1)
              failures.push(label+' (#iw-lightbox open): horizontal overflow '+lbInfo.scrollWidth+' > '+lbInfo.viewport);
            if(lbInfo.btns.length<3)
              failures.push(label+' (#iw-lightbox open): expected 3 .iw-lb-btn controls, found '+lbInfo.btns.length);
            const surface=parseRgba(lbInfo.surfaceBg);
            for(const b of lbInfo.btns){
              if(b.width<44||b.height<44)
                failures.push(label+' (#iw-lightbox open): #'+b.id+' below 44x44px ('+Math.round(b.width)+'x'+Math.round(b.height)+')');
              const border=parseRgba(b.border),fill=parseRgba(b.fill);
              if(!border||!fill||!surface){
                failures.push(label+' (#iw-lightbox open): unparseable color on #'+b.id);
              } else {
                const rSurface=contrastRatio(compositeOver(border,surface),surface);
                const rFill=contrastRatio(compositeOver(border,fill),fill);
                if(rSurface<3.0||rFill<3.0)
                  failures.push(label+' (#iw-lightbox open): #'+b.id+' border contrast '+rSurface.toFixed(2)+':1 (surface) / '+rFill.toFixed(2)+':1 (fill) < 3.0:1');
              }
            }
          }
          await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
          try{
            const fcLb=await page.evaluate(()=>{
              const dlg=document.getElementById('iw-lightbox');
              const ds=dlg?getComputedStyle(dlg):null;
              const btns=[...document.querySelectorAll('#iw-lightbox .iw-lb-btn')].map(btn=>{
                const s=getComputedStyle(btn);
                return {id:btn.id,borderTopWidth:s.borderTopWidth,borderTopStyle:s.borderTopStyle};
              });
              return {
                dlgWidth:ds?.borderTopWidth||'',
                dlgStyle:ds?.borderTopStyle||'',
                btns,
              };
            });
            if(!(parseFloat(fcLb.dlgWidth)>0)||fcLb.dlgStyle==='none')
              failures.push(label+' (#iw-lightbox forced-colors): dialog missing visible border');
            const badBtn=fcLb.btns.find(b=>!(parseFloat(b.borderTopWidth)>0)||b.borderTopStyle==='none');
            if(badBtn)
              failures.push(label+' (#iw-lightbox forced-colors): #'+badBtn.id+' missing visible border');
          } finally {
            await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
          }
          await page.click('#iw-lb-close');
          const stillOpen=await page.evaluate(()=>Boolean(document.getElementById('iw-lightbox')?.open));
          if(stillOpen)failures.push(label+': #iw-lightbox did not close on #iw-lb-close click');
        }
      }
      // Wave 4 & 5 (SC 1.4.12 & 1.4.4): Text spacing and 200% text resize reflow and scaling checks
      const reflowFiles=new Set([
        'Ian-Wood/savories-sweets-back.html','Ian-Wood/classic.html','Ian-Wood/community.html',
        'Ian-Wood/work.html','Ian-Wood/constellation.html','Ian-Wood/skills.html',
        'galleries/iw-community/index.html','Ian-Wood/about.html','Ian-Wood/design.html',
        'Ian-Wood/research.html','Ian-Wood/editorial.html','Ian-Wood/cookies.html',
        'Ian-Wood/technology.html','Ian-Wood/contact.html'
      ]);
      const resizeScaleTargets={
        'Ian-Wood/savories-sweets-back.html':['h1','p','nav a'],
        'Ian-Wood/classic.html':['.lead','.button','.work-link small','.footer'],
        'Ian-Wood/community.html':['.casehero h1','.casehero p','.work-row p'],
        'Ian-Wood/design.html':['.casehero h1','.casehero p','.work-head p'],
        'Ian-Wood/technology.html':['.casehero h1','.casehero p','.work-row p'],
        'Ian-Wood/work.html':['.selected-intro h1','.selected-intro p','.work-card-copy h2','.work-card-copy p'],
      };
      if(reflowFiles.has(file)){
        const reflowIssues=await page.evaluate((pageFile,scaleSelectors)=>{
          const issues=[];
          const style=document.createElement('style');
          style.id='iw-wcag-1412-test';
          style.textContent='*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}';
          document.head.appendChild(style);
          if(document.documentElement.scrollWidth>window.innerWidth+1){
            issues.push('WCAG 1.4.12 text spacing horizontal overflow '+document.documentElement.scrollWidth+' > '+window.innerWidth);
          }
          if(pageFile==='Ian-Wood/work.html'){
            for(const sel of ['.work-visual.systems-visual','.work-visual.research-visual']){
              const box=document.querySelector(sel);
              if(!box)issues.push('missing '+sel);
              else if(box.scrollHeight>box.clientHeight+1)issues.push(sel+' clips vertically under 1.4.12 ('+box.scrollHeight+' > '+box.clientHeight+')');
            }
          }
          if(pageFile==='Ian-Wood/constellation.html'){
            const clippedCard=[...document.querySelectorAll('.projects article')].find(a=>a.scrollWidth>a.clientWidth+1);
            if(clippedCard)issues.push('.projects article clips horizontally under 1.4.12: '+(clippedCard.textContent||'').trim());
          }
          style.remove();
          const beforeSizes={};
          for(const sel of scaleSelectors){
            const el=document.querySelector(sel);
            beforeSizes[sel]=el?parseFloat(getComputedStyle(el).fontSize):null;
          }
          const prevFontSize=document.documentElement.style.fontSize;
          document.documentElement.style.fontSize='200%';
          for(const sel of scaleSelectors){
            const before=beforeSizes[sel];
            const el=document.querySelector(sel);
            const after=el?parseFloat(getComputedStyle(el).fontSize):null;
            if(!before||!after){
              issues.push('200% text resize missing selector '+sel);
            } else if(after/before<1.35){
              issues.push('200% text resize failed to scale '+sel+' ('+before.toFixed(1)+'px -> '+after.toFixed(1)+'px)');
            }
          }
          if(document.documentElement.scrollWidth>window.innerWidth+1){
            issues.push('200% text resize horizontal overflow '+document.documentElement.scrollWidth+' > '+window.innerWidth);
          }
          if(pageFile==='Ian-Wood/work.html'){
            for(const sel of ['.work-visual.systems-visual','.work-visual.research-visual']){
              const box=document.querySelector(sel);
              if(box&&box.scrollHeight>box.clientHeight+1)
                issues.push(sel+' clips vertically at 200% resize ('+box.scrollHeight+' > '+box.clientHeight+')');
            }
          }
          if(pageFile==='Ian-Wood/constellation.html'){
            const clippedCard=[...document.querySelectorAll('.projects article')].find(a=>a.scrollWidth>a.clientWidth+1);
            if(clippedCard)issues.push('.projects article clips horizontally at 200% resize: '+(clippedCard.textContent||'').trim());
          }
          document.documentElement.style.fontSize=prevFontSize;
          return issues;
        },file,resizeScaleTargets[file]||[]);
        for(const issue of reflowIssues)failures.push(label+': '+issue);
      }
      console.log(JSON.stringify({label,...result,audioBytes,axeViolations:violations.length,externalRequestsBlocked:blocked}));
    }
    // Print-emulation assertions (816x1056) for skills.html, about.html, and employers.html
    await page.setViewport({width:816,height:1056});
    try{
      // 1) skills.html print view: expands all 12 visible groups and 300 skills, restores on afterprint, respects filters
      errors=[];bad=[];
      await page.goto(origin+'/portfolio/Ian-Wood/skills.html',{waitUntil:'load',timeout:30000});
      await page.emulateMediaType('print');
      await new Promise(resolve=>setTimeout(resolve,300));
      const skillsPrint=await page.evaluate(()=>{
        const groups=[...document.querySelectorAll('details.group')];
        const expand=document.getElementById('expand');
        const initOpen=groups.filter(g=>g.open).length;
        window.dispatchEvent(new Event('beforeprint'));
        const openDuringPrint=groups.filter(g=>!g.hidden&&g.open).length;
        const visibleSkills=[...document.querySelectorAll('details.skill > summary')].filter(s=>s.getBoundingClientRect().height>0).length;
        window.dispatchEvent(new Event('afterprint'));
        const openAfterPrint=groups.filter(g=>g.open).length;
        const ariaAfterPrint=expand?.getAttribute('aria-expanded');
        // Filtered print check
        const cat=document.getElementById('skill-category');
        const firstOpt=[...cat.options].find(o=>o.value);
        cat.value=firstOpt?firstOpt.value:'';
        cat.dispatchEvent(new Event('change',{bubbles:true}));
        for(const g of groups)g.open=false;
        window.dispatchEvent(new Event('beforeprint'));
        const filteredVisibleOpen=groups.filter(g=>!g.hidden&&g.open).length;
        const filteredVisibleTotal=groups.filter(g=>!g.hidden).length;
        const filteredHiddenOpen=groups.filter(g=>g.hidden&&g.open).length;
        window.dispatchEvent(new Event('afterprint'));
        const filteredAfterOpen=groups.filter(g=>g.open).length;
        return {
          totalGroups:groups.length,initOpen,openDuringPrint,visibleSkills,openAfterPrint,ariaAfterPrint,
          filteredVisibleOpen,filteredVisibleTotal,filteredHiddenOpen,filteredAfterOpen
        };
      });
      if(errors.length||bad.length)failures.push('Ian-Wood/skills.html @ print: '+JSON.stringify({errors,bad}));
      if(skillsPrint.openDuringPrint!==12||skillsPrint.visibleSkills!==300)
        failures.push('Ian-Wood/skills.html @ print: expected 12 open groups and 300 visible skills, got '+JSON.stringify(skillsPrint));
      if(skillsPrint.openAfterPrint!==skillsPrint.initOpen||skillsPrint.ariaAfterPrint!=='false')
        failures.push('Ian-Wood/skills.html @ print: afterprint did not restore pre-print state '+JSON.stringify(skillsPrint));
      if(skillsPrint.filteredVisibleOpen!==skillsPrint.filteredVisibleTotal||skillsPrint.filteredVisibleTotal===0||skillsPrint.filteredHiddenOpen!==0||skillsPrint.filteredAfterOpen!==0)
        failures.push('Ian-Wood/skills.html @ print: filtered beforeprint/afterprint mismatch '+JSON.stringify(skillsPrint));
      console.log(JSON.stringify({label:'Ian-Wood/skills.html @ print',skillsPrint}));

      // 2) about.html print view: unclipped hero, no portrait overlap, narrative photos intact
      errors=[];bad=[];
      await page.goto(origin+'/portfolio/Ian-Wood/about.html',{waitUntil:'load',timeout:30000});
      await page.emulateMediaType('print');
      await new Promise(resolve=>setTimeout(resolve,300));
      const aboutPrint=await page.evaluate(()=>{
        const hero=document.querySelector('.hero');
        const h1=document.querySelector('.hero h1');
        const portrait=document.querySelector('.hero img');
        const pairImgs=[...document.querySelectorAll('.iw-photo-pair img')];
        const hr=hero?hero.getBoundingClientRect():null;
        const pr=portrait?portrait.getBoundingClientRect():null;
        const h1r=h1?h1.getBoundingClientRect():null;
        const portraitVisible=Boolean(portrait&&getComputedStyle(portrait).display!=='none'&&pr&&pr.height>0&&pr.width>0);
        const overlaps=portraitVisible&&h1r&&pr.left<h1r.right&&pr.right>h1r.left&&pr.top<h1r.bottom&&pr.bottom>h1r.top;
        return {
          heroHeight:hr?Math.round(hr.height):0,
          portraitVisible,
          overlaps,
          pairCount:pairImgs.length,
          pairRendered:pairImgs.filter(i=>i.getBoundingClientRect().height>0&&i.naturalWidth>0).length
        };
      });
      if(errors.length||bad.length)failures.push('Ian-Wood/about.html @ print: '+JSON.stringify({errors,bad}));
      if(!aboutPrint.heroHeight||aboutPrint.heroHeight>420)
        failures.push('Ian-Wood/about.html @ print: .hero height too tall ('+aboutPrint.heroHeight+'px)');
      if(aboutPrint.portraitVisible||aboutPrint.overlaps)
        failures.push('Ian-Wood/about.html @ print: decorative hero portrait still visible/overlapping '+JSON.stringify(aboutPrint));
      if(aboutPrint.pairCount<2||aboutPrint.pairRendered<2)
        failures.push('Ian-Wood/about.html @ print: .iw-photo-pair images did not render '+JSON.stringify(aboutPrint));
      console.log(JSON.stringify({label:'Ian-Wood/about.html @ print',aboutPrint}));

      // 3) employers.html print guardrail: formal hero portrait remains visible
      errors=[];bad=[];
      await page.goto(origin+'/portfolio/Ian-Wood/employers.html',{waitUntil:'load',timeout:30000});
      await page.emulateMediaType('print');
      await new Promise(resolve=>setTimeout(resolve,300));
      const empPrint=await page.evaluate(()=>{
        const img=document.querySelector('.hero img');
        const r=img?img.getBoundingClientRect():null;
        return {height:r?Math.round(r.height):0,naturalWidth:img?.naturalWidth||0};
      });
      if(errors.length||bad.length)failures.push('Ian-Wood/employers.html @ print: '+JSON.stringify({errors,bad}));
      if(!empPrint.height||!empPrint.naturalWidth)
        failures.push('Ian-Wood/employers.html @ print: formal hero portrait hidden in print '+JSON.stringify(empPrint));
      console.log(JSON.stringify({label:'Ian-Wood/employers.html @ print',empPrint}));
    } finally {
      await page.emulateMediaType('screen');
    }
  } finally {
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
  if(failures.length){for(const f of failures)console.error('FAIL:',f);process.exitCode=1;}
  else console.log('PASS: browser reflow, local runtime, axe, reduced motion, transcript keyboard and DEI cold-load budget.');
}
run().catch(e=>{console.error(e);process.exitCode=1;server.close();});
