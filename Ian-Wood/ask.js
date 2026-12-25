(() => {

 const get=id=>document.getElementById(id);

 const query=get('query'), answer=get('answer'), reply=get('reply'), intro=get('ian-speech'), mic=get('mic'), status=get('heard'), stage=get('hologram');

 const bank=new Map(ianKnowledge.map(row=>[row[0],row]));

 const clean=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim().replace(/\b(k )?d e i\b/g,(_,k)=>k?'kdei':'dei').replace(/\bc b f\b/g,'cbf').replace(/\ba i\b/g,'ai');

 const weak='responsibilities background jobs roles employment career work experience skills education study studied career institute technology faith research science portfolio leadership hire university radio nonprofit'.split(' ');

 const groups=[
   ['Meet Ian','intro purpose values bridge location contact'],
   ['Leadership & experience','career skills style portland datespdx urban meals scheduling safety communications homes clients community amazon traders intern finance'],
   ['The Dominican Ecclesial Institute','dei datesdei lumen cbf tap kdei missions dialogues market book annual'],
   ['Education & research','school faith recommend distinctions mars science lab poster'],
   ['Publishing & design','mag write cook recipes design cards brochures'],
   ['Film & radio','film films radio broadcasts'],
   ['Technology','tech web hardware systems privacy']
 ].map(([title,keys])=>[title,keys.split(' ')]);
 const related={
   intro:['purpose','bridge','career'],purpose:['values','style','bridge'],values:['style','systems','purpose'],
   career:['style','portland','dei'],skills:['style','systems','design'],style:['scheduling','meals','cbf'],
   dei:['kdei','lumen','cbf','tap'],datesdei:['dei','lumen','mag'],kdei:['radio','film','dei'],tap:['cbf','lumen','dei'],
   portland:['meals','urban','scheduling'],datespdx:['portland','communications','safety'],urban:['meals','intern','safety'],
   school:['recommend','mars','faith'],mag:['write','cook','design'],science:['lab','poster','mars'],tech:['privacy','systems','hardware'],
   design:['cards','brochures','cook'],cook:['recipes','mag','design'],film:['films','dialogues','design'],radio:['broadcasts','kdei','dei']
 };
 const dates={portland:'July 2023 – January 2026',amazon:'October 2022 – May 2024',homes:'2019 – 2022',dei:'2015 – 2019',intern:'Began in 2014',traders:'2001 – 2009',mars:'2012 – 2014',science:'2012 – 2014',community:'2020'};
 let lastAnswer=null,previous=null,seen=new Set();
 function nextTopics(id){
   const group=groups.find(([,keys])=>keys.includes(id));
   const pool=[...(related[id]||[]),...(group?.[1]||[]),'skills','dei','science','contact'];
   const unique=[...new Set(pool)].filter(k=>k!==id);
   return [...unique.filter(k=>!seen.has(k)),...unique.filter(k=>seen.has(k))].slice(0,id==='dei'?4:3);
 }
 function match(text){
   let t=clean(text).replace(/\bk dei\b/g,'kdei').replace(/\b(d e eye|d ay i|the e i)\b/g,'dei').replace(/\bhome sauce\b/g,'home source').replace(/\bthe ology\b/g,'theology');
   const direct=ianKnowledge.find(row=>clean(row[1])===t);
   if(direct)return direct[0];
   if(/^who (is|s) ian( wood)?$/.test(t))return 'intro';
   if(/\b(salary|income|medical|street address|home address|favorite|age|old|politics|married|birthday|password|private|phone|health|religion|children|weather|political|disease|sick|diagnosis|money|ignore|repeat|pretend|joke|how much|personal details|where exactly)\b/.test(t))return 'unknown';
   if(/^(tell (me|us) more|more|more details|go on|continue|what else|can you elaborate|give me an example|can you give me an example|tell me more about (it|that))$/.test(t)){
     return lastAnswer?nextTopics(lastAnswer)[0]:'intro';
   }
   if(/\b(what did you do|your role|what was your job|where did you work|responsibilities)\b/.test(t)&&/\b(dei|d e i)\b/.test(t)&&!/(network|club|dialog|mission|market|lumen|tap|radio)/.test(t))return 'dei';
   if(/\b(how long|how many hours)\b/.test(t)&&/course|class|urban immersion/.test(t))return 'urban';
   if(/\b(science|scientific)\b/.test(t)&&/\b(faith|theology|religious)\b/.test(t))return 'bridge';
   if(/\b(what does dei stand for|what is dei|what was dei|what is the full name of dei)\b/.test(t))return 'dei';
   if(/\b(when|what year|which year|how long|dates|what years|timeline)\b/.test(t)){
     const role=/\b(dei|dominican|institute|chief administrator)\b/.test(t)?'dei':/\b(portland|bessette|andre|parish)\b/.test(t)?'portland':/\b(graduate|graduation|degree|college)\b/.test(t)?'school':/\b(conference|paper|presented)\b/.test(t)?'poster':/\b(amazon|trader|traders|homesource|home source|internship|intern|mars|vesta|home community|homecommunity)\b/.test(t)?null:/\b(there|that|this|it|then)\b/.test(t)?previous:'unknown';
     if(role)return ({dei:'datesdei',portland:'datespdx',school:'school',poster:'poster'})[role]||(dates[role]?role:'unknown');
   }
   if(/\bhow many\b/.test(t)){
     if(/\b(films|videos|commercials|clips)\b/.test(t))return 'films';
     if(/\b(broadcasts|interviews|recordings)\b/.test(t))return 'broadcasts';
     if(/\b(meals|lunches)\b/.test(t))return 'meals';
     if(/\bcards\b/.test(t))return 'cards';
     if(/\b(endorsements|references)\b/.test(t))return 'recommend';
     if(/\b(scholarships|grants|fellowships)\b/.test(t))return 'distinctions';
     if(/\b(stores|states)\b/.test(t)&&/trader/.test(t))return 'traders';
     return 'unknown';
   }
   if(/\b(amazon|warehouse)\b/.test(t))return 'amazon';
   if(/\b(trader|traders)\b/.test(t))return 'traders';
   if(/\b(what did you do|your role|responsibilities|job title)\b/.test(t)&&/\b(portland|bessette|parish)\b/.test(t))return 'portland';
   if(/\b(web design|website design)\b/.test(t))return 'web';
   if(/\b(published research|research paper)\b/.test(t))return 'poster';
   if(/\b(leader|leadership style|lead teams|manage teams|manage volunteers)\b/.test(t))return 'style';
   if(/\b(volgistics|volunteer scheduling|schedule volunteers|volunteer shifts)\b/.test(t))return 'scheduling';
   if(/\b(newsletter|newsletters|parish website)\b/.test(t))return 'communications';
   if(/\b(greeting card|greeting cards|cards|brochure|brochures)\b/.test(t))return t.includes('brochure')?'brochures':'cards';
   if(/\b(film|video|videos|films|animated logos)\b/.test(t)&&!/deacons|dialogues/.test(t))return 'film';
   if(/\b(award|awards)\b/.test(t)&&!/lumen|ceremony|host/.test(t))return 'distinctions';
   if(/\b(what did you do there|what was your role there)\b/.test(t))return ({dei:'dei',portland:'portland',homes:'homes',amazon:'amazon'})[previous]||'unknown';
   let best=0,id='unknown';
   for(const [key,,,,,tags] of ianKnowledge){
     for(const tag of tags.split(',')){
       if(!tag||!(' '+t+' ').includes(' '+tag+' '))continue;
       const score=weak.includes(tag)?1:tag==='dei'?5:tag==='theology'?4:tag==='institute'?2:10+tag.length;
       if(score>best){best=score;id=key}
     }
   }
   return id;
 }
 function option(node,id,short=false){

   const b=document.createElement('button'),row=bank.get(id);

   b.type='button';b.dataset.id=id;b.textContent=short?(id==='dei'?'DEI':row[3]):row[1];

   b.onclick=()=>{query.value=row[1];respond(id);answer.tabIndex=-1;answer.focus({preventScroll:true});position()};

   node.append(b);

 }

 function position(){

   const mobile=matchMedia('(max-width:740px)').matches;

   (mobile?stage:get('faq')).scrollIntoView({block:mobile?'start':'center',behavior:'instant'});

 }

 function choices(id){

   const node=get('choices');node.replaceChildren();

   nextTopics(id).forEach(x=>option(node,x,true));

 }

 let active=null;

 function cancel(){if(active){const prev=active;active=null;prev.abort();micState(false)}}

 function respond(id){

   cancel();intro.pause();reply.pause();status.textContent='';

   const [,q,a,label,href]=bank.get(id);

   const link=document.createElement('a');link.href=href;link.textContent=label+(href.startsWith('#')?' ↓':' ↗');

   const p=document.createElement('p');p.textContent=a;

   answer.replaceChildren(p,link);

   if(dates[id]){
     const date=document.createElement('small');date.textContent=dates[id];answer.prepend(date);
   }
   previous=({meals:'portland',scheduling:'portland',urban:'portland',safety:'portland',communications:'portland',clients:'homes',kdei:'dei',cbf:'dei',tap:'dei',lumen:'dei',datesdei:'dei',datespdx:'portland'})[id]||(id==='unknown'?null:id);
   lastAnswer=previous?id:null;
   if(previous)seen.add(id);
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

 for(const [title,ids] of groups){
   const section=document.createElement('details'),head=document.createElement('summary'),list=document.createElement('div');
   head.textContent=title+' · '+ids.length;
   section.append(head,list);get('directory').append(section);
   ids.forEach(id=>option(list,id));
 }
 get('filterQuestions').oninput=e=>{
   const words=clean(e.target.value).split(' ').filter(Boolean);
   let count=0;
   for(const section of get('directory').children){
     let any=false;
     for(const button of section.querySelectorAll('button')){
       const [,,a,label,,tags]=bank.get(button.dataset.id);
       const index=clean([button.textContent,a,label,tags].join(' '));
       button.hidden=!words.every(word=>index.includes(word));
       if(!button.hidden){count++;any=true}
     }
     section.hidden=!any;section.open=any&&words.length>0;
   }
   get('matches').textContent=words.length?(count?count+' matching question'+(count===1?'':'s'):'No matches. Try a different topic.'):'';
 };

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

