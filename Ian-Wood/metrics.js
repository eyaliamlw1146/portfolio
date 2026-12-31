(()=>{
'use strict';
const origin='https://eyaliamlw1146.github.io', base='https://iw-portfolio-stats.eyaliamlw.workers.dev/';
const normPath=p=>p.replace(/\/index\.html$/i,'/');
function slug(p){
 const clean=normPath(p.replace(/^\/portfolio(?=\/|$)/i,'')).replace(/^\/+|\/+$/g,'');
 if(!clean||/^ian-wood$/i.test(clean))return 'index';
 let m=/^galleries\/([^/]+)$/i.exec(clean);
 if(m)return 'gallery-'+m[1].replace(/\.html$/i,'').toLowerCase();
 m=/^ian-wood\/transcripts\/([^/]+)$/i.exec(clean);
 if(m)return 'transcript-'+m[1].replace(/\.html$/i,'').toLowerCase();
 return (clean.split('/').pop().replace(/\.html$/i,'')||'index').toLowerCase();
}
const page=slug(location.pathname);
const key='iw-analytics-choice',session='iw-stats-tab-v2',last='iw-stats-return-v2';
const prod=location.origin===origin, signals=()=>navigator.globalPrivacyControl===true||navigator.doNotTrack==='1';
function get(k,tab=false){try{return (tab?sessionStorage:localStorage).getItem(k)}catch{return null}}
function put(k,v,tab=false){try{let s=tab?sessionStorage:localStorage;v===null?s.removeItem(k):s.setItem(k,v);return true}catch{return false}}
let choice=get(key)||'default', detailed=()=>choice==='detail2'&&!signals(), denied=()=>signals()||choice==='off';
let active=false,pending=[],timer,epoch=0,seen=new Set(),region,remaining=150;
const params=new URLSearchParams(location.search),tag=params.get('utm_source')?.toLowerCase();
const ref=(()=>{try{return new URL(document.referrer)}catch{return null}})();
const domains=['linkedin.com','lnkd.in','indeed.com','google.com','bing.com','duckduckgo.com','facebook.com','instagram.com','t.co','idealist.org','monster.com','ziprecruiter.com','governmentjobs.com','minnesotanonprofits.org','mail.google.com','outlook.live.com','github.com'];
const domain=domains.filter(d=>ref?.hostname===d||ref?.hostname.endsWith('.'+d)).sort((a,b)=>b.length-a.length)[0];
const source=['linkedin','indeed','qr','resume','application','email','portfolio','network','jobboard','referral'].includes(tag)?tag:
 !ref?'direct':ref.origin===origin?'internal':/linkedin|lnkd/.test(domain)?'linkedin':domain==='indeed.com'?'indeed':
 /mail.google|outlook/.test(domain)?'email':/google|bing|duckduckgo/.test(domain)?'search':/facebook|instagram|t\.co$/.test(domain)?'social':'referral';
const campaign=['resume','resume-v14','qr','application','intro','profile','signature','network','portfolio'].includes(params.get('utm_campaign'))?params.get('utm_campaign'):'';
let first=source,aspect=innerWidth<600?'small':innerWidth<1024?'medium':'wide';
function flush(){
 clearTimeout(timer);timer=0;
 if(!active||denied()||!prod){pending=[];return}
 while(pending.length){
  const events=pending.splice(0,10);
  fetch(base+'count',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',keepalive:true,
   body:JSON.stringify({v:2,page,source,events,consent:choice==='on'||detailed(),detail:detailed(),first:detailed()?first:source})}).catch(()=>{})
 }
}
function count(name,bucket='',once=false,extra=false){
 if(!prod||denied()||remaining<=0||extra&&!detailed()||once&&seen.has(name+':'+bucket))return;
 if(once)seen.add(name+':'+bucket);
 remaining--;pending.push([name,bucket]);
 if(active){if(pending.length>=10||document.hidden)flush();else if(!timer)timer=setTimeout(flush,650)}
}
function clearDetail(){put(session,null,true);put(last,null)}
function begin(){
 const now=Date.now(),prior=Number(get(last));let t;
 try{t=JSON.parse(get(session,true))}catch{}
 const continuing=t&&now-t.at>=0&&now-t.at<1800000&&source==='internal'&&typeof t.first==='string';
 if(continuing){first=t.first;count('path',t.page,true,true)}
 else{first=source;count('visit',prior>0&&now-prior>=0&&now-prior<2592000000?'return':'new',true,true)}
 put(session,JSON.stringify({first,page,at:now}),true);put(last,String(now))
}
async function start(){
 const stamp=++epoch;active=false;clearTimeout(timer);timer=0;
 if(!prod)return;
 if(!detailed())clearDetail();
 if(denied()){pending=[];return}
 if(choice!=='on'&&!detailed()){
  region??=fetch(base+'region',{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'}).then(async r=>r.ok&&await r.text()==='US').catch(()=>false);
  if(!await region){if(stamp===epoch)pending=[];return}
 }
 if(stamp!==epoch||denied())return;
 active=true;
 if(detailed())begin();
 count('view','',true);count('screen',aspect,true);
 if(domain&&source!=='internal')count('referrer',domain,true);
 if(campaign)count('campaign',campaign,true);
 flush()
}
const settings=document.getElementById('iw-preferences'),buttons=[...document.querySelectorAll('#iw-preferences button[data-choice]')];
function sync(failed=false){
 if(!settings)return;
 const cur=signals()?'off':choice;
 for(const b of buttons){b.disabled=signals();b.setAttribute('aria-pressed',String(cur===b.dataset.choice))}
 settings.querySelector('[role=status]').textContent=signals()?'Off by browser preference.':failed?'Could not save this choice. It applies on this page only.':({off:'Off on this browser.',on:'Basic statistics enabled.',detail2:'Detailed statistics enabled.'})[choice]||'Regional default. US basic statistics on, elsewhere off.'
}
function change(v,save){
 choice=v;pending=[];const failed=save&&!put(key,v);sync(failed);start()
}
buttons.forEach(b=>b.onclick=()=>change(b.dataset.choice,true));
addEventListener('storage',e=>{if(e.key===key||e.key===null)change(get(key)||'default',false)});
sync();start();
if(!prod||signals())return;
addEventListener('pagehide',flush);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});
const single=(e,b)=>count(e,b,true);
let lastTap=0,taps=0,target;
document.addEventListener('click',e=>{
 const a=e.target.closest('a,button');
 if(detailed()&&e.isTrusted&&e.detail&&!e.target.closest('form,input,textarea,[contenteditable],#faq,#iw-preferences')&&['index','classic','work','employers','collection'].includes(page)){
  const x=Math.floor(e.clientX/innerWidth*6),y=Math.floor(e.clientY/innerHeight*8);
  count('grid',aspect+'-'+x+'-'+y,false,true);
  taps=target===e.target&&e.timeStamp-lastTap<600?taps+1:1;lastTap=e.timeStamp;target=e.target;if(taps===3)count('repeat','',false,true)
 }
 if(!a)return;
 const url=a.getAttribute('href')||'',id=a.id;
 const samePage=Boolean(url&&(url.startsWith('#')||(a.origin===location.origin&&normPath(a.pathname)===normPath(location.pathname)&&a.search===location.search&&a.hash)));
 const action=/Ian-Wood-Resume\.pdf/i.test(url)?'resume':/linkedin\.com/.test(url)?'linkedin':/^mailto:/.test(url)?'email':/\.pdf/i.test(url)?'document':
 id==='copy-email'?'copy_email':id==='copy-message'?'copy_message':id==='share'?'share':id==='motion'?'motion':id==='explore-help'?'guide':a.matches('.library')?'work_index':a.closest('#sphere')?'sample':/skills\.html/.test(url)?'skills':!samePage&&url?'nav':null;
 if(action)count(action);
 if(action==='resume')count('version',/^14\.0$/.test(new URL(a.href).searchParams.get('v'))?'v14':'other');
 if(!samePage&&url&&a.origin===origin){const dest=slug(a.pathname);if(/^[a-z0-9-]{2,35}$/.test(dest))count('destination',dest)}
 if((!samePage&&a.matches('a[href]'))||action?.startsWith('copy'))flush()
},true);
document.addEventListener('submit',e=>{if(e.target.id==='contact-form'){count('draft');flush()}},true);
document.addEventListener('input',e=>{if(e.target.matches('input[type=search],#search'))single('search','')},true);
addEventListener('iw-answer',e=>{if(typeof e.detail==='string'&&/^[a-z0-9-]{2,35}$/.test(e.detail))count('answer',e.detail)});
if(page==='collection'){
 const viewer=document.querySelector('dialog');
 if(viewer){
  let previous='';
  function observePiece(){
   const current=viewer.open?viewer.dataset.iwPiece||'':'';
   if(current&&current!==previous){count('piece',current);flush()}
   previous=current
  }
  new MutationObserver(observePiece).observe(viewer,{attributes:true,attributeFilter:['open','data-iw-piece']});
  observePiece()
 }
}
const media=e=>e.target.id==='voice'||e.target.id==='landing-welcome'||e.target.dataset?.metricMedia==='welcome'?'intro':e.target.matches('video')?'video':'audio';
for(const type of ['play','timeupdate','ended'])document.addEventListener(type,e=>{
 const el=e.target;if(!el.matches?.('audio,video')||el.id==='background-music'||el.id==='landing-background')return;
 const kind=media(e);
 if(type==='play')single(kind,'');
 else if(type==='ended')single('complete',kind);
 else if(el.duration>0)for(const n of [25,50,75])if(el.currentTime/el.duration>=n/100)single('media',kind+'-'+n)
},true);
const sections=[...document.querySelectorAll('section#portrait,section#sphere,section#map,section#meet,section#faq')],times={};
let seconds=0;
const clock=setInterval(()=>{
 if(document.hidden||!document.hasFocus()||denied())return;
 seconds+=5;if([15,45,120,300,600].includes(seconds))single('active'+seconds,'');
 let focus,best=0;
 for(const s of sections){const b=s.getBoundingClientRect(),h=Math.min(innerHeight,b.bottom)-Math.max(0,b.top);if(h>best){best=h;focus=s.id}}
 if(focus){single(focus,'');times[focus]=(times[focus]||0)+5;if([15,45,120].includes(times[focus]))single('section',focus+'-'+times[focus])}
 if(seconds>=600)clearInterval(clock)
},5000);
if('IntersectionObserver' in window){const o=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting)single(e.target.id,'')}),{threshold:.15});sections.forEach(s=>o.observe(s))}
addEventListener('scroll',()=>{const max=document.documentElement.scrollHeight-innerHeight;if(max>0)for(const n of [25,50,75,100])if(scrollY+1>=max*n/100)single('depth'+n,'')},{passive:true});
function measure(){const n=performance.getEntriesByType('navigation')[0];if(n?.domContentLoadedEventEnd>0)single('ready',n.domContentLoadedEventEnd<1500?'fast':n.domContentLoadedEventEnd<3000?'mid':'slow')}
if(document.readyState==='complete')measure();else addEventListener('load',measure,{once:true});
addEventListener('error',e=>single('fault',e.target===window?'script':'resource'),true);
addEventListener('unhandledrejection',()=>single('fault','promise'));
})();
