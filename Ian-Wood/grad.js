(()=>{
 const link=document.querySelector('.unm-grad a');
 if(!link||!window.HTMLDialogElement)return;
 const photos=[['portrait','Graduation portrait'],['campus','On campus at the University of New Mexico'],['celebration','Celebrating graduation']];
 const box=document.createElement('dialog');
 box.id='unm-photo';
 box.setAttribute('aria-label','University of New Mexico graduation, 2014');
 box.innerHTML='<img alt=""><output aria-live="polite"></output><div><button aria-label="Previous photograph">&larr;</button><button autofocus>Close</button><button aria-label="Next photograph">&rarr;</button></div>';
 document.body.append(box);
 let i=0;
 function show(n){
  i=(n+photos.length)%photos.length;
  const [file,label]=photos[i],img=box.querySelector('img');
  img.alt=label;img.src='media/unm-'+file+'.webp';
  box.querySelector('output').textContent=(i+1)+' / 3  '+label+'  |  2014';
 }
 const [prev,close,next]=box.querySelectorAll('button');
 prev.onclick=()=>show(i-1);next.onclick=()=>show(i+1);close.onclick=()=>box.close();
 box.onkeydown=e=>{if(e.key==='ArrowRight')next.click();if(e.key==='ArrowLeft')prev.click()};
 box.onclick=e=>{if(e.target===box)box.close()};
 link.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();show(photos.findIndex(([name])=>link.href.endsWith(name+'.webp')));box.showModal()};
})();
