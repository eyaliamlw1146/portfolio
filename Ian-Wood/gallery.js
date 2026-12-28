(()=>{
if(new URLSearchParams(location.search).get('gallery')!=='1')return;
const header=document.querySelector('.iw-return');
const items=[...document.querySelectorAll('main .printed button,main article,main .research-paper,main .greeting-card-feature,main .showcase-section')].filter(a=>a.matches('[data-paper]')||a.querySelector('h2,h3'));
if(!items.length)return;
const panel=document.createElement('div');
panel.id='exhibit';
panel.setAttribute('role','region');panel.setAttribute('aria-label','Work gallery');
panel.innerHTML='<div id="backdrop"></div><div id="ex-label"></div><div id="ex-title" role="heading" aria-level="2" aria-live="polite"></div><button id="ex-open">Explore this work ↓</button><div id="ex-controls"><button aria-label="Previous piece">←</button><span></span><button aria-label="Next piece">→</button></div>';
header.after(panel);
const q=s=>panel.querySelector(s), slug=location.pathname.split('/').pop().split('.')[0];
let i=0;
const hub={broadcast:['films','Watch 18 films'],design:['homesource','Browse print & identity'],community:['community','See outreach designs']}[slug];
if(hub){
 const jump=document.createElement('a');jump.href='collection.html#'+hub[0];jump.textContent=hub[1]+' ↗';
 jump.style.cssText='display:inline-block;padding:11px 16px;color:#21170f;background:#efce9e;border-radius:30px;text-decoration:none;font:600 14px system-ui;z-index:2';
 q('#ex-label').after(jump);
}
if(slug==='design')items.unshift(document.querySelector('.iw-feature'));
if(slug==='editorial')items.unshift(document.querySelector('#magazine-archive'));
const featured=document.querySelector('.iw-cover')?.cloneNode(true);
if(featured){featured.hidden=true;panel.append(featured)}
if(slug==='research')q('#ex-open').after(document.querySelector('.iw-faculty').cloneNode(true));
q('#ex-label').textContent=document.title.split('|')[0];
function show(n){
 i=(n+items.length)%items.length;
 const item=items[i], picture=item.querySelector('img');
 q('#ex-title').textContent=item.querySelector('h2,h3,strong').textContent.trim();
 q('#ex-controls span').textContent=String(i+1).padStart(2,'0')+'  /  '+String(items.length).padStart(2,'0');
 const key=item.dataset.paper||item.querySelector('[data-paper]')?.dataset.paper;
 q('#ex-open').textContent=key?(['54c4','e2e8','191d'].includes(key)?'Unfold ↗':'Open publication ↗'):'Explore this work ↓';
 if(item.closest('#writing'))q('#ex-open').textContent=item.querySelector('a').textContent;
 if(item.id==='magazine-archive')q('#ex-open').textContent='Open magazine archive ↗';
 const isBook=item.matches('.iw-feature,.book-edit');
 panel.classList.toggle('iw-show',isBook);
 if(featured)featured.hidden=!isBook;
 q('#ex-open').hidden=isBook;
 const art=picture?.getAttribute('src')||({editorial:'media/apr18.jpg',community:'../media/collections/151e3596bf44be91/001.jpg',design:'../media/collections/2d2171df9a44ae81/001.jpg',broadcast:'media/kob-interview.webp'})[slug];
 const bg=q('#backdrop');
 if(slug==='editorial'){
  let shortcut=q('#all-issues');
  if(!shortcut){shortcut=document.createElement('a');shortcut.id='all-issues';shortcut.href='discourse.html';shortcut.textContent='Read the magazines ↗';shortcut.style.cssText='color:#f9d7a9;border-bottom:1px solid;padding:6px 0';q('#ex-label').after(shortcut)}
  shortcut.hidden=item.id==='magazine-archive';
  panel.style.cursor=item.id==='magazine-archive'?'pointer':'';
  panel.onclick=e=>{if(item.id==='magazine-archive'&&!e.target.closest('a,button,#ex-controls'))location.assign('discourse.html')};
 }
 if(art)bg.style.backgroundImage='url("'+art+'")';
 else bg.style.backgroundImage='repeating-radial-gradient(ellipse at '+(65+i*7)+'% 45%, #eebb7b88 0px, transparent 1.5px, transparent '+(16+i*5)+'px),linear-gradient(120deg,#120c08,#784b2a)';
 if(!matchMedia('(prefers-reduced-motion:reduce)').matches){
 bg.animate([{opacity:.15,transform:'scale(1.08)'},{opacity:1,transform:'scale(1)'}],{duration:650});
 q('#ex-title').animate([{opacity:0,translate:'16px 0'},{opacity:1,translate:'0 0'}],{duration:380});
 }
}
q('#ex-controls button:first-child').onclick=()=>show(i-1);
q('#ex-controls button:last-child').onclick=()=>show(i+1);
q('#ex-open').onclick=()=>{if(items[i].id==='magazine-archive'){location.assign('discourse.html');return}if(items[i].closest('#writing')){items[i].querySelector('a').click();return}const key=items[i].dataset.paper||items[i].querySelector('[data-paper]')?.dataset.paper;if(key&&window.paperOpen){window.paperOpen(key);return}items[i].tabIndex=-1;items[i].focus({preventScroll:true});items[i].scrollIntoView({block:'start'})};
let x=0;panel.ontouchstart=e=>x=e.touches[0].clientX;panel.ontouchend=e=>{let dx=e.changedTouches[0].clientX-x;if(Math.abs(dx)>65)show(i-Math.sign(dx))};
document.addEventListener('keydown',e=>{
 if(document.querySelector('dialog[open]')||panel.getBoundingClientRect().bottom<innerHeight*.45)return;
 if(window.iwViewerKeyboard?window.iwViewerKeyboard.isInputOrModifier(e):(e.altKey||e.ctrlKey||e.metaKey||Boolean(e.target instanceof Element&&e.target.closest('input,select,textarea,[contenteditable],audio,video'))))return;
 const target=e.target;
 if(target&&target!==document.body&&target!==document.documentElement&&!panel.contains(target))return;
 if(e.key==='ArrowLeft')show(i-1);
 if(e.key==='ArrowRight')show(i+1);
});
show(0);
})();
