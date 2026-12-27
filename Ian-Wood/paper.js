(()=>{const catalog={"54c4": ["54c4929e6cfa48d1", "DEI Annual Report 2018 \u00b7 DRAFT", 2], "9fc6": ["9fc611de07a67c28", "DEI Annual Report 2017", 4], "b3ef": ["b3eff5710a80f62a", "DEI Annual Report 2015\u201316", 10], "4ec0": ["4ec0d9ab3ae0abae", "DEI Brochure 2018\u201319", 4], "191d": ["191d69878a31450d", "CBF Network 2017", 1], "02a9": ["02a9ad063e6cf032", "CBF Network 2017", 1], "e2e8": ["e2e80316a5747bc7", "IW HomeSource \u00b7 2018", 2], "eafe": ["eafe10054e5014cb", "IW HomeSource \u00b7 Exterior", 1], "ac5b": ["ac5b94e01bcaf8b1", "IW HomeSource \u00b7 Exterior", 1], "a2c9": ["a2c990941563ebf7", "IW HomeSource \u00b7 Interior", 1], "1c85": ["1c85fd14e7aebabf", "IW HomeSource \u00b7 Interior", 1], "4d86": ["4d8699037047ec2c", "DEI AAE Program 2017", 36], "761d": ["761dbcd1abf85853", "Hosted Event Manual", 10], "6832": ["68329ba169f1f5bb", "Our Future, Our Opportunity!", 4], "770e": ["770e3540334abbc2", "Gospel Justice Program", 4], "4464": ["446435bda565995d", "Ambassador News", 2], "b427": ["b427808cf71d7655", "Andr\u00e9 Bessette Chronicle", 2]};
const dialog=document.createElement('dialog');
dialog.id='paper';dialog.setAttribute('aria-labelledby','paper-title');
dialog.innerHTML='<div class="paperbar"><div><small id="paper-type"></small><h2 id="paper-title"></h2></div><button id="paper-close" aria-label="Close publication">×</button></div><div id="paper-window"><div id="paper-space"><div id="paper-stage"></div></div></div><div class="paperfoot"><div id="paper-label" aria-live="polite"></div><div class="paper-actions"><button id="paper-back">← Back</button><button id="paper-next">Open →</button><button id="paper-zoom">Zoom +</button></div></div>';
document.body.append(dialog);
const el=id=>dialog.querySelector('#paper-'+id),stage=el('stage'),area=el('window'),space=el('space');
let key,kind,pos,end,ratio,zoom,parts,main,flap,other,opening,serial=0,lock=0;area.tabIndex=0;area.setAttribute('role','region');area.setAttribute('aria-label','Publication pages. When zoomed, use arrow keys to pan.');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
function url(k,n){if(k==='54c4'&&n===1)return 'media/dei-2018-outside.png';return '../media/collections/'+catalog[k][0]+'/'+String(n).padStart(3,'0')+'.jpg'}
function node(parent,cls){const n=document.createElement('div');n.className=cls;parent.append(n);return n}
function face(parent,rev,k,n,col=0,count=1){
 const side=node(parent,'print-side'+(rev?' reverse':''));
 side.dataset.pageSrc=url(k,n);side.setAttribute('role','img');side.setAttribute('aria-label',catalog[k][1]+', page '+n+(count>1?', panel '+(col+1):''));side.style.backgroundSize=(100*count)+'% 100%';side.style.backgroundPosition=(count===1?0:col/(count-1)*100)+'% center';
}
function makeBook(){
 parts=[];
 for(let j=0;j<end;j++){
  const part=node(stage,'print-leaf');parts.push(part);
  for(let f=0;f<2;f++){
   const page=j*2+f;
   if(key==='b3ef')face(part,f,key,j+1,f,2);
   else face(part,f,key,page+1);
  }
 }
}
function makeFold(){
 main=node(stage,'print-center');flap=node(stage,'print-left');other=node(stage,'print-right');
 const inside=key==='191d'?'02a9':key, n=key==='191d'?1:2;
 face(main,false,inside,n,1,3);face(main,true,key,1,1,3);
 face(flap,false,inside,n,0,3);face(flap,true,key,1,2,3);
 face(other,false,inside,n,2,3);face(other,true,key,1,0,3);
}
function fit(){
 let count=kind==='book'?(pos===0||pos===end?1:2):kind==='fold'?Math.min(3,pos+1):pos===0?1:3;
 const w=Math.max(10,Math.min((area.clientWidth-38)/count,(area.clientHeight-24)*ratio)*(zoom?Math.max(2.1,Math.min(4,420*count/area.clientWidth)):1));
 const h=w/ratio;
 space.style.width=Math.max(area.clientWidth,w*count+32)+'px';space.style.height=Math.max(area.clientHeight,h+24)+'px';
 stage.style.width=w+'px';stage.style.height=h+'px';
 let shift=kind==='book'?(pos===0?-.5:pos===end?.5:0):kind==='fold'&&pos===1?.5:0;
 stage.style.transform='translate('+(-50+100*shift)+'%,-50%) rotateY('+(kind==='fold'&&pos===3?180:0)+'deg)';
 area.scrollTo(0,0);
}
function loadFace(side){if(!side.style.backgroundImage)side.style.backgroundImage='url("'+side.dataset.pageSrc+'")'}
function paint(prev){
 fit();
 if(kind==='book'){parts.forEach((part,i)=>{[...part.querySelectorAll('.print-side')].forEach((side,f)=>{const visible=(i===pos&&f===0)||(i===pos-1&&f===1);side.setAttribute('aria-hidden',String(!visible));if(Math.abs(i-pos)<=1)loadFace(side)})})}else stage.querySelectorAll('.print-side').forEach(loadFace);
 let label,next;
 if(kind==='book'){
  parts.forEach((part,i)=>{
   const turned=i<pos;
   part.style.transform='rotateY('+(turned?-180:0)+'deg)';
   part.style.zIndex=i===Math.min(pos,prev)?end+2:turned?i+1:end-i;
  });
  label=pos===0?'Front cover':pos===end?'Back cover':'Pages '+(2*pos)+'–'+(2*pos+1)+' of '+end*2;
  next=pos===0?(end===1?'Turn over':'Open'):'Turn page';
 }else if(kind==='fold'){
  flap.style.transform='translateZ('+(pos===0?3:0)+'px) rotateY('+(pos===0?179.96:0)+'deg)';
  other.style.transform='translateZ('+(pos<2?1.5:0)+'px) rotateY('+(pos<2?-179.98:0)+'deg)';
  label=['Front cover','First fold','Inside spread','Outside spread'][pos];
  next=['Open cover','Unfold','Turn over'][pos];
 }else{
  parts.forEach((p,i)=>{p.style.transform='translateX('+((i-1)*100*(pos?1:0))+'%) rotateY('+(pos?0:(i-1)*-60)+'deg)';p.style.opacity=pos||i===opening?'1':'0'});
  label=pos?'Full '+kind:'Detail · '+kind;next='Unfold';
 }
 el('label').textContent=label;
 el('back').disabled=!pos;
 el('next').textContent=pos===end?'Start over ↺':next+' →';
 el('zoom').textContent=zoom?'Fit page':'Zoom +';el('zoom').setAttribute('aria-pressed',String(zoom));
}
function move(n){
 if(Date.now()<lock||n<0||n>end)return;
 const prev=pos;pos=n;zoom=false;area.classList.remove('magnified');
 const jump=Math.abs(pos-prev)>1;
 if(jump)stage.classList.add('still');
 paint(prev);lock=Date.now()+(reduced.matches||jump?0:640);
 if(jump){void stage.offsetWidth;stage.classList.remove('still')}
}
window.paperOpen=function(k){
 if(!catalog[k])return;
 area.classList.remove('magnified');key=k==='02a9'?'191d':k;
 const [,title,pages]=catalog[key], ticket=++serial;
 kind=['54c4','191d','e2e8'].includes(key)?'fold':pages===1?(['a2c9','1c85'].includes(key)?'interior':'exterior'):'book';
 pos=0;zoom=false;lock=0;end=kind==='book'?(key==='b3ef'?10:pages/2):kind==='fold'?3:1;
 el('title').textContent=title;
 el('type').textContent=kind==='fold'?'Trifold':kind==='book'?(end===1?'Two-sided issue':end*2+' pages'):'Single side · '+kind;
 stage.replaceChildren();stage.className='still '+kind;
 el('label').textContent='Opening…';
 if(!dialog.open)dialog.showModal();
 el('close').focus();area.inert=true;
 const image=new Image();
 image.onload=()=>{
  if(ticket!==serial||!dialog.open)return;
  ratio=image.naturalWidth/image.naturalHeight/(kind==='book'?(key==='b3ef'?2:1):3);
  if(kind==='fold')makeFold();
  else if(kind==='book')makeBook();
  else{opening=kind==='exterior'?2:0;parts=[0,1,2].map(i=>{const p=node(stage,'single-panel');face(p,false,key,1,i,3);return p})}
  paint(-2);void stage.offsetWidth;stage.classList.remove('still');area.inert=false;
 };
 image.onerror=()=>{if(ticket===serial)el('label').textContent='This cover could not be loaded.'};
 image.src=url(key,1);
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-paper]');if(b){e.preventDefault();window.paperOpen(b.dataset.paper)}});
dialog.addEventListener('keydown',e=>{
 e.stopPropagation();if(area.inert||e.target.closest('input,select,textarea,[contenteditable]'))return;
 if(zoom&&['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();area.scrollBy(e.key==='ArrowRight'?100:e.key==='ArrowLeft'?-100:0,e.key==='ArrowDown'?100:e.key==='ArrowUp'?-100:0);return}
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(pos+(e.key==='ArrowRight'?1:-1))}
});
el('close').onclick=()=>dialog.close();
el('back').onclick=()=>{if(!area.inert)move(pos-1)};
el('next').onclick=()=>{if(!area.inert)move(pos===end?0:pos+1)};
el('zoom').onclick=()=>{if(area.inert)return;zoom=!zoom;stage.classList.add('still');paint(-2);void stage.offsetWidth;stage.classList.remove('still');area.classList.toggle('magnified',zoom)};
let origin;
area.onpointerdown=e=>{if(!zoom){origin=[e.clientX,e.clientY];area.setPointerCapture(e.pointerId)}};
area.onpointercancel=()=>origin=null;
area.onpointerup=e=>{if(!origin||zoom)return;const dx=e.clientX-origin[0],dy=e.clientY-origin[1];origin=null;if(Math.abs(dy)>Math.abs(dx)+10)return;if(Math.abs(dx)>40)move(pos+(dx<0?1:-1));else if(e.clientX<innerWidth*.29&&pos)move(pos-1);else move(pos===end?0:pos+1)};
dialog.onclose=()=>{if(dialog.open)return;serial++;stage.replaceChildren();area.classList.remove('magnified');origin=null};
window.addEventListener('resize',()=>{if(dialog.open&&!area.inert)fit()});

function linkedPrint(){
 const k=location.hash.match(/^#publication-([a-f0-9]{4})$/)?.[1];
 if(k&&document.querySelector('[data-paper="'+k+'"]'))window.paperOpen(k);
}
addEventListener('hashchange',linkedPrint);
dialog.addEventListener('close',()=>{if(!dialog.open&&location.hash.startsWith('#publication-'))history.replaceState(null,'',location.pathname+location.search)});
linkedPrint();

})();