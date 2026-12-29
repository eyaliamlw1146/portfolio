(()=>{
'use strict';
const portrait=document.getElementById('portrait'),sphere=document.getElementById('sphere'),subject=document.querySelector('#scene .subject img'),orbit=document.getElementById('orbit'),tiles=[...orbit.querySelectorAll('.tile')],motion=matchMedia('(prefers-reduced-motion: reduce)');
if(!portrait||!sphere||!subject||!orbit||tiles.length!==48)return;
const overlay=document.createElement('div');overlay.id='portrait-transfer';overlay.setAttribute('aria-hidden','true');document.body.append(overlay);
let pieces=[],bounds=null,layout=null,lastMaskEdge=null;
function docRect(el,y){const r=el.getBoundingClientRect();return {left:r.left,top:r.top+y,width:r.width,height:r.height}}
function measureBounds(){
 const y=window.scrollY,view=innerHeight,portraitRect=docRect(portrait,y),sphereRect=docRect(sphere,y),box=docRect(orbit,y);
 const start=portraitRect.top+portraitRect.height*.12,end=Math.min(box.top-view*.20,sphereRect.top),span=Math.max(view*.45,end-start);
 bounds={view,portraitRect,sphereRect,box,start,end,span};
}
function prepare(){
 if(!pieces.length){
  const frag=document.createDocumentFragment();
  pieces=tiles.map((tile,i)=>{
   const el=document.createElement('div'),portraitLayer=document.createElement('span'),img=new Image(),source=tile.querySelector('img');
   el.className='arrival-shard';portraitLayer.className='shard-portrait';
   img.alt='';img.decoding='async';img.src=source.currentSrc||source.getAttribute('src')||source.dataset.src;
   el.append(portraitLayer,img);frag.append(el);
   return {el,portraitLayer,img,tile,col:i%8,row:Math.floor(i/8),pOp:'1',tOp:'0',sOp:''};
  });
  overlay.append(frag);
 }
 if(!bounds)measureBounds();
 const orbitAngle=orbit._sphereAngle;
 if(layout&&layout.orbitAngle===orbitAngle)return;
 const y=window.scrollY;
 if(layout){
  layout.frames=tiles.map(t=>docRect(t,y));
  layout.orbitAngle=orbitAngle;
  return;
 }
 const {view,portraitRect,sphereRect,box}=bounds,r=docRect(subject,y),ratio=Math.max(r.width/subject.naturalWidth,r.height/subject.naturalHeight),imageW=subject.naturalWidth*ratio,imageH=subject.naturalHeight*ratio,position=getComputedStyle(subject).objectPosition.split(' '),percent=(x,f)=>x?.endsWith('%')?parseFloat(x)/100:f,offX=(r.width-imageW)*percent(position[0],.5),offY=(r.height-imageH)*percent(position[1],.5),left=r.width*(innerWidth<650?.04:.38),top=r.height*.70,cellW=(r.width-left)/8,cellH=(r.height-top)/6;
 const frames=tiles.map(t=>docRect(t,y));
 layout={view,portraitRect,sphereRect,box,r,imageW,imageH,offX,offY,left,top,cellW,cellH,frames,orbitAngle};
 overlay.style.setProperty('--portrait-image',`url("${subject.currentSrc||subject.src}")`);
 const cropSize=`${imageW}px ${imageH}px`;
 for(const {el,portraitLayer,col,row} of pieces){
  el.style.width=`${cellW}px`;el.style.height=`${cellH}px`;
  portraitLayer.style.backgroundSize=cropSize;
  portraitLayer.style.backgroundPosition=`${offX-left-col*cellW}px ${offY-top-row*cellH}px`;
 }
}
let flight=0,progress=null,frame=0,active=false;const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t,smooth=t=>t*t*(3-2*t);
function deactivate(){if(!active)return;subject.parentElement.style.removeProperty('mask-image');lastMaskEdge=null;overlay.classList.remove('active');orbit.classList.remove('assembling');active=false}
function invalidate(){bounds=null;layout=null}
function paint(){
 frame=0;
 if(document.documentElement.classList.contains('still')||!subject.complete||!subject.naturalWidth){deactivate();return}
 const scroll=window.scrollY;
 if(progress===null){
  if(orbit.contains(document.activeElement)){deactivate();return}
  if(!bounds)measureBounds();
  if(scroll<=bounds.start||scroll>=bounds.sphereRect.top-2){deactivate();return}
  const tScroll=clamp((scroll-bounds.start)/bounds.span,0,1);
  if(tScroll<=0||tScroll>=.998){deactivate();return}
 }
 prepare();
 const {view,r,box,left,top,cellW,cellH,frames}=layout;
 const t=progress??clamp((scroll-bounds.start)/bounds.span,0,1);
 if(t<=0||t>=.998){deactivate();return}
 if(!active){active=true;overlay.classList.add('active');orbit.classList.add('assembling')}
 // The six rows lift off the jacket from the bottom up. The face scrolls away intact.
 const edge=Math.round((104-34*clamp((t-.015)/.44,0,1))*100)/100;
 if(edge!==lastMaskEdge){
  lastMaskEdge=edge;
  subject.parentElement.style.maskImage='linear-gradient(black '+(edge-3)+'%,transparent '+(edge+3)+'%)';
 }
 for(let i=0;i<pieces.length;i++){
  const p=pieces[i],{el,portraitLayer,img,tile,col,row}=p,f=frames[i],stagger=(5-row)*.073+Math.abs(col-3.5)*.009,local=clamp((t-stagger)/(1-stagger),0,1),travel=smooth(local),sx=r.left+left+col*cellW+cellW/2,sy=Math.max(-view*.16,r.top-scroll+top+row*cellH+cellH/2),tx=f.width?f.left+f.width/2:box.left+box.width/2,ty=(f.height?f.top+f.height/2:box.top+box.height/2)-scroll;
  const alpha=smooth(clamp(local/.045,0,1)),cross=smooth(clamp((local-.08)/.32,0,1));
  const arc=Math.sin(local*Math.PI),spin=2.39996*i,reach=arc*Math.min(view*.085,innerWidth*.09);
  const release=smooth(clamp((t-.37)/.5,0,1));
  const lift=arc*Math.min(r.height*.27,view*.23);
  const aimY=lerp(view*.74,ty,release);
  const w=lerp(cellW,Math.max(f.width,cellW*.35),travel),hh=lerp(cellH,Math.max(f.height,cellH*.35),travel),bend=Math.sin(travel*Math.PI)*(i%2?1:-1)*Math.min(54,innerWidth*.065);
  const pOp=cross<=0?'1':cross>=1?'0':(1-cross).toFixed(3);
  if(pOp!==p.pOp){p.pOp=pOp;portraitLayer.style.opacity=pOp}
  const tOp=cross<=0?'0':cross>=1?'1':cross.toFixed(3);
  if(tOp!==p.tOp){p.tOp=tOp;img.style.opacity=tOp}
  const sOp=(alpha*lerp(.9,Number(tile.style.opacity||1),travel)).toFixed(3);
  if(sOp!==p.sOp){p.sOp=sOp;el.style.opacity=sOp}
  el.style.transform=`translate3d(${lerp(sx,tx,travel)-cellW/2+bend+reach*Math.cos(spin)}px,${lerp(sy,aimY,travel)-cellH/2-lift+reach*.45*Math.sin(spin)}px,0) rotate(${Math.sin(travel*Math.PI)*(i%2?1:-1)*18}deg) scale(${w/cellW},${hh/cellH})`;
 }
}
function request(){if(!frame&&!flight)frame=requestAnimationFrame(paint)}
 const reduced=()=>document.documentElement.classList.contains('still');
function cancel(){
 if(!flight)return;
 cancelAnimationFrame(flight); flight=0; progress=null; deactivate();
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
// A visitor controls the transition; never scroll the page on a timer.
function disarm(){}
for(const link of document.querySelectorAll('a[href="#sphere"]')){
 link.addEventListener('click',e=>{
  if(e.defaultPrevented||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey||reduced()||sphere.getBoundingClientRect().top<innerHeight*.35)return;
  e.preventDefault();disarm();assemble(true);
 });
}
for(const type of ['wheel','pointerdown','touchstart','keydown','pagehide','hashchange'])addEventListener(type,cancel,{passive:true,capture:true});
orbit.addEventListener('focusin',()=>{cancel();deactivate()});
 addEventListener('hashchange',()=>{if(location.hash==='#sphere')deactivate();request()});
addEventListener('scroll',request,{passive:true});addEventListener('resize',()=>{invalidate();request()},{passive:true});motion.addEventListener('change',request);new MutationObserver(request).observe(document.documentElement,{attributes:true,attributeFilter:['class']});subject.addEventListener('load',()=>{invalidate();request()});request();
})();
