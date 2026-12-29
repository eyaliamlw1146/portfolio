(()=>{
 const book=document.querySelector('#iw-book'),view=book.querySelector('.iw-view'),zoom=book.querySelector('#iw-magnify'),front=view.querySelector('img');
 const flip=document.createElement('button');flip.type='button';flip.id='iw-turn';zoom.before(flip);
 const binding=document.createElement('div');binding.className='iw-binding';view.append(binding);binding.append(front);
 const rearSrc='media/savories-back.webp';
 const rear=new Image();rear.alt='Savories & Sweets back cover. Edited by Ian A. Wood. Cover design by Ian A. Wood. ISBN 978-164316218-8.';binding.append(rear);
 function size(large){view.classList.toggle('iw-large',large);view.scrollTo(0,0);zoom.textContent=large?'Fit cover':'Zoom +';zoom.setAttribute('aria-pressed',String(large))}
 function turn(back){
  if(back&&!rear.getAttribute('src'))rear.src=rearSrc;
  if(!back&&!front.getAttribute('src')&&front.dataset.src)front.src=front.dataset.src;
  size(false);binding.classList.toggle('reverse-book',back);
  flip.textContent=back?'Front cover ↶':'Back cover ↷';
  front.setAttribute('aria-hidden',String(back));rear.setAttribute('aria-hidden',String(!back));
  book.setAttribute('aria-label','Savories & Sweets · '+(back?'Back cover':'Front cover'));
 }
 function open(back=false){if(!front.getAttribute('src')&&front.dataset.src)front.src=front.dataset.src;turn(back);book.showModal();flip.focus()}
 document.addEventListener('click',e=>{if(e.target.closest('.iw-cover'))open()});
 book.querySelector('#iw-dismiss').onclick=()=>book.close();
 zoom.onclick=()=>size(!view.classList.contains('iw-large'));
 flip.onclick=()=>turn(!binding.classList.contains('reverse-book'));
 binding.onclick=zoom.onclick;
 window.iwViewerKeyboard?.bindZoomPan(book,view,{label:'Savories & Sweets cover preview. When zoomed, use arrow keys to pan.',isZoomed:()=>view.classList.contains('iw-large')});
 book.addEventListener('keydown',e=>{
  if(window.iwViewerKeyboard?.isInputOrModifier(e)||view.classList.contains('iw-large'))return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();turn(e.key==='ArrowRight')}
 });
 let start;
 view.addEventListener('touchstart',e=>{start=e.touches[0].clientX},{passive:true});
 view.addEventListener('touchend',e=>{const d=e.changedTouches[0].clientX-start;if(!view.classList.contains('iw-large')&&Math.abs(d)>50)turn(d<0)});
 const linked=()=>{
  if(location.hash==='#savories-sweets-back'){location.replace('savories-sweets-back.html');return}
  if(location.hash==='#savories-sweets'){document.querySelector('#paper[open]')?.close();open(false)}
 };
 book.onclose=()=>{if(location.hash.startsWith('#savories-sweets'))history.replaceState(null,'',location.pathname+location.search)};
 window.addEventListener('hashchange',linked);linked();
})();
