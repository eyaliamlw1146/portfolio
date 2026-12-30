(()=>{
const pieces=["media/mar18.jpg", "media/apr18.jpg", "media/jan18.jpg", "media/aug17.jpg", "media/kob-interview.webp", "media/savories-sweets.png", "../media/collections/446435bda565995d/thumb.jpg", "../media/collections/b427808cf71d7655/thumb.jpg", "../media/collections/b3eff5710a80f62a/thumb.jpg", "../media/collections/9fc611de07a67c28/thumb.jpg", "media/dei-2018-thumb.png", "../media/collections/2d2171df9a44ae81/thumb.jpg", "../media/collections/ac5b94e01bcaf8b1/thumb.jpg", "../media/collections/b8e49dd6182f7dba/thumb.jpg", "../media/collections/df3f0895f79989a8/thumb.jpg", "../media/collections/7fc215da601c4ff1/thumb.jpg", "../media/collections/654eb0b17db7ab96/thumb.jpg", "../media/collections/8f1fca24e6ca2aef/thumb.jpg", "../media/collections/f8d4eede8dadf1c5/thumb.jpg", "../media/collections/633e814e38d5d20a/thumb.jpg", "../media/collections/801858f3ad1ba161/thumb.jpg", "../media/collections/ca86b36dfeb93ced/thumb.jpg", "../media/collections/eafe10054e5014cb/thumb.jpg", "../media/collections/a2c990941563ebf7/thumb.jpg", "../media/collections/1c85fd14e7aebabf/thumb.jpg", "../media/collections/e2e80316a5747bc7/thumb.jpg", "../media/collections/81f282dbf715b24c/thumb.jpg", "../media/collections/1a3cae51d18596b3/thumb.jpg", "../media/collections/442460e00fbc6d07/thumb.jpg", "../media/collections/a9f51a53beea3bc1/thumb.jpg", "../media/collections/976db8e0132aa7f4/thumb.jpg", "../media/collections/8b2cd4ec7569ee2f/thumb.jpg", "../media/collections/7b327be5ff1ab872/thumb.jpg", "../media/collections/add166c07991d3f3/thumb.jpg", "../media/collections/852f98dab0a3942e/thumb.jpg", "../media/collections/21397291c5dfd46a/thumb.jpg", "../media/collections/2c8e54407e270a64/thumb.jpg", "../media/collections/b12e50fdadd338c4/thumb.jpg", "../media/collections/22fff848585444b1/thumb.jpg", "../media/collections/a965e19ae75f2695/thumb.jpg", "../media/collections/6e8ae89493fe06aa/thumb.jpg", "../media/collections/a3d2111d6d59c25c/thumb.jpg", "../media/collections/6df7f7db0af4c96b/thumb.jpg", "../media/collections/548049132e40585b/thumb.jpg", "../media/collections/b905349d8dfa72fa/thumb.jpg", "../media/collections/31ae9477046120e9/thumb.jpg", "../media/collections/151e3596bf44be91/thumb.jpg", "../media/collections/1e6b74a29390be3d/thumb.jpg", "../media/collections/cc77ece99e32717f/thumb.jpg", "../media/collections/af5c56188eaeb426/thumb.jpg", "../media/collections/277681d796740ac8/thumb.jpg", "../media/collections/2ec2dded318ec128/thumb.jpg", "../media/collections/105a94065bf2f40f/thumb.jpg", "../media/collections/d15e70365e3f5388/thumb.jpg", "../media/collections/ec557d5f36fc83da/thumb.jpg", "../media/collections/65a9840fcb5e4c14/thumb.jpg", "../media/collections/5133ab0681418bc4/thumb.jpg", "../media/collections/a3f9ab48fd06ea76/thumb.jpg", "../media/collections/4308b6a315f941ae/thumb.jpg", "../media/collections/5370e006ee72aa99/thumb.jpg", "../media/collections/9c9c8d392bee9de3/thumb.jpg", "../media/collections/49018e30a4dab8c0/thumb.jpg", "../media/collections/3e6dbbff720f1faa/thumb.jpg", "../media/collections/6035e485c003350e/thumb.jpg", "../media/collections/dc743faa50fac421/thumb.jpg", "../media/collections/a24e149e079d846b/thumb.jpg", "../media/collections/6810e695474f0266/thumb.jpg", "../media/collections/2fa37b6ad2eebea4/thumb.jpg", "../media/collections/a1840cf97d869ac3/thumb.jpg", "../media/collections/9d4870eaea5c3219/thumb.jpg", "../media/collections/dab9c884868f54cd/thumb.jpg", "../media/collections/24b6bcd292e277f2/thumb.jpg", "../media/collections/191d69878a31450d/thumb.jpg", "../media/collections/02a9ad063e6cf032/thumb.jpg", "../media/collections/4ec0d9ab3ae0abae/thumb.jpg", "../media/collections/b838febc231aa85f/thumb.jpg", "../media/collections/39e821935af33b45/thumb.jpg", "../media/collections/91d2751d5c96eaf0/thumb.jpg", "../media/collections/f595d3745ea5582b/thumb.jpg", "../media/collections/4d8699037047ec2c/thumb.jpg", "../media/collections/761dbcd1abf85853/thumb.jpg", "../media/collections/68329ba169f1f5bb/thumb.jpg", "../media/collections/99a5c0eaa455b6aa/thumb.jpg", "../media/collections/770e3540334abbc2/thumb.jpg"];
const $=s=>document.querySelector(s), world=$('#world'), sky=$('#sky'), chapters=$('#chapters'), mode=$('#mode'), spin=$('#spin'), hint=$('#hint'), title=$('#caption h2'), audio=$('#landing-welcome'), reduce=matchMedia('(prefers-reduced-motion: reduce)'), pageMotionPaused=()=>reduce.matches||document.documentElement.classList.contains('iw-motion-paused');
const links=[...document.querySelectorAll('.work-link')];
const art=[pieces[1], 'media/savories-sweets.png','../media/collections/151e3596bf44be91/001.jpg',null,null,pieces[4]];
function drawing(planet){
 let lines='';
 for(let i=0;i<17;i++){
 const t=i*.36,x=210+82*Math.sin(t),y=87+68*Math.cos(t);
 lines+=planet?'<ellipse cx="201" cy="80" rx="'+(25+i*6)+'" ry="'+(17+i*1.1)+'" transform="rotate('+(i*4-60)+' 201 80)" fill="none" stroke="currentColor" opacity=".7"/>':'<path d="M'+x+' '+y+'L'+(210+92*Math.sin(t*4))+' '+(87+60*Math.cos(t*3))+'" stroke="currentColor" opacity=".65"/><circle cx="'+x+'" cy="'+y+'" r="3" fill="currentColor"/>';
 }
 return '<svg aria-hidden="true" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice">'+lines+'</svg>'
}
links.forEach((link,i)=>{
 const a=document.createElement('a');a.href=link.href+'?gallery=1';
 if(art[i])a.style.setProperty('--art','url("'+art[i]+'")');
 else a.innerHTML=drawing(i===3);
 let label=link.querySelector('strong').textContent;
 a.insertAdjacentHTML('beforeend','<span><span class="num" aria-hidden="true">0'+(i+1)+'　↗</span><strong></strong></span>');
 a.querySelector('strong').textContent=label;chapters.append(a);
 a.onclick=e=>{
 if(pageMotionPaused()||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
 e.preventDefault();const b=a.getBoundingClientRect();
 a.style.animationPlayState='paused';const anim=a.animate([{transform:getComputedStyle(a).transform},{transform:'translate('+(innerWidth/2-b.left-b.width/2)+'px,'+(innerHeight/2-b.top-b.height/2)+'px) scale('+Math.max(innerWidth/b.width,innerHeight/b.height)+')',opacity:.15}],{duration:430,easing:'ease-in',fill:'forwards'});
 a.style.zIndex=5;anim.finished.then(()=>location.assign(a.href)).catch(()=>{});
 };
});
window.addEventListener('pageshow',()=>{for(const a of chapters.children){a.getAnimations().filter(x=>!x.animationName).forEach(x=>x.cancel());a.style.zIndex='';a.style.animationPlayState=''}});
let scene='portrait',auto=false,manual=false,paused=false,angle=0,drag=null,raf=0,last=0,started=0,split=0,tiles=[],radius=0,skyHeight=0,needsSetup=false;
const clamp=t=>Math.max(0,Math.min(t,1)), ease=t=>t*t*(3-2*t);
function setup(){
 if(!tiles.length){
 const n=78,frag=document.createDocumentFragment();
 for(let i=0;i<n;i++){
 const y=1-2*(i+.5)/n;
 const img=new Image();img.alt='';img.src=pieces[(i*31)%pieces.length];frag.append(img);
 tiles.push({img,y,r:Math.sqrt(1-y*y),a:i*2.399963,ix:i%6});
 }
 sky.append(frag);
 }
 skyHeight=sky.clientHeight;
 const nextRadius=Math.min(skyHeight*.415,innerWidth*.39,420);
 if(nextRadius!==radius){
 radius=nextRadius;
 const w=radius*.30+'px',h=radius*.375+'px';
 for(const {img} of tiles){img.style.width=w;img.style.height=h}
 }
}
function tick(now){
 raf=0;
 if(scene!=='sphere'){needsSetup=false;return}
 if(needsSetup){needsSetup=false;setup()}
 draw(now);
}
function schedule(resize=false){
 if(resize)needsSetup=true;
 if(!raf&&scene==='sphere')raf=requestAnimationFrame(tick);
}
function draw(now){
 if(scene!=='sphere')return;
 const dt=Math.min(.05,(now-last)/1000);last=now;
 const stopped=paused||pageMotionPaused();
 if(!stopped&&!drag)angle+=dt*.16;
 const elapsed=pageMotionPaused()?9:(now-started)/1000;
 const breakTime=split?(now-split)/1000:0;
 const cols=innerWidth<=700?2:3,offset=innerWidth<=700?0:innerWidth*.195,height=skyHeight||(skyHeight=sky.clientHeight);
 for(let i=0;i<tiles.length;i++){
 const {img,r,y,a,ix}=tiles[i],theta=a+angle,z=r*Math.cos(theta);
 let t=ease(clamp((elapsed-(i%13)*.07)/1.85)),u=ease(clamp((breakTime-(i%7)*.035)/.88));
 let x=radius*r*Math.sin(theta),v=y*radius;
 x=x*t+(1-t)*(offset+Math.sin(a)*radius*.21)+Math.sin(t*Math.PI)*radius*.49*Math.cos(a);
 v=v*t+(1-t)*radius*(y*.21-.25)+Math.sin(t*Math.PI)*radius*.55*Math.sin(a);
 x+=( ((ix%cols+.5)/cols-.5)*innerWidth*.88-x)*u;
 v+=(((Math.floor(ix/cols)+.5)/(6/cols)-.5)*height-v)*u;
 img.style.transform='translate(-50%,-50%) translate3d('+x+'px,'+v+'px,'+(radius*z*t*(1-u))+'px) rotateY('+(Math.atan2(Math.sin(theta),Math.abs(Math.cos(theta)))*.58*t*(1-u))+'rad) rotateX('+(-y*.85*t)+'rad) rotateZ('+((1-t)*a*.17)+'rad) scale('+(.12+.88*t+u*.5)+')';
 img.style.zIndex=String(Math.round(100+z*90));
 img.style.opacity=clamp(t*4)*(.19+.81*clamp((z+.15)*2))*(1-u*.93);
 }
 if(breakTime>1.11){collections();return}
 if(elapsed<2.9||split||(!stopped&&!drag))raf=requestAnimationFrame(tick);
}
function redraw(){cancelAnimationFrame(raf);raf=0;if(needsSetup){needsSetup=false;setup()}draw(performance.now())}
const outside=new Map();let returnFocus;
function isolate(){if(outside.size)return;returnFocus=document.activeElement;let el=world;while(el&&el!==document.body){for(const sibling of el.parentElement.children){if(sibling===el||['SCRIPT','STYLE','LINK'].includes(sibling.tagName))continue;outside.set(sibling,sibling.inert);sibling.inert=true}el=el.parentElement}}
function restoreOutside(){for(const [el,value] of outside)el.inert=value;outside.clear()}
function stage(name){
 scene=name;world.hidden=false;isolate();document.body.classList.add('inside');
 $('.hero-copy').inert=$('.hero-actions').inert=true;
 sky.hidden=spin.hidden=hint.hidden=$('#rotate-left').hidden=$('#rotate-right').hidden=name!=='sphere';chapters.hidden=name!=='collections';
 title.textContent=name==='sphere'?'The pieces that make me tick':'Six collections';
 mode.textContent=name==='sphere'?'Collections':'Sphere';
}
function sphere(){
 stage('sphere');split=0;paused=pageMotionPaused();spin.hidden=false;
 spin.textContent=paused?'Start rotation':'Pause rotation';spin.setAttribute('aria-pressed',String(paused));started=last=performance.now();setup();redraw();
}
function collections(){
 cancelAnimationFrame(raf);raf=0;needsSetup=false;stage('collections');if(document.activeElement===mode||document.activeElement===spin)chapters.firstElementChild.focus({preventScroll:true});split=0;drag=null;
 if(!pageMotionPaused())[...chapters.children].forEach((a,i)=>a.animate([{opacity:0,translate:'0 18px',scale:.83},{opacity:1,translate:'0 0',scale:1}],{duration:660,delay:i*65,fill:'backwards',easing:'cubic-bezier(.2,.75,.2,1)'}))
}
function divide(){if(pageMotionPaused())return collections();if(!split){split=performance.now();redraw()}}
function choose(){manual=true;auto=false}
function reset(){
 cancelAnimationFrame(raf);raf=0;needsSetup=false;scene='portrait';auto=manual=false;split=0;drag=null;
 world.hidden=true;restoreOutside();document.body.classList.remove('inside');$('.hero-copy').inert=$('.hero-actions').inert=false;
 window.resetWelcome?.();scrollTo(0,0);
}
function navigate(name){history.replaceState(null,'','#'+name)}
function enterCircle(e){
 e?.preventDefault();choose();scrollTo({top:0,behavior:'instant'});sphere();auto=false;navigate('circle');title.focus({preventScroll:true})
}
$('#explore').onclick=enterCircle;
document.querySelectorAll('a[href="#circle"]').forEach(a=>a.onclick=enterCircle);
mode.onclick=()=>{choose();if(scene==='sphere'){divide();navigate('collections')}else{sphere();navigate('circle')}};
spin.onclick=()=>{choose();paused=!paused;spin.textContent=paused?'Resume rotation':'Pause rotation';spin.setAttribute('aria-pressed',String(paused));redraw()};
$('#world-close').onclick=()=>{navigate('top');reset();returnFocus?.focus({preventScroll:true})};
for(const [id,delta] of [['#rotate-left',-.3],['#rotate-right',.3]])$(id).onclick=()=>{choose();angle+=delta;redraw()};
sky.onpointerdown=e=>{choose();drag=[e.clientX,angle];sky.setPointerCapture(e.pointerId)};
sky.onpointermove=e=>{if(drag){angle=drag[1]+(e.clientX-drag[0])*.009;schedule()}};
sky.onlostpointercapture=()=>{drag=null;schedule()};
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&scene!=='portrait'){navigate('top');reset();$('#explore').focus({preventScroll:true})}
 if(scene==='sphere'&&world.contains(e.target)&&!e.target.closest('input,textarea,select,[contenteditable]')&&['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();choose();angle+=e.key==='ArrowRight'?.3:-.3;redraw()}
 if(scene!=='portrait'&&e.key==='Tab'){const items=[...world.querySelectorAll('a[href],button:not([disabled]),input,[tabindex="0"]')].filter(el=>!el.hidden&&el.getClientRects().length);if(items.length&&((e.shiftKey&&document.activeElement===items[0])||(!e.shiftKey&&document.activeElement===items.at(-1)))){e.preventDefault();(e.shiftKey?items.at(-1):items[0]).focus()}}
});
document.querySelectorAll('a[href="#top"]').forEach(a=>a.onclick=()=>{reset()});
document.querySelectorAll('a[href="#selected-work"]').forEach(a=>a.onclick=choose);
// The visitor explicitly changes views; audio and a timer never take over the page.
addEventListener('resize',()=>{if(scene==='sphere')schedule(true)});
reduce.onchange=()=>{if(reduce.matches&&scene==='sphere'){auto=false;sphere()}};
document.addEventListener('iw-motion-change',e=>{
 paused=Boolean(e.detail?.paused)||pageMotionPaused();
 spin.textContent=paused?'Resume rotation':'Pause rotation';
 spin.setAttribute('aria-pressed',String(paused));
 last=performance.now();
 if(scene==='sphere')redraw();
});
function route(){if(location.hash==='#circle')enterCircle();else if(location.hash==='#collections'){choose();collections()}}
addEventListener('hashchange',route);route();
})();


