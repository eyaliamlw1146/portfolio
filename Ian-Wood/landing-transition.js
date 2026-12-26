(()=>{
'use strict';
const portrait=document.getElementById('portrait'),sphere=document.getElementById('sphere'),subject=document.querySelector('#scene .subject img'),orbit=document.getElementById('orbit'),tiles=[...orbit.querySelectorAll('.tile')],motion=matchMedia('(prefers-reduced-motion: reduce)');
if(!portrait||!sphere||!subject||!orbit||tiles.length!==48)return;
const overlay=document.createElement('div');overlay.id='portrait-transfer';overlay.setAttribute('aria-hidden','true');document.body.append(overlay);
const pieces=tiles.map((tile,i)=>{const el=document.createElement('div'),img=new Image();el.className='arrival-shard';img.alt='';img.src=tile.querySelector('img').currentSrc||tile.querySelector('img').src;el.append(img);overlay.append(el);return {el,tile,col:i%8,row:Math.floor(i/8)}});
let flight=0,progress=null,frame=0,active=false;const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t,smooth=t=>t*t*(3-2*t);
function clear(){subject.parentElement.style.removeProperty('mask-image');overlay.classList.remove('active');orbit.classList.remove('assembling');active=false}
function paint(){frame=0;if(sphere.classList.contains('divided')||document.documentElement.classList.contains('still')||!subject.complete||!subject.naturalWidth){clear();return}
 const h=portrait.getBoundingClientRect().height,view=innerHeight,scroll=window.scrollY,box=orbit.getBoundingClientRect(),origin=portrait.getBoundingClientRect(),sphereBox=sphere.getBoundingClientRect(),start=scroll+origin.top+h*.12,end=Math.min(scroll+box.top-view*.20,scroll+sphereBox.top);
 if(progress===null&&(sphereBox.top<=2||orbit.contains(document.activeElement))){clear();return;}
 const t=progress??clamp((scroll-start)/Math.max(view*.45,end-start),0,1);
 if(t<=0||t>=.998){clear();return}
 if(!active){active=true;overlay.classList.add('active');orbit.classList.add('assembling')}
 const r=subject.getBoundingClientRect(),ratio=Math.max(r.width/subject.naturalWidth,r.height/subject.naturalHeight),imageW=subject.naturalWidth*ratio,imageH=subject.naturalHeight*ratio,position=getComputedStyle(subject).objectPosition.split(' '),percent=(x,d)=>x?.endsWith('%')?parseFloat(x)/100:d,offX=(r.width-imageW)*percent(position[0],.5),offY=(r.height-imageH)*percent(position[1],.5);
 const mobile=innerWidth<650,left=r.width*(mobile?.04:.38),top=r.height*.70,regionWidth=r.width-left,regionHeight=r.height-top,cellW=regionWidth/8,cellH=regionHeight/6;
 // The six rows lift off the jacket from the bottom up. The face scrolls away intact.
 const edge=104-34*clamp((t-.015)/.44,0,1);
 subject.parentElement.style.maskImage='linear-gradient(black '+(edge-3)+'%,transparent '+(edge+3)+'%)';
 overlay.style.setProperty('--portrait-image',`url("${subject.currentSrc||subject.src}")`);
 for(let i=0;i<pieces.length;i++){
  const {el,tile,col,row}=pieces[i],f=tile.getBoundingClientRect(),stagger=(5-row)*.073+Math.abs(col-3.5)*.009,local=clamp((t-stagger)/(1-stagger),0,1),travel=smooth(local),sx=r.left+left+col*cellW+cellW/2,sy=Math.max(-view*.16,r.top+top+row*cellH+cellH/2),tx=f.width?f.left+f.width/2:box.left+box.width/2,ty=f.height?f.top+f.height/2:box.top+box.height/2;
  const alpha=smooth(clamp(local/.045,0,1)),cross=smooth(clamp((local-.08)/.32,0,1));
  const arc=Math.sin(local*Math.PI),spin=2.39996*i,reach=arc*Math.min(view*.085,innerWidth*.09);
  const release=smooth(clamp((t-.37)/.5,0,1));
  const lift=arc*Math.min(r.height*.27,view*.23);
  const aimY=lerp(view*.74,ty,release);
  const w=lerp(cellW,Math.max(f.width,cellW*.35),travel),hh=lerp(cellH,Math.max(f.height,cellH*.35),travel),bend=Math.sin(travel*Math.PI)*(i%2?1:-1)*Math.min(54,innerWidth*.065);
  el.style.width=`${cellW}px`;el.style.height=`${cellH}px`;el.style.setProperty('--crop-size',`${imageW}px ${imageH}px`);el.style.setProperty('--crop-position',`${offX-left-col*cellW}px ${offY-top-row*cellH}px`);el.style.setProperty('--portrait-opacity',String(1-cross));el.style.setProperty('--tile-opacity',String(cross));el.style.opacity=String(alpha*lerp(.9,Number(tile.style.opacity||1),travel));el.style.transform=`translate3d(${lerp(sx,tx,travel)-cellW/2+bend+reach*Math.cos(spin)}px,${lerp(sy,aimY,travel)-cellH/2-lift+reach*.45*Math.sin(spin)}px,0) rotate(${Math.sin(travel*Math.PI)*(i%2?1:-1)*18}deg) scale(${w/cellW},${hh/cellH})`;
 }
}
function request(){if(!frame)frame=requestAnimationFrame(paint)}
 const reduced=()=>document.documentElement.classList.contains('still');
function cancel(){
 if(!flight)return;
 cancelAnimationFrame(flight); flight=0; progress=null; clear();
}
function assemble(clicked=false){
 if(flight||reduced()||document.hidden||(!clicked&&(scrollY>innerHeight*.10||!['','#top','#portrait'].includes(location.hash))))return;
 const from=scrollY, to=from+sphere.getBoundingClientRect().top, begin=performance.now();
 if(to-from<innerHeight*.35)return;
 const duration=clicked?4200:6000;
 function step(now){
  if(reduced()||document.hidden){cancel();return}
  const u=clamp((now-begin)/duration,0,1);
  progress=u;
  window.scrollTo({top:lerp(from,to,smooth(clamp((u-.38)/.59,0,1))),behavior:'instant'});
  paint();
  if(u<1)flight=requestAnimationFrame(step);
  else {cancel(); if(clicked)history.pushState(null,'','#sphere')}
 }
 flight=requestAnimationFrame(step);
}
// Visual arrival must work even when the browser refuses sound.
let timer,arrived=false;
function disarm(){clearTimeout(timer);arrived=true}
function arm(){
 clearTimeout(timer);
 if(arrived||reduced()||document.hidden||!subject.naturalWidth||!['','#top','#portrait'].includes(location.hash))return;
 timer=setTimeout(()=>{
  if(arrived||document.hidden||reduced()||document.querySelector('dialog[open]')||scrollY>innerHeight*.10)return;
  disarm();assemble();
 },12000);
}
subject.addEventListener('load',arm);
document.addEventListener('visibilitychange',arm);
new MutationObserver(arm).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
addEventListener('scroll',()=>{if(scrollY>innerHeight*.10)disarm()},{passive:true});
addEventListener('keydown',e=>{if(e.key==='Tab'||e.key==='Escape')disarm()});
arm();
for(const link of document.querySelectorAll('a[href="#sphere"]')){
 link.addEventListener('click',e=>{
  if(e.defaultPrevented||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey||reduced()||sphere.getBoundingClientRect().top<innerHeight*.35)return;
  e.preventDefault();disarm();assemble(true);
 });
}
for(const type of ['wheel','pointerdown','touchstart','keydown','pagehide','hashchange'])addEventListener(type,cancel,{passive:true,capture:true});
orbit.addEventListener('focusin',()=>{cancel();clear()});
 addEventListener('hashchange',()=>{if(location.hash==='#sphere')clear();request()});
addEventListener('scroll',request,{passive:true});addEventListener('resize',request,{passive:true});motion.addEventListener('change',request);new MutationObserver(request).observe(document.documentElement,{attributes:true,attributeFilter:['class']});subject.addEventListener('load',request);request();
})();
