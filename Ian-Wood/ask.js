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
 const AudioEngine=window.AudioContext||window.webkitAudioContext;
 if(!navigator.mediaDevices?.getUserMedia||!AudioEngine||!window.WebAssembly){
   get('notice').textContent+=' Microphone unavailable in this browser. Type or choose a question.';return
 }
 mic.hidden=false;
 get('notice').textContent+=' Speech is transcribed on this device. First use downloads about 47 MB.';
 let modelPromise;
 async function loadModel(){
   if(!window.Vosk)await new Promise((resolve,reject)=>{
     const script=document.createElement('script');
     script.src='speech/vosk.js';script.onload=resolve;script.onerror=reject;document.head.append(script);
   });
   const parts=await Promise.all(Array.from({length:9},async(_,i)=>{
     const response=await fetch('speech/en'+i+'.bin',{cache:'force-cache'});
     if(!response.ok)throw Error('Speech files unavailable');
     return response.blob()
   }));
   const url=URL.createObjectURL(new Blob(parts,{type:'application/gzip'}));
   try{return await Vosk.createModel(url,-1)}finally{URL.revokeObjectURL(url)}
 }
 mic.onclick=async()=>{
   if(active){cancel();status.textContent='Listening canceled.';return}
   intro.pause();reply.pause();
   let ctx,stream,processor,source,recognizer,timer;
   const job=active={abort(){
     clearTimeout(timer);
     stream?.getTracks().forEach(t=>t.stop());
     if(processor){processor.onaudioprocess=null;processor.disconnect()}
     source?.disconnect();ctx?.close().catch(()=>{});recognizer?.remove();
   }};
   function fail(message){if(active===job){cancel();status.textContent=message}}
   micState(true);
   status.textContent='Preparing on-device speech recognition…';
   let loading=true;
   try{
     ctx=new AudioEngine();
     await ctx.resume();
     if(active!==job)return;
     timer=setTimeout(()=>{if(active===job){modelPromise=null;fail('Speech files took too long to load. Retry or type your question.')}},90000);
     const model=await (modelPromise??=loadModel().catch(e=>{modelPromise=null;throw e}));
     if(active!==job)return;
     clearTimeout(timer);loading=false;
     status.textContent='Waiting for microphone permission…';
     stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
     if(active!==job){stream.getTracks().forEach(t=>t.stop());return}
     recognizer=new model.KaldiRecognizer(ctx.sampleRate);
     const noSpeech='I didn’t catch that. Try speaking again or type a question.';
     recognizer.on('result',({result})=>{
       if(active!==job||!result.text.trim())return;
       query.value=result.text.trim();respond(match(query.value));position();
     });
     recognizer.on('partialresult',({result})=>{
       if(active===job&&result.partial)status.textContent='Hearing “'+result.partial+'”';
     });
     source=ctx.createMediaStreamSource(stream);
     processor=ctx.createScriptProcessor(4096,1,1);
     processor.onaudioprocess=e=>{if(active===job)recognizer.acceptWaveform(e.inputBuffer)};
     source.connect(processor);processor.connect(ctx.destination);
     status.textContent='Listening… Ask one question, then pause.';
     timer=setTimeout(()=>{
       if(active!==job)return;
       processor.onaudioprocess=null;stream.getTracks().forEach(t=>t.stop());
       recognizer.retrieveFinalResult();timer=setTimeout(()=>fail(noSpeech),2000);
     },15000);
   }catch(e){
     fail(e.name==='NotAllowedError'?'Microphone access is off. Allow it in your browser or type a question.':loading?'Speech files could not load. Try again or type a question.':'Microphone unavailable. Check your input device or type a question.');
   }
 };
 window.addEventListener('pagehide',cancel);
})();
