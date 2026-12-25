(()=>{
'use strict';
const $=s=>document.getElementById(s),make=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e};
const reduce=matchMedia('(prefers-reduced-motion: reduce)'),fine=matchMedia('(pointer:fine)');
let motion=!reduce.matches,x=0,y=0,tx=0,ty=0,raf=0;
function frame(){
 x+=(tx-x)*.09;y+=(ty-y)*.09;
 const more=Math.abs(x-tx)+Math.abs(y-ty)>.07;
 if(!more){x=tx;y=ty}
 $('scene').style.setProperty('--x',x+'px');$('scene').style.setProperty('--y',y+'px');raf=more?requestAnimationFrame(frame):0;
}
function move(a,b){tx=a;ty=b;if(!raf)raf=requestAnimationFrame(frame)}
function toggle(on){
 motion=on;document.documentElement.classList.toggle('still',!on);
 $('motion').setAttribute('aria-pressed',on);$('motion').querySelector('span').textContent=on?'Motion on':'Motion off';
 $('symbol').setAttribute('d',on?'M8 6v8m4-8v8':'M8 6l5 4-5 4z');
 if(!on){x=y=0;move(0,0)}
}
$('motion').onclick=()=>toggle(!motion);reduce.onchange=()=>toggle(!reduce.matches);toggle(motion);
$('portrait').onpointermove=e=>{
 if(!motion||!fine.matches)return;
 const box=$('portrait').getBoundingClientRect();move((e.clientX/box.width-.5)*Math.min(16,box.width*.012),((e.clientY-box.top)/box.height-.5)*9);
};
$('portrait').onpointerleave=()=>move(0,0);
addEventListener('scroll',()=>{if(!fine.matches&&motion&&scrollY<innerHeight)move(0,-Math.min(7,scrollY*.024))},{passive:true});
let voice=$('voice');
for(let i=0;i<22;i++){const el=make('i');el.style.height=(4+Math.abs(Math.sin(i*.53)*Math.cos(i*1.9))*23)+'px';el.style.animationDelay=-i*.23+'s';document.querySelector('.bars').append(el)}
function stamp(t){return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')}
voice.onloadedmetadata=voice.ontimeupdate=()=>{if(isFinite(voice.duration))document.querySelector('time').textContent=stamp(voice.paused&&!voice.currentTime?voice.duration:voice.currentTime)};
voice.onpause=voice.onplay=()=>{$('caption').textContent=voice.paused?'Hear my welcome':'Pause welcome';$('play').textContent=voice.paused?'▶':'Ⅱ';$('listen').classList.toggle('playing',!voice.paused)};
$('listen').onclick=()=>voice.paused?voice.play().catch(()=>{$('caption').textContent='Audio unavailable'}):voice.pause();
const records=portfolioFacts.filter(r=>!r.url.includes('cards/')&&!r.url.includes('greeting-cards')&&r.id!=='format');
const byId=new Map(records.map(x=>[x.id,x]));
const fields={science:['Science',340,67],technology:['Technology',544,151],design:['Design',544,342],business:['Business',340,433],community:['Community',136,342],editorial:['Editorial',136,151]};
const name=k=>fields[k][0],links=window.connections,buttons={},lines=[];
let field='science',selected=0;
const related=k=>links.map((_,i)=>i).filter(i=>!k||[links[i].a,links[i].b].includes(k));
const other=(e,k)=>e.a===k?e.b:e.a;
links.forEach(({a,b},i)=>{
 const [,x1,y1]=fields[a],[,x2,y2]=fields[b];
 const line=document.createElementNS('http://www.w3.org/2000/svg','path');
 const mx=(x1+x2)/2,my=(y1+y2)/2;
 const dx=mx-340,dy=my-250,opposite=Math.hypot(dx,dy)<12;
 const cx=opposite?mx+.32*(y2-y1):mx-.36*dx,cy=opposite?my-.32*(x2-x1):my-.36*dy;
 line.setAttribute('d','M'+x1+' '+y1+' Q'+cx+' '+cy+' '+x2+' '+y2);line.setAttribute('pathLength',1);$('edges').append(line);lines.push(line);
});
for(const [k,[label,a,b]] of Object.entries(fields)){
 const btn=make('button');buttons[k]=btn;btn.className='node'+(b<250?' upper':'');btn.append(make('i'),make('span',label));
 btn.style.left=a/6.8+'%';btn.style.top=b/5+'%';btn.onclick=()=>choose(k);$('constellation').append(btn)
}
function choose(k,i){
 field=k;const options=related(k);selected=i??options[0];
 $('field').textContent=k?name(k)+' connects to':'All fields';$('choices').replaceChildren();
 for(const n of options){
  const e=links[n],b=make('button',k?name(other(e,k)):name(e.a)+' × '+name(e.b));
  b.onclick=()=>{selected=n;draw()};b.dataset.i=n;$('choices').append(b)
 }
 draw();
}
function draw(){
 document.querySelectorAll('.traveller').forEach(t=>t.remove());
 if(motion){
  const ns='http://www.w3.org/2000/svg',dot=document.createElementNS(ns,'circle'),glide=document.createElementNS(ns,'animateMotion');
  dot.setAttribute('class','traveller');dot.setAttribute('fill','#ffe6b5');dot.setAttribute('r',4);
  const path=lines[selected].getAttribute('d');
  glide.setAttribute('path',path);glide.setAttribute('dur','1.7s');glide.setAttribute('repeatCount','2');
  glide.setAttribute('begin','indefinite');glide.setAttribute('fill','freeze');
  if(field===links[selected].b){glide.setAttribute('keyPoints','1;0');glide.setAttribute('keyTimes','0;1');glide.setAttribute('calcMode','linear')}
  dot.append(glide);$('edges').append(dot);glide.beginElement?.()
 }

 const e=links[selected];
 for(const [k,b] of Object.entries(buttons)){b.setAttribute('aria-pressed',k===field);b.classList.toggle('lit',[e.a,e.b].includes(k))}
 lines.forEach((l,j)=>l.setAttribute('class','edge'+(selected===j?' on':field&&related(field).includes(j)?' near':'')));
 for(const b of $('choices').children)b.setAttribute('aria-pressed',+b.dataset.i===selected);
 $('pair').textContent=name(field||e.a)+'  ×  '+name(other(e,field||e.a));$('title').textContent=e.title;$('note').textContent=e.note;$('sources').replaceChildren();
 const seen=new Set();
 for(const id of e.ids){
  const r=byId.get(id);if(!r||seen.has(r.url))continue;seen.add(r.url);
  const a=make('a',r.title);a.href=r.url;$('sources').append(a)
 }
 const options=related(field);
 $('counter').textContent=(options.indexOf(selected)+1)+' / '+options.length;
}
function step(delta){const a=related(field);selected=a[(a.indexOf(selected)+delta+a.length)%a.length];draw()}
$('back').onclick=()=>step(-1);$('next').onclick=()=>step(1);
$('all').onclick=$('hub').onclick=()=>choose(null,selected);
choose('science');
const dialog=$('archive'),search=$('search'),kinds={all:'All',topic:'Overview',job:'Experience',program:'Programs',reference:'Endorsements',writing:'Writing',broadcast:'Broadcasts',project:'Projects'};
let kind='all';
const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function filter(){
 const words=normalize(search.value.trim()).split(/\s+/);
 const skillLink=document.querySelector('#skills-match a');
 if(skillLink){const query=search.value.trim();skillLink.href='skills.html'+(query?'?q='+encodeURIComponent(query):'');skillLink.textContent=query?'Search skills for “'+query+'” ↗':'Search all 291 skills & competencies ↗';}
 const hits=records.filter(r=>(kind==='all'||kind===r.kind)&&words.every(w=>normalize([r.title,r.terms,r.body].join(' ')).includes(w)));
 $('results').textContent=hits.length+' of '+records.length+' records';$('entries').replaceChildren();
 for(const r of hits){
  const row=make('details'),link=make('a','Explore the source');link.href=r.url;
  row.append(make('summary',r.title),make('p',r.body),link);$('entries').append(row)
 }
 if(!hits.length)$('entries').append(make('p','Try another word or select All.'));
 for(const b of $('filters').children)b.setAttribute('aria-pressed',b.dataset.kind===kind)
}
for(const [key,label] of Object.entries(kinds)){
 const b=make('button',label);b.dataset.kind=key;b.onclick=()=>{kind=key;filter()};$('filters').append(b)
}
search.oninput=filter;
dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();dialog.close()}});
for(const b of document.querySelectorAll('.library'))b.onclick=()=>{filter();dialog.showModal();dialog.scrollTop=0;search.focus()};
$('close').onclick=()=>dialog.close();
function route(){
 if(location.hash==='#top')$('portrait').scrollIntoView({behavior:'instant'});
 if(['#circle','#work','#folio','#selected-work'].includes(location.hash))$('sphere').scrollIntoView({behavior:'instant'});
 if(location.hash==='#meet-ian')location.replace('conversation.html');
 if(location.hash==='#map')$('heading').focus({preventScroll:true});
}
addEventListener('hashchange',route);route();
})();
