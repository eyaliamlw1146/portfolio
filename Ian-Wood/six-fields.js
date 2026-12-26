(()=>{
const section=document.getElementById('sphere'),orb=document.getElementById('orbit'),toggle=document.getElementById('divideWork'),hint=section.querySelector('.hint'),tiles=[...orb.querySelectorAll('.tile')];
if(tiles.length!==48||!window.sphereItems)return;
const fields=[
 ['editorial','Editorial','editorial.html'],['community','Community','community.html'],
 ['design','Design','design.html'],['business','Business','collection.html#homesource'],
 ['science','Research','research.html'],['technology','Technology','technology.html']
];
const grid=document.createElement('div');
grid.className='shelves';grid.hidden=true;orb.append(grid);
const targets=fields.map(([field,title,href])=>{
 const a=document.createElement('a');a.href=href;
 const fan=document.createElement('span');a.append(fan,document.createTextNode(title+' ↗'));grid.append(a);
 const group=tiles.filter((t,i)=>window.sphereItems[i].field===field);
 group.slice(0,3).forEach((t,i)=>{const img=t.firstChild.cloneNode();img.alt='';img.style.setProperty('--i',i-1);fan.append(img)});
 return {field,fan}
});
const quiet=()=>document.documentElement.classList.contains('still')||matchMedia('(prefers-reduced-motion: reduce)').matches;
const defaultHint=hint.textContent;
let expanded=false,done=false,timer,animations=[];
function cancel(){done=true;clearTimeout(timer)}
function change(open){
 cancel();expanded=open;
 animations.forEach(a=>a.cancel());animations=[];
 if(!open&&grid.contains(document.activeElement))toggle.focus({preventScroll:true});
 toggle.textContent=open?'Reassemble sphere':'Open six collections';
 toggle.setAttribute('aria-expanded',String(open));
 hint.textContent=open?'Choose a collection or return to the sphere.':defaultHint;
 section.classList.toggle('divided',open);
 window.dispatchEvent(new Event('fieldchange'));
 grid.hidden=!open;
 tiles.forEach(t=>t.inert=open);
 orb.classList.toggle('resting',open&&quiet());
 if(!open){if(!quiet())orb.animate([{opacity:0,transform:'scale(.7)'},{opacity:1,transform:'scale(1)'}],{duration:540});return}
 if(quiet())return;
 const b=orb.getBoundingClientRect(),size=b.width;
 const centers=targets.map(({field,fan})=>{
  const f=fan.getBoundingClientRect();
  return {field,x:f.left+f.width/2-b.left-size/2,y:f.top+f.height/2-b.top-b.height/2}
 });
 tiles.forEach((t,i)=>{
  const {x,y}=centers.find(c=>c.field===window.sphereItems[i].field);
  const theta=i*2.4,r=size*(.38+.17*(i%5)/4);
  const pose=(x,y,a,k)=>'translate(-50%,-50%) translate('+x+'px,'+y+'px) rotate('+a+'deg) scale('+k+')';
  animations.push(t.animate([
    {transform:t.style.transform,opacity:Number(t.style.opacity)},
    {transform:pose(r*Math.cos(theta),r*Math.sin(theta),35*Math.sin(theta),.85),opacity:.98,offset:.4},
    {transform:pose(x,y,(i%3-1)*11,.68),opacity:0}
  ],{duration:1150+(i%6)*40,fill:'forwards',easing:'cubic-bezier(.4,0,.2,1)'}))
 });
 Promise.all(animations.map(a=>a.finished)).then(()=>{if(expanded)orb.classList.add('resting')},()=>{});
 animations.push(grid.animate([{opacity:0,transform:'scale(.92)'},{opacity:1,transform:'scale(1)'}],{delay:760,duration:620,fill:'backwards'}));
}
toggle.hidden=false;toggle.onclick=()=>change(!expanded);
section.addEventListener('keydown',e=>{cancel();if(expanded&&e.key==='Escape')change(false)},true);
section.addEventListener('pointerdown',cancel,true);
section.addEventListener('focusin',cancel);
grid.addEventListener('keydown',e=>{if(e.key!=='Escape')e.stopPropagation()});
grid.addEventListener('pointerdown',e=>e.stopPropagation());
new IntersectionObserver(([e])=>{
 clearTimeout(timer);
 if(!done&&e.intersectionRatio>=.65&&!quiet())timer=setTimeout(()=>{
  if(!done&&!quiet()&&!document.hidden&&!orb.classList.contains('assembling')&&!section.contains(document.activeElement))change(true)
 },7100)
},{threshold:[0,.65]}).observe(orb);
new MutationObserver(()=>{if(quiet()){cancel();if(expanded)orb.classList.add("resting");animations.forEach(a=>a.cancel())}}).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
})();