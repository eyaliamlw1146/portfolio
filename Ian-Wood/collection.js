(()=>{
const $=s=>document.querySelector(s),dialog=$('dialog'),stage=$('#stage'),extra=$('#extras'),grid=$('#pieces');
const groups={
 films:['Film & motion','From seven-second logo reveals to two-minute campaigns, these films introduced programs, invited audiences and celebrated the people behind the work.'],
 dei:['Dominican Ecclesial Institute','Event invitations, publications and fundraising campaigns for the Dominican Ecclesial Institute in Albuquerque.'],
 homesource:['IW HomeSource','A visual identity that carried across service badges, customer mailings, recruitment and print collateral.'],
 community:['Community outreach','Identity and outreach materials for IW HomeCommunity and St. André Bessette Catholic Church.'],
 cards:['Transparent Expressions','Open each card to turn through its cover, inside panels and back. Designed for IW Oblique Media.']
};
let list=[],current,page=0,group;
const imgPath=k=>k.startsWith('../galleries/')?k:'collection/'+k+'.webp';
const thumbPath=w=>'collection/thumbs/'+w.id+'.webp';
function el(parent,tag,text,cls){const a=document.createElement(tag);if(text)a.textContent=text;if(cls)a.className=cls;parent.append(a);return a}
function render(){
 const [key,id]=location.hash.slice(1).split('/');
 group=Object.hasOwn(groups,key)?key:'films';
 $('h1').textContent=groups[group][0];document.title=groups[group][0]+' | Ian Wood';$('#intro').textContent=groups[group][1];
 document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+group)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
 const omit=group==='dei'?['141','145','147','165']:group==='homesource'?['17','19','33','34','35','41','82']:[];
 list=works.filter(w=>w.group===group&&(!omit.includes(w.id)||id===w.id));grid.replaceChildren();
 for(const cat of new Set(list.map(x=>x.cat))){
 const section=el(grid,'section'),heading=el(section,'h2',cat),rows=list.filter(x=>x.cat===cat),tiles=el(section,'div','','grid');
 el(heading,'small',String(rows.length).padStart(2,'0'));
 for(const w of rows){
 const b=el(tiles,'button','','tile '+w.kind),frame=el(b,'span','','frame'),img=el(frame,'img');
 img.alt='';img.loading='lazy';img.decoding='async';img.src=thumbPath(w);b.id='piece-'+w.id;
 el(frame,'b',w.time?'▶  '+w.time:w.kind==='card'?'Open card':w.kind==='fold'?'Unfold':w.pages.length>1?w.pages.length+' pages':'Enlarge');
 el(b,'strong',w.title);b.onclick=()=>open(w);
 }}
 if(id&&list.some(x=>x.id===id))open(list.find(x=>x.id===id));else if(dialog.open)dialog.close();
}
function open(w){
 current=w;page=0;
 dialog.dataset.iwPiece=w.id;
 $('#pieceTitle').textContent=w.title;stage.replaceChildren();extra.replaceChildren();
 $('output').textContent=(list.indexOf(w)+1)+' of '+list.length;
 if(!dialog.open)dialog.showModal();
 window.dispatchEvent(new Event('iw-piece'));
 if(w.kind==='film'){
 const video=el(stage,'video');video.controls=true;video.playsInline=true;video.preload='metadata';video.poster=imgPath(w.id);video.setAttribute('aria-label',w.title);
 video.src=w.id==='1500'?'../galleries/dei-ecosystem/open-door-rosary-mission.mp4':'collection/'+w.id+'.mp4';
 if(w.captions){const track=el(video,'track');track.kind='captions';track.srclang='en';track.label='English';track.src=w.captions;}
 if(w.visualSummary){const description=el(extra,'p','Visual summary: '+w.visualSummary,'film-summary');description.id='film-visual-summary';video.setAttribute('aria-describedby',description.id);}
 if(w.transcript){
  const details=el(extra,'details','','film-transcript');
  el(details,'summary','Descriptive transcript');
  const body=el(details,'div','','transcript-body');
  body.tabIndex=0;
  body.setAttribute('role','region');
  body.setAttribute('aria-label',w.title+' descriptive transcript');
  if(w.transcript.audio){const row=el(body,'p');el(row,'strong','Audio: ');row.append(document.createTextNode(w.transcript.audio));}
  if(w.transcript.visual){const row=el(body,'p');el(row,'strong','Visuals: ');row.append(document.createTextNode(w.transcript.visual));}
  if(w.transcript.onScreenText){const row=el(body,'p');el(row,'strong','On-screen text: ');row.append(document.createTextNode(w.transcript.onScreenText));}
 }
 if(!matchMedia('(prefers-reduced-motion:reduce)').matches)video.play().catch(()=>{});
 }else{
 const img=el(stage,'img'),many=w.pages.length>1;
 const prev=many&&el(extra,'button','← Page'),zoom=el(extra,'a','Full size ↗'),next=many&&el(extra,'button','Page →');
 zoom.target='_blank';zoom.rel='noopener';
 function turn(delta){
 page=(page+delta+w.pages.length)%w.pages.length;
 img.src=zoom.href=imgPath(w.pages[page]);img.alt=w.title+' · '+(page+1);
 if(many){
 const label=w.kind==='card'?['Cover','Inside left','Inside right','Back'][page]:w.kind==='fold'?['Outside','Inside'][page]:'Page '+(page+1);
 $('output').textContent=label+' / '+w.pages.length;
 next.textContent=w.kind==='fold'?(page?'Fold':'Unfold'):w.kind==='card'?(page===3?'Cover':'Turn page →'):'Page →';
 if(delta&&!matchMedia('(prefers-reduced-motion:reduce)').matches)img.animate([{transform:'rotateY('+(-delta*62)+'deg)',opacity:.3},{transform:'rotateY(0)',opacity:1}],{duration:420,easing:'ease-out'});
 }}
 if(many){prev.onclick=()=>turn(-1);next.onclick=()=>turn(1)}
 turn(0);
 }
 dialog.scrollTop=0;
}
function step(d){open(list[(list.indexOf(current)+d+list.length)%list.length])}
$('#prev').onclick=()=>step(-1);$('#next').onclick=()=>step(1);$('#close').onclick=()=>dialog.close();
dialog.onclose=()=>{stage.replaceChildren();extra.replaceChildren();if(location.hash.includes('/'))history.replaceState(null,'','#'+group);$('#piece-'+current.id)?.focus({preventScroll:true})};
dialog.onkeydown=e=>{if(e.target.closest('video,details,summary,.transcript-body'))return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();const d=e.key==='ArrowRight'?1:-1;if(current.kind!=='film'&&current.pages.length>1)extra.querySelectorAll('button')[d<0?0:1].click();else step(d)}};
addEventListener('hashchange',()=>{render();scrollTo(0,0)});render()
})();
