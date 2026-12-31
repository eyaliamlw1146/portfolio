(()=>{
const $=id=>document.getElementById(id),orb=$('orbit'),items=window.sphereItems,tiles=[],tau=2*Math.PI;
let angle=0,speed=0,goal=null,drag=null,hover=-1,selected=-1,paused=false,visible=false,last=0,frame=0,block=false;
let orbWidth=0,orbR=0,hotIndex=-1,litIndex=-1,lastAngle=NaN,lastR=NaN,lastFront=0;
const still=()=>document.documentElement.classList.contains('still');
function measureOrbit(){
 const w=orb.clientWidth||orb.getBoundingClientRect().width;
 if(w>0&&w!==orbWidth){orbWidth=w;orbR=w*.43}
}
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
  tiles.push({el,a:tau*(k+(row%2)*.45)/count,y:Math.sin(lat),r:Math.cos(lat),z:0,zIndex:'',opacity:'',pointerEvents:''});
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
 const R=orbR;
 if(!R)return;
 const geomChanged=angle!==lastAngle||R!==lastR;
 let best=-2,front=lastFront,nextHot=-1,nextLit=-1;
 for(let i=0;i<tiles.length;i++){
  const tile=tiles[i],{el,a,y,r}=tile;
  let z=tile.z;
  if(geomChanged){
   const x=Math.sin(a+angle)*r;
   z=Math.cos(a+angle)*r;
   tile.z=z;
   const u=x*.983+y*.18,v=y*.983-x*.18;
   if(z>best){front=i;best=z}
   const size=.81+z*.34;
   el.style.transform='translate(-50%,-50%) translate3d('+u*R+'px,'+v*R+'px,0) perspective(550px) rotateY('+(-x*46)+'deg) rotateX('+(y*32)+'deg) scale('+size+')';
  }
  const hot=hover===i||(paused&&selected===i&&!drag&&goal===null);
  const lit=i===selected&&!hot&&!drag&&hover<0;
  if(hot)nextHot=i;
  if(lit)nextLit=i;
  const zIndex=String(hot?300:Math.round(110+z*100));
  if(zIndex!==tile.zIndex){tile.zIndex=zIndex;el.style.zIndex=zIndex}
  const opacity=(hot?1:Math.min(1,.53+z*.74)).toFixed(2);
  if(opacity!==tile.opacity){tile.opacity=opacity;el.style.opacity=opacity}
  const pointerEvents=z<-.03?'none':'auto';
  if(pointerEvents!==tile.pointerEvents){tile.pointerEvents=pointerEvents;el.style.pointerEvents=pointerEvents}
 }
 if(geomChanged){lastAngle=angle;lastR=R;lastFront=front;orb._sphereAngle=angle}
 if(nextHot!==hotIndex){
  if(hotIndex>=0)tiles[hotIndex].el.classList.remove('hot');
  if(nextHot>=0)tiles[nextHot].el.classList.add('hot');
  hotIndex=nextHot;
 }
 if(nextLit!==litIndex){
  if(litIndex>=0)tiles[litIndex].el.classList.remove('lit');
  if(nextLit>=0)tiles[nextLit].el.classList.add('lit');
  litIndex=nextLit;
 }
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
 if(!orbWidth)return;
 block=true;hover=-1;orb.setPointerCapture(e.pointerId);
 const step=dx*3/orbWidth;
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
if(typeof ResizeObserver!=='undefined'){
 new ResizeObserver(entries=>{
  const w=entries[0]?.contentRect?.width;
  if(w>0&&w!==orbWidth){orbWidth=w;orbR=w*.43;wake()}
 }).observe(orb);
}
new IntersectionObserver(([e])=>{visible=e.isIntersecting;if(visible){if(!orbWidth)measureOrbit();loadTiles();wake()}}).observe(orb);
new MutationObserver(()=>{if(!orb.classList.contains('assembling'))wake()}).observe(orb,{attributes:true,attributeFilter:['class']});
addEventListener('resize',()=>{measureOrbit();wake()},{passive:true});sync();
const form=$('quick'),input=form.querySelector('input');
let dialog=null,dialogPromise=null,askToken=0;
function ensureDialogue(){
 if(dialog)return Promise.resolve(dialog);
 if(typeof IanDialogue!=='undefined'){dialog=IanDialogue.create();return Promise.resolve(dialog)}
 if(!dialogPromise){
  const load=window.iwLoadScript;
  const loadKnowledge=window.iwLoadKnowledge||(()=>typeof portfolioFacts!=='undefined'?Promise.resolve():load('knowledge.js?v=qa2'));
  dialogPromise=(async()=>{
   await loadKnowledge();
   if(typeof IanSearch==='undefined')await load('retrieve.js?v=qa2');
   if(typeof IanDialogue==='undefined')await load('dialogue.js?v=qa2');
   dialog=IanDialogue.create();
   return dialog;
  })().catch(err=>{dialogPromise=null;throw err});
 }
 return dialogPromise;
}
async function ask(q){
 if(!q.trim())return;
 const token=++askToken,out=$('response');
 if(!dialog)out.textContent='Loading conversation…';
 let d;
 try{d=await ensureDialogue()}catch{if(token===askToken)out.textContent='Unable to load the conversation index right now. Please try your question again.';return}
 if(token!==askToken)return;
 const result=d.compose(q);
 const fact=result.items[0]?.id;
 const topic=!fact?'other':Object.entries({
  experience:'career portland urban homes amazon traders intern missions clients',
  education:'school',skills:'skills skillsDirectory finance scheduling',
  community:'community dei cbf meals market',research:'science mars lab',
  design:'design cards brochures poster film',writing:'mag write book communications',
  technology:'tech web systems hardware',leadership:'style annual lumen'
 }).find(([,ids])=>ids.split(' ').includes(fact))?.[0]||'matched';
 window.dispatchEvent(new CustomEvent('iw-answer',{detail:topic}));
 out.textContent=result.text;
 const seen=new Set();
 const links=(result.items.length?result.items:[IanSearch.byId.contact]).filter(entry=>entry&&entry.url&&!seen.has(entry.url)&&seen.add(entry.url)).slice(0,2);
 for(const entry of links){
  const a=document.createElement('a'),item=items.find(i=>i.url===entry.url&&i.url.includes('#'))||items.find(i=>entry.url==='discourse.html'&&i.url.startsWith('discourse.html#'));
  if(item){const img=new Image();img.src=item.src;img.alt='';a.append(img)}
  a.href=entry.url;
  if(/^https?:\/\//i.test(entry.url)){a.target='_blank';a.rel='noopener noreferrer'}
  a.append(entry.title+' ↗');out.append(a)
 }
 input.value='';input.placeholder='Ask a follow-up…';
 out.scrollIntoView({block:'nearest'})
}
input.addEventListener('focus',()=>{if(!dialog)ensureDialogue().catch(()=>{})});
form.onsubmit=e=>{e.preventDefault();ask(input.value)};
$('ideas').onclick=e=>{if(e.target.matches('button'))ask(e.target.textContent)};
for(const id of ['original','voice'])$(id).addEventListener('play',()=>$(id==='voice'?'original':'voice').pause());
})();
