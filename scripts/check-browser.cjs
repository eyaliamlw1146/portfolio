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
      ['Ian-Wood/constellation.html',1440,900],
      ['Ian-Wood/classic.html',1280,800],
      ['Ian-Wood/community.html',1280,800],
      ['Ian-Wood/design.html',1280,800],
      ['Ian-Wood/contact.html',1440,900],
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
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]);
        try{
          await page.evaluate(()=>{const b=document.querySelector('.library');if(b)b.click();});
          await page.waitForSelector('#archive[open] #filters button[aria-pressed="true"]',{timeout:5000});
          const fc=await page.evaluate(()=>{
            const snap=el=>{
              if(!el)return null;
              const s=getComputedStyle(el);
              return {backgroundColor:s.backgroundColor,color:s.color,borderTopColor:s.borderTopColor,
                borderTopWidth:s.borderTopWidth,borderBottomColor:s.borderBottomColor,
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
            return {choicesActive,choicesInactive,nodeActive,nodeInactive,nodeDotActive,nodeDotInactive,filtersActive,filtersInactive};
          });
          if(!stylesDiffer(fc.choicesActive,fc.choicesInactive))
            failures.push(label+': forced-colors active #choices button matches inactive sibling');
          if(!stylesDiffer(fc.nodeActive,fc.nodeInactive)&&!stylesDiffer(fc.nodeDotActive,fc.nodeDotInactive))
            failures.push(label+': forced-colors active #constellation .node matches inactive sibling');
          if(!stylesDiffer(fc.filtersActive,fc.filtersInactive))
            failures.push(label+': forced-colors active #filters button matches inactive sibling');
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
        if(sliders.count<14)failures.push(label+': expected 14 .seek sliders, found '+sliders.count);
        const bg=parseRgba(sliders.playerBg);
        const track=parseRgba(sliders.webkit);
        if(!track||!bg||contrastRatio(compositeOver(track,bg),bg)<3.0)
          failures.push(label+': .seek track contrast below 3.0:1 ('+sliders.webkit+' on '+sliders.playerBg+')');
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
