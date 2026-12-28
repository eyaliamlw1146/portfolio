(()=>{
'use strict';
const prodOrigin='https://eyaliamlw1146.github.io',endpoint='https://iw-portfolio-stats.eyaliamlw.workers.dev/count',page=(location.pathname.split('/').pop()||'index.html').replace(/\.html$/,'');
const params=new URLSearchParams(location.search),telemetryEnabled=location.origin===prodOrigin||params.get('metrics_debug')==='1';
const key='iw-analytics-choice',gpc=navigator.globalPrivacyControl===true||navigator.doNotTrack==='1';
let choice='default';
try{choice=localStorage.getItem(key)||choice}catch{}
const ref=(()=>{try{return new URL(document.referrer).hostname}catch{return ''}})();
const channel=params.get('utm_source');
const source=['linkedin','indeed','qr','resume','application'].includes(channel)?channel:
 !ref?'direct':ref===location.hostname?'internal':/(^|\.)linkedin\.com$|^lnkd\.in$/.test(ref)?'linkedin':
 /(^|\.)indeed\.com$/.test(ref)?'indeed':/(^|\.)(google|bing|duckduckgo)\./.test(ref)?'search':
 /(^|\.)(facebook|instagram|t\.co)\./.test(ref)?'social':'referral';
const seen=new Set();
let regionPromise;
function usDefault(){
 if(!regionPromise)regionPromise=fetch(endpoint.replace(/count$/,'region'),{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'}).then(r=>r.ok?r.text():'').then(v=>v==='US').catch(()=>false);
 return regionPromise;
}
let syncSettings;
addEventListener('storage',e=>{if(e.key===key||e.key===null){choice=e.newValue||'default';syncSettings?.()}});
async function count(event,once=false){
 if(!telemetryEnabled||gpc||choice==='off'||(once&&seen.has(event))||!endpoint.startsWith('https://'))return;
 if(choice!=='on'&&!(await usDefault()))return;
 if(choice==='off'||(once&&seen.has(event)))return;
 seen.add(event);
 fetch(endpoint,{method:'POST',mode:'cors',keepalive:true,credentials:'omit',referrerPolicy:'no-referrer',body:JSON.stringify({page,event,source,consent:choice==='on'})}).catch(()=>{});
}
const settings=document.getElementById('iw-preferences');
if(settings){
 const status=settings.querySelector('[role=status]');
 const choiceButtons=[...settings.querySelectorAll('button[data-choice]')];
 function syncChoices(){
  const active=gpc?'off':choice;
  if(window.iwA11y?.syncToggleGroup)window.iwA11y.syncToggleGroup(choiceButtons,b=>b.dataset.choice===active);
  else choiceButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.choice===active)));
 }
 function update(){status.textContent=gpc?'Off by browser preference.':choice==='off'?'Off on this browser.':choice==='on'?'Enabled on this browser.':'Regional default. US statistics on, other regions off.';syncChoices()}
 syncSettings=update;
 choiceButtons.forEach(b=>{
  b.disabled=gpc;
  b.onclick=()=>{choice=b.dataset.choice;try{localStorage.setItem(key,choice);update()}catch{syncChoices();status.textContent='Browser storage unavailable. This choice applies to this page only.'}if(choice==='on')count('view',true)}
 });update()
}
if(!telemetryEnabled||gpc)return;
count('view',true);
document.addEventListener('click',e=>{
 const a=e.target.closest('a,button');if(!a)return;
 const url=a.getAttribute('href')||'';
 const action=/Ian-Wood-Resume\.pdf/i.test(url)?'resume':/linkedin\.com/.test(url)?'linkedin':/^mailto:/.test(url)?'email':/\.pdf/i.test(url)?'document':
 a.id==='share'?'share':a.id==='motion'?'motion':a.id==='explore-help'?'guide':a.matches('.library')?'work_index':a.closest('#sphere')?'sample':/skills\.html/.test(url)?'skills':url?'nav':null;
 if(action)count(action)
},true);
document.addEventListener('input',e=>{if(e.target.matches('input[type=search],#search'))count('search',true)},true);
document.addEventListener('play',e=>{if(e.target.matches('video,audio')&&e.target.id!=='background-music')count(e.target.id==='voice'?'intro':e.target.matches('video')?'video':'audio',true)},true);
if('IntersectionObserver' in window){
 const ob=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting)count(e.target.id,true)}),{threshold:.15});
 document.querySelectorAll('section#sphere,section#map,section#meet').forEach(s=>ob.observe(s))
}
let seconds=0;
const timer=setInterval(()=>{if(!document.hidden&&document.hasFocus()){
 seconds+=5;if([15,45,120].includes(seconds))count('active'+seconds,true);
 if(seconds>=120)clearInterval(timer)
}},5000);
addEventListener('scroll',()=>{const max=document.documentElement.scrollHeight-innerHeight;
 if(max>0)for(const n of [25,50,75,100])if(scrollY+1>=max*n/100)count('depth'+n,true)
},{passive:true})
})();
