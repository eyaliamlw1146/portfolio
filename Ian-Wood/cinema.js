(()=>{
const $=id=>document.getElementById(id),orb=$('orbit'),items=window.sphereItems,tiles=[],tau=2*Math.PI;
let angle=0,speed=0,goal=null,drag=null,hover=-1,selected=-1,paused=false,visible=false,last=0,frame=0,block=false;
const still=()=>document.documentElement.classList.contains('still');
function select(i){
 if(i===selected)return;
 if(selected>=0)tiles[selected].el.tabIndex=-1;
 selected=i;tiles[i].el.tabIndex=0;
 $('pick').textContent=items[i].title;
 $('pick').href=items[i].url;
 $('serial').textContent=String(i+1).padStart(2,'0')+' / '+items.length;
}
function wake(){if(visible&&!frame&&!orb.classList.contains('assembling'))frame=requestAnimationFrame(draw)}
function loadTiles(){for(const {el} of tiles){const img=el.querySelector('img');if(!img.getAttribute('src'))img.src=img.dataset.src}}
function pause(value){
 paused=value;
 $('freeze').textContent=value?'▶':'Ⅱ';
 $('freeze').setAttribute('aria-label',value?'Resume rotation':'Pause rotation');$('freeze').setAttribute('aria-pressed',String(value));
 wake()
}
function choose(i){
 i=(i+items.length)%items.length;
 hover=-1;speed=0;pause(true);select(i);
 goal=angle+Math.atan2(-Math.sin(tiles[i].a+angle),Math.cos(tiles[i].a+angle));
 wake()
}
for(const [row,count] of [5,8,11,11,8,5].entries()){
 const lat=(row-2.5)*.433;
 for(let k=0;k<count;k++){
  const i=tiles.length,item=items[i],el=document.createElement('a'),img=new Image();
  img.dataset.src=item.src;img.loading='lazy';img.decoding='async';img.alt=item.title;el.href=item.url;el.className='tile';el.draggable=false;el.tabIndex=-1;
  el.append(img);orb.append(el);
  tiles.push({el,a:tau*(k+(row%2)*.45)/count,y:Math.sin(lat),r:Math.cos(lat)});
  el.onpointerenter=e=>{if(e.pointerType==='mouse'&&!drag&&goal===null){hover=i;speed=0;select(i);wake()}};
  el.onpointerleave=()=>{if(hover===i){hover=-1;wake()}};
  el.onfocus=()=>{if(el.matches(':focus-visible'))choose(i)};
  el.onclick=e=>{if(block)e.preventDefault()};
 }
}
function draw(now){
 frame=0;if(!visible||orb.classList.contains('assembling'))return;
 const dt=Math.min(45,now-last);last=now;
 if(goal!==null){
  angle+=(goal-angle)*(1-Math.exp(-dt/95));
  if(still()||Math.abs(goal-angle)<.001){angle=goal;goal=null}
 }else if(!drag&&hover<0&&!still()){
  angle+=dt*(speed+(paused?0:.000085));speed*=Math.exp(-dt/320);
 }
 const box=orb.getBoundingClientRect(),R=box.width*.43;

 let best=-2,front=0;
 tiles.forEach(({el,a,y,r},i)=>{
  const x=Math.sin(a+angle)*r,z=Math.cos(a+angle)*r;
  const u=x*.983+y*.18,v=y*.983-x*.18;
  if(z>best){front=i;best=z}
  const hot=hover===i||(paused&&selected===i&&!drag&&goal===null);
  const size=.81+z*.34,space=R;
  el.classList.toggle('hot',hot);
  el.classList.toggle('lit',i===selected&&!hot&&!drag&&hover<0);
  el.style.transform='translate(-50%,-50%) translate3d('+u*space+'px,'+v*space+'px,0) perspective(550px) rotateY('+(-x*46)+'deg) rotateX('+(y*32)+'deg) scale('+size+')';
  el.style.zIndex=hot?300:Math.round(110+z*100);
  el.style.opacity=hot?1:Math.min(1,.53+z*.74);
  el.style.pointerEvents=z<-.03?'none':'auto';
 });
 if(hover<0&&goal===null&&(!paused||drag||Math.abs(speed)>.00001||selected<0))select(front);
 if(goal!==null||(!still()&&!drag&&hover<0&&(!paused||Math.abs(speed)>.00001)))wake()
}
orb.onpointerdown=e=>{
 if(e.button!==0||!e.isPrimary)return;
 block=false;goal=null;speed=0;drag={x:e.clientX,t:e.timeStamp,id:e.pointerId};
};
orb.onpointermove=e=>{
 if(!drag||e.pointerId!==drag.id)return;
 const dx=e.clientX-drag.x;
 if(!block&&Math.abs(dx)<5)return;
 block=true;hover=-1;orb.setPointerCapture(e.pointerId);
 const step=dx*3/orb.clientWidth;
 speed=still()||paused?0:Math.max(-.006,Math.min(.006,step/Math.max(12,e.timeStamp-drag.t)));
 angle+=step;drag.x=e.clientX;drag.t=e.timeStamp;wake()
};
function end(e){if(drag&&e.pointerId===drag.id){if(e.timeStamp-drag.t>90)speed=0;if(block&&selected>=0){tiles[selected].el.tabIndex=-1;selected=-1;}drag=null;wake();setTimeout(()=>block=false,200)}}
addEventListener('pointerup',end);addEventListener('pointercancel',end);
$('prevWork').onclick=()=>choose(selected-1);
$('nextWork').onclick=()=>choose(selected+1);
$('freeze').onclick=()=>{speed=0;if(still())$('motion').click();pause(!paused)};
$('sphere').onkeydown=e=>{
 if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
 e.preventDefault();choose(selected+(e.key==='ArrowLeft'?-1:1));
 if(orb.contains(e.target))tiles[selected].el.focus({preventScroll:true})
};
function sync(){pause(still());speed=0;wake()}
new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
select(13);
new IntersectionObserver(([e])=>{visible=e.isIntersecting;if(visible){loadTiles();wake()}}).observe(orb);
new MutationObserver(()=>{if(!orb.classList.contains('assembling'))wake()}).observe(orb,{attributes:true,attributeFilter:['class']});
addEventListener('resize',wake);addEventListener('scroll',wake,{passive:true});sync();
const dialog=IanDialogue.create(),form=$('quick'),input=form.querySelector('input');
function ask(q){
 if(!q.trim())return;
 const result=dialog.compose(q),out=$('response');
 out.textContent=result.text;
 for(const entry of result.items.slice(0,2)){
  if(!entry.url||Array.from(out.children).some(a=>a.getAttribute('href')===entry.url))continue;
  const a=document.createElement('a'),item=items.find(i=>i.url===entry.url&&i.url.includes('#'))||items.find(i=>entry.url==='discourse.html'&&i.url.startsWith('discourse.html#'));
  if(item){const img=new Image();img.src=item.src;img.alt='';a.append(img)}
  a.href=entry.url;a.append(entry.title+' ↗');out.append(a)
 }
 input.value='';input.placeholder='Ask a follow-up…';
 out.scrollIntoView({block:'nearest'})
}
form.onsubmit=e=>{e.preventDefault();ask(input.value)};
$('ideas').onclick=e=>{if(e.target.matches('button'))ask(e.target.textContent)};
for(const id of ['original','voice'])$(id).addEventListener('play',()=>$(id==='voice'?'original':'voice').pause());
})();
