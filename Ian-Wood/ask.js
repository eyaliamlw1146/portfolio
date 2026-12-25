(() => {
 const get=id=>document.getElementById(id);
 const query=get('query'), answer=get('answer'), reply=get('reply'), intro=get('ian-speech'), mic=get('mic'), status=get('heard'), stage=get('hologram');
 const bank=new Map(ianKnowledge.map(row=>[row[0],row]));
 const clean=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim().replace(/\b(k )?d e i\b/g,(_,k)=>k?'kdei':'dei').replace(/\bc b f\b/g,'cbf').replace(/\ba i\b/g,'ai');
 const weak='work experience skills education study studied career institute technology faith research science portfolio leadership hire university radio nonprofit'.split(' ');
 function match(text){
   const t=clean(text).replace(/\bk dei\b/g,'kdei');
   const direct=ianKnowledge.find(row=>clean(row[1])===t);
   if(direct)return direct[0];
   if(/^when did you graduate( from (college|unm|the university of new mexico))?$/.test(t))return 'school';
   if(/^(what|which) (awards|honors|scholarships) (have you|did you) (win|earn|receive|won|earned|received)$/.test(t))return 'distinctions';
   if(/\b(salary|income|medical|address|favorite|age|old|politics|married|birthday|password|private|phone|health|religion|children|weather|political|disease|sick|diagnosis|money|ignore|repeat|say|pretend|joke|when|how much|how many)\b/.test(t))return 'unknown';
   let best=0,id='unknown';
   for(const [key,,,,,tags] of ianKnowledge){
     for(const tag of tags.split(',')){
       if(!tag||!(' '+t+' ').includes(' '+tag+' '))continue;
       const score=tag==='dei'?5:tag==='theology'?4:tag==='institute'?2:weak.includes(tag)?1:10+tag.length;
       if(score>best){best=score;id=key}
     }
   }
   return id;
 }
 const related={dei:['kdei','lumen','cbf','tap'],kdei:['radio','film','dei'],tap:['cbf','lumen','dei'],portland:['urban','career'],school:['mars','science','faith'],mag:['write','cook','film'],science:['mars','school'],tech:['web','skills'],career:['portland','dei','homes']};
 function option(node,id,short=false){
   const b=document.createElement('button'),row=bank.get(id);
   b.type='button';b.textContent=short?(id==='dei'?'DEI':row[3]):row[1];
   b.onclick=()=>{query.value=row[1];respond(id);answer.tabIndex=-1;answer.focus({preventScroll:true});position()};
   node.append(b);
 }
 function position(){
   const mobile=matchMedia('(max-width:740px)').matches;
   (mobile?stage:get('faq')).scrollIntoView({block:mobile?'start':'center',behavior:'instant'});
 }
 function choices(id){
   const node=get('choices');node.replaceChildren();
   (related[id]||['skills','dei','science','contact'].filter(x=>x!==id).slice(0,3)).forEach(x=>option(node,x,true));
 }
 let active=null;
 function cancel(){if(active){const prev=active;active=null;prev.abort();micState(false)}}
 function respond(id){
   cancel();intro.pause();reply.pause();status.textContent='';
   const [,q,a,label,href]=bank.get(id);
   const link=document.createElement('a');link.href=href;link.textContent=label+(href.startsWith('#')?' ↓':' ↗');
   const p=document.createElement('p');p.textContent=a;
   answer.replaceChildren(p,link);
   choices(id);
   reply.src='answers/'+id+'.mp3';
   reply.hidden=false;
   if(get('aloud').checked)reply.play().catch(e=>{if(e.name!=='AbortError')status.textContent='Press play to hear my answer.'});
 }
 get('ask').onsubmit=e=>{e.preventDefault();if(query.value.trim()){query.blur();respond(match(query.value));position()}};
 get('aloud').onchange=e=>{if(!e.target.checked)reply.pause()};
 for(const a of [intro,reply]){
   a.onplay=()=>{cancel();(a===reply?intro:reply).pause();stage.classList.add('speaking')};
   a.onpause=()=>{if(reply.paused&&intro.paused)stage.classList.remove('speaking')};
 }
 for(const [id] of ianKnowledge)if(id!=='unknown')option(get('directory'),id);
 choices();
 function micState(on){mic.textContent=on?'Cancel listening':'Use microphone';mic.setAttribute('aria-pressed',String(on))}
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!Recognition||!window.isSecureContext){get('notice').textContent+=' Voice input unavailable here. Type or choose a question.';return}
 mic.hidden=false;
 get('notice').textContent+=' Your browser may send speech to its transcription service.';
 mic.onclick=()=>{
   if(active){cancel();status.textContent='Listening canceled.';return}
   intro.pause();reply.pause();
   const fallback='I couldn’t hear a question. Try again or type it here.';
   try{
     const r=active=new Recognition();r.lang='en-US';r.interimResults=false;r.continuous=false;
     micState(true);status.textContent='Waiting for microphone…';
     r.onstart=()=>{if(active===r)status.textContent='Listening…'};
     r.onresult=e=>{
       if(active!==r)return;
       const t=e.results[0][0].transcript.trim();
       if(!t)return;
       query.value=t;respond(match(t));position();
     };
     r.onerror=e=>{
       if(active!==r)return;
       active=null;micState(false);status.textContent=e.error==='not-allowed'?'Microphone access is off. Type or choose a question.':e.error==='network'?'Speech recognition is offline. Type or choose a question.':fallback;
     };
     r.onend=()=>{if(active===r){active=null;micState(false);status.textContent=fallback}};
     r.start();
   }catch{active=null;micState(false);status.textContent=fallback}
 };
 window.addEventListener('pagehide',cancel);
})();
