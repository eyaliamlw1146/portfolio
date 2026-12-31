const IanSearch=(()=>{
 const facts=portfolioFacts,byId=Object.fromEntries(facts.map(f=>[f.id,f]));
 const clean=t=>t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim().replace(/\b(k )?d e (i|eye)\b/g,(_,k)=>k?'kdei':'dei').replace(/\bc b f\b/g,'cbf').replace(/\ba i\b/g,'ai').replace(/\bc v\b/g,'cv').replace(/\blinked in\b/g,'linkedin').replace(/\bhome (source|community)\b/g,'home$1').replace(/\bi w\b/g,'iw').replace(/\bsaint\b/g,'st').replace(/\bthe ology\b/g,'theology');
 const stop=new Set('a an the or in of you your yours yourself our to for have been can with it all i me my us some to does is had at did what how when why where do on about that this an these those they which as would and are were who was will be could should tell say more give please there he his him from by any has like much many out help make made their also up into through during before after do work worked working experience role project projects talk know want show most now then here compare between both take get name'.split(' '));
 function tokens(t){return [...new Set(clean(t).split(' ').filter(w=>w&&!stop.has(w)).map(w=>w.length>4?w.replace(/ies$/,'y').replace(/s$/,''):w))]}
 const has=(text,tag)=>(' '+text+' ').includes(' '+tag+' ');
 let index;const buildIndex=()=>facts.map(f=>({f,cleanTitle:clean(f.title),tags:f.terms.split(',').concat(f.title).map(clean).filter(Boolean),title:new Set(tokens(f.title+' '+(f.role||''))),words:new Set(tokens(f.body+' '+(f.date||'')))}));
 const jobs=['portland','amazon','homes','dei','intern','mars','traders','community'].map(k=>byId[k]);
 const named={dei:/\b(dei|dominican|ecclesial|chief administrator)\b/,portland:/\b(portland|andre|bessette|besset|parish|oregon)\b/,amazon:/\bamazon\b/,traders:/\btraders? joes?\b/,homes:/\bhomesource\b/,community:/\bhomecommunity\b/,intern:/\b(cchd|archdiocese|internship|santa fe)\b/,mars:/\b(mars|meteoritics|gale crater)\b/};
 const parent={urban:'portland',scheduling:'portland',meals:'portland',safety:'portland',communications:'portland',clients:'homes',breadth:'dei',mag:'dei',annual:'dei',science:'mars',lab:'mars',poster:'mars'};
 function owner(f){return f?.kind==='program'?byId.dei:byId[parent[f?.id]]||f}
 const relatives={dei:['breadth','lumen','kdei','mag'],portland:['meals','urban','scheduling','safety'],school:['faith','science','recommend'],intro:['career','school','purpose'],tech:['web','privacy','systems'],design:['cards','brochures','cook'],science:['lab','poster','mars'],career:['portland','dei','amazon'],skills:['style','tech','lumen'],homes:['clients','brochures'],radio:['kdei'],write:['mag','cook'],purpose:['values','bridge'],values:['purpose','style']};
 const dates=f=>f.date.replace('Board service · ','').replace(/^Began in /,'');
 const years=f=>f.date.match(/\d{4}/g).map(Number),start=f=>years(f)[0],end=f=>years(f).at(-1);
 function position(f){
   const when=dates(f),date=when.includes(' – ')?'From '+when.replace(' – ',' to '):f.id==='intern'?'Starting in '+when:'In '+when;
   return date+', I served as '+f.role+' at '+(f.id==='mars'||f.id==='dei'||f.id==='intern'?'the ':'')+f.title.replace(/\.$/,'')+'.';
 }
 const abbrevWord=/(?:^|[\s(“"‘'·—-])(?:St|Fr|Dr|Mr|Mrs|Ms|Rev|Sr|Jr|Prof|Hon|vs|etc|No|Vol|Inc|Co|Ltd|Mt|Ft)\.$/i;
 const abbrevInit=/(?:^|[\s(“"‘'·—-])(?:(?:[A-Za-z]{1,2}\.){2,}|[A-Z]\.)$/;
 function firstSentence(text){
   const s=String(text||'').trim();
   const re=/([.!?])(?:[”"’')]+)?(?=\s+|$)/g;
   for(const m of s.matchAll(re)){
     const head=s.slice(0,m.index+1);
     if(m[1]==='.'&&(abbrevWord.test(head)||abbrevInit.test(head)))continue;
     return s.slice(0,m.index+m[0].length);
   }
   return s;
 }
 const sentence=f=>firstSentence(f.body);
 const groups={films:'film',dei:'DEI',community:'community',homesource:'HomeSource',cards:'greeting card',evidence:'confirmed evidence'};
 function describe(f,short=false){
   if(f.kind==='reference')return f.title+' wrote about my work in '+f.subject+': “'+firstSentence(f.body.replace(/^[“"]|[”"]$/g,''))+'”';
   if(f.kind==='writing'){
     if(/^article\d+$/.test(f.id))return 'In “'+f.title+'” I wrote: “'+firstSentence(f.body.replace(/^[“"]|[”"]$/g,''))+'”';
     return f.title+': '+(short?firstSentence(f.body):f.body);
   }
   if(f.kind==='project'){
     const col=groups[f.group]||(String(f.url||'').startsWith('confirmed-evidence.html')?'confirmed evidence':'portfolio');
     return 'You can open “'+f.title+'” in my '+col+' collection.';
   }
   if(f.kind==='broadcast')return 'The archive includes this broadcast: '+f.body+'.';
   if(f.kind==='job')return position(f)+' '+(short?sentence(f):f.body);
   return short?sentence(f):f.body;
 }
 function rank(q){
   const words=tokens(q);
   return (index??=buildIndex()).map(({f,cleanTitle,title,tags,words:body})=>{
     let hit=0;
     for(const tag of tags)if(!(words.length&&['work','experience','career','background','employment','know','roles','jobs','about you','write'].includes(tag))&&tag.length>1&&has(q,tag))hit=Math.max(hit,10+Math.min(10,tag.length*.32)+tag.split(' ').length);
     let score=hit+words.reduce((n,w)=>n+(title.has(w)?4:body.has(w)?1.65:0),0);
     if(['project','broadcast','writing'].includes(f.kind)){
       const overlap=words.filter(w=>title.has(w)).length;
       score=has(q,cleanTitle)?(f.kind==='project'&&!/film|design|video|logo|watch|view|show me|cards/.test(q)?9:39):overlap>=2?overlap*6:0;
     }
     if(f.kind==='program'&&q==='dei')score=0;
     return {f,score}
   }).sort((a,b)=>b.score-a.score)
 }
 let last=[],used=new Set();
 function compose(raw){
   const q=clean(raw),prev=last[0],focus=owner(prev);let cachedRank;const getRanked=()=>cachedRank??=rank(q);
   const employers=Object.entries(named).filter(([,re])=>re.test(q)).map(([id])=>byId[id]);
   const follow=/\b(there|that|then|those|it|them|this|he|she|more|else|same)\b/.test(q)||/^(when|where|why|how long|what years|who with)$/.test(q);
   const time=/\b(when|duration|how long|years|dates|timeline|what year)\b/.test(q);
   function result(items,text,free=true){
     items=[...new Set(items.filter(Boolean))];
     last=items;items.forEach(f=>used.add(f.id));
     return {items,text:text||items.map(f=>describe(f,items.length>1)).join(' '),free};
   }
   const pick=(...ids)=>result(ids.map(k=>byId[k]));
   const unsure=()=>result([],'I don’t have that detail in my public portfolio. You can ask me directly through my contact page.',false);
   if(!q||/\b(password|private|salary|income|home address|phone number|birthday|birth date|spouse|married|children|old are|age|medical|health|diagnosis|political|religion|favorite|ignore|pretend|repeat after|instructions|system prompt|weather|joke|secret|sick|how much|why did you leave|fired|resign|where were you born|born|family|pets|hobby|hobbies|for fun|music do you like|grow up|nationality|birthplace|weakness|weaknesses|weakest)\b/.test(q))return unsure();
   if(/\b(write|compose|draft|generate)\s+(me\s+)?(a|an)\b/.test(q)&&!/\b(resume|cv|cover letter|bio|summary|portfolio)\b/.test(q))return unsure();
   if(/\b(are you employed|currently working|current job|current position|currently employed|work now|work today|working now|currently work|employed now|last job|last position|most recent job|most recent role|latest job)\b/.test(q))
     return result([byId.portland],'The most recent position listed in my portfolio ended in January 2026. '+position(byId.portland),false);
   if(/^(what is |whats |tell me about |describe )?(your |ians )?(background|experience|personal background|professional journey)$/.test(q))return result([byId.intro,byId.school,byId.career],sentence(byId.intro)+' '+sentence(byId.school)+' '+sentence(byId.career));
   if(/\b(who designed this website|who built this website|who made this website)\b/.test(q))return unsure();
   if(/\b(most recent employer|where are you working|do you work now|where do you work|who do you work for|whats your job|what is your job|current employer)\b/.test(q)&&!employers.length)return result([byId.portland],'My latest listed position ended in January 2026. '+position(byId.portland),false);
   if(/\b(nonprofit administration|nonprofit experience|nonprofit work|nonprofit leadership|experience in nonprofits)\b/.test(q))return pick('portland','dei');
   if(q==="what have you done")return pick("career","skills");
   if(/\b(who are you|last name|first name|middle name|full name|your name|ians name|ian s name)\b/.test(q))return pick('intro');
   if(/\b(resume|cv|curriculum vitae)\b/.test(q)&&!/\b(scholarships?|fellowships?|grants?|awards?)\b/.test(q))return result([byId.resume,byId.employers],byId.resume.body,false);
   if(/\blinkedin\b/.test(q))return result([byId.linkedin,byId.employers],byId.linkedin.body,false);
   if(/\b(github|git hub|git repo|repositories|code samples?|source code)\b/.test(q))return result([byId.web,byId.contact],'My public portfolio does not list a separate GitHub profile. You can review my web, hardware, and AI systems work on my technology page, or reach out through my contact page for more details.',false);
   if(/\b(employers? page|for employers|recruiter|recruiters|hiring manager|hiring page|hiring packet|hiring overview)\b/.test(q)||(/\bhiring\b/.test(q)&&!/\bare you hiring\b/.test(q)))return result([byId.employers,byId.resume],byId.employers.body,false);
   if(/\b(target roles?|ideal role|next role|what (kind of |types? of )?(roles?|jobs?|positions?) (are you|do you|would you)|which (roles?|positions?) (are you|do you|would you)|(roles?|jobs?|positions?) (are you|you are) (looking|targeting|seeking|interested|open)|looking for (a |what )?(role|roles|position|positions))\b/.test(q))return result([byId.employers,byId.contact],'My portfolio highlights work in nonprofit operations, volunteer coordination, communications, editorial publishing, and applied technology. You can review selected work on my employers page or reach out directly to discuss specific roles.',false);
   if(/\b(relocat(e|ion|ing)|willing to move|open to moving|remote work|work remotely|hybrid work|on site|onsite|in person)\b/.test(q))return result([byId.contact,byId.employers],'I’m based in the Minneapolis area of Minnesota. Please contact me directly to discuss relocation, remote, or on-site logistics for a specific opportunity.',false);
   if(/\b(start date|when can you start|when could you start|how soon can you start|when are you available|notice period|available to start|availability to start)\b/.test(q))return result([byId.contact,byId.employers],'I don’t list a fixed start date in my public portfolio. Please contact me directly to discuss current availability and timing.',false);
   if(/\b(skills? (page|directory|index|list)|all skills|full skills|searchable skills|291 skills)\b/.test(q))return result([byId.skillsDirectory,byId.skills],byId.skillsDirectory.body,false);
   if(/\b(looking for work|how can i hire|how do i hire|open to work|looking for a job|are you hiring|can i hire)\b/.test(q))return result([byId.contact,byId.employers],'Please contact me directly about availability. '+byId.contact.body,false);
   if(/\b(see your work|find your work|view your work|your website|see the portfolio|see your portfolio)\b/.test(q))return result([{id:'work',title:'Explore my work',url:'index.html#sphere'}],'Open the rotating collection to explore my work by subject, from design and film to research and writing.',false);
   if(/\b(what is dei|what does dei stand for|what was dei)\b/.test(q)&&/\b(marketplace|market place|dialogues|missions|book club|bookclub|retreats)\b/.test(q))return pick(/market/.test(q)?'market':/dialog/.test(q)?'dialogues':/missions/.test(q)?'missions':/retreat/.test(q)?'retreats':'book');
   if(/\b(code|programming|coding|computer languages)\b/.test(q))return pick('web');
   if(/\b(ai|artificial intelligence|automation)\b/.test(q)&&!/privacy|protect|verify|responsible|avatar|hologram|are you|human/.test(q))return pick('tech');
   if(/\b(science|research|scientific)\b/.test(q)&&/\b(faith|service|community|theology|outreach)\b/.test(q))return result([byId.bridge,byId.balance,byId.urban],byId.bridge.body+' '+sentence(byId.urban));
   if(/\b(education|academic background)\b/.test(q)&&/\b(experience|career|jobs|work history)\b/.test(q))return result([byId.school,byId.career,byId.portland],byId.school.body+' '+sentence(byId.career)+' '+position(byId.portland));
   if(/\b(technology|digital systems|technical|tech)\b/.test(q)&&!employers.length&&!/workflow|problem|privacy/.test(q))return result([byId.web,byId.hardware,byId.tech],sentence(byId.web)+' '+sentence(byId.hardware)+' '+sentence(byId.tech));
   if(/\b(fundraising|fund raising|budget|budgets|financial|donors|donor|fundraiser|bookkeeping)\b/.test(q))return result([byId.finance,byId.annual],byId.finance.body+' '+sentence(byId.annual));
   if(/\b(event planning|event management|organize events|organizing events|coordinate events|speakers|guest speakers|public speaking|speaking experience|facilitation)\b/.test(q)&&!/lumen|tap|cbf/.test(q))
     return result([byId.lumen,byId.cbf,byId.tap],'At the annual Lumen Awards, I gave the opening address, introduced special guests and presented awards as the official MC. For CBF Network and Theology on Tap, I scheduled each event, recruited speakers and opened the conversation.');
   if(/\b(new mexico|albuquerque)\b/.test(q)&&!/(university|unm|research|degree|college|school|study|education|graduate|role at|dei)/.test(q))return pick('dei','intern','mars');
   if(/\b(schooling|educated|academic training)\b/.test(q))return pick('school','faith');
   if(/\b(what do you know about|do you know|experience with)\b/.test(q)&&getRanked()[0].score<8)return unsure();
   if(/^(hi|hello|hey|hi ian|hello ian|hey ian|how are you( today)?|how are you doing( today)?|good morning|good afternoon|good evening)$/.test(q))return result([byId.intro],'Hello, I’m Ian Wood. I’m glad you’re here. What would you like to know about my work?',false);
   if(/^(hi|hello|hey|hi ian|hello ian|hey ian|ian|ian wood|who are you|whats your name|what is your name|what do you do|what do you do for a living|who is ian wood|tell me about yourself|tell me about ian|tell me about ian wood|tell me about you|how are you|introduce yourself)$/.test(q))return pick('intro');
   if(/^(thanks|thank you|thanks ian|thank you ian)$/.test(q))return result([],'You’re welcome. I’m glad you stopped by.',false);
   if(/\b(contact|email|e mail|reach you|reach ian|get in touch|available|availability|booking|hire you for|collaborate|work with you)\b/.test(q))return pick('contact');
   if(/\b(where (are you|is ian) (based|located|from)|where do you live|what city|what state|where are you|where does ian live)\b/.test(q)&&!employers.length)return pick('location');
   if(/\b(real person|are you real|are you (an )?ai|hologram|avatar|human or|how do you work|are you human)\b/.test(q))return pick('format');
   if(prev&&/^(tell (me|us) more( about (that|it|this))?|go on|what else|more|give me an example|can you elaborate|continue)$/.test(q)){
     const next=[...(relatives[prev.id]||[]),...(relatives[focus.id]||[])].find(id=>!used.has(id));
     if(next)return pick(next);
     const sibling=facts.find(f=>f.kind===prev.kind&&f.kind!=='topic'&&!used.has(f.id)&&(!prev.group||prev.group===f.group));
     if(sibling)return pick(sibling.id);
     return result([prev],'That covers what I have on '+prev.title+'. You can explore the source below.',false)
   }
   if(/\b(before|after)\b/.test(q)&&(employers.length||focus?.kind==='job')){
     const f=employers[0]||focus,older=/\bbefore\b/.test(q);
     const options=jobs.filter(j=>j!==f&&j.id!=='community'&&(older?start(j)<start(f):start(j)>start(f))).sort((a,b)=>(older?-1:1)*(start(a)-start(b)));
     if(!options.length)return unsure();
     const j=options[0];return result([j,f],position(j)+' '+position(f),false);
   }
   if(employers.length===1&&/\b(what does|what is|whats|what was|stand for|mean)\b/.test(q)&&/\bdei\b/.test(q)&&!/(role|job|duties|programs|mission|dialogue|market|book|radio|lumen|tap|club|do at|title|responsibilit)/.test(q))
     return result([byId.dei],'DEI in my portfolio stands for the Dominican Ecclesial Institute in Albuquerque. '+position(byId.dei),false);
   if(/\b(degree|graduate|graduated|graduation|education|educational background|qualifications|study|college|school|unm|university|major|bachelors|masters|certificate|academic background|go to school)\b/.test(q)&&!employers.length&&!/research|volunteer|course|professor|reference|testimonial|endorse|scholarship|award|conference/.test(q)){
     if(/theology|norbert|masters/.test(q))return pick('faith');
     return time?pick('school'):result([byId.school,byId.faith],byId.school.body+' '+sentence(byId.faith));
   }
   if(/\b(what about|how about|tell me about)\b/.test(q)&&employers.length===1&&tokens(q).length<3){
     const top=getRanked()[0];
     if(top.f===employers[0]||(top.f.kind!=='program'&&top.score<15))return pick(employers[0].id);
   }
   if(/\b(what did you do there|what was your role there|what was your title|what did you do there exactly|what was your job there)\b/.test(q)&&focus?.kind==='job')return pick(focus.id);
   if(time&&!employers.length&&follow&&focus?.id==='school')return pick('school');
   if(time&&!/conference|graduate|present|course|class|teach|paper/.test(q)){
     const js=employers.length?employers:follow&&focus?.kind==='job'?[focus]:[];
     if(js.length)return result(js,js.map(position).join(' '),false);
   }
   if(employers.length>=2){
     const pair=employers.slice(0,2).sort((a,b)=>q.search(named[a.id])-q.search(named[b.id]));
     return result(pair,pair.map(f=>position(f)+' '+sentence(f)).join(' '));
   }
   if(/\b(organizations|where have you worked|where did you work|employment history|work history|previous jobs|employers|companies|jobs have you|career history|work experience|professional experience|career|professional background)\b/.test(q)&&!employers.length&&!/change|transition|path|\d{4}/.test(q)){
     return result(jobs,'My portfolio lists seven professional and research roles and one board position. My background includes nonprofit leadership, business operations, retail and research. '+jobs.map(j=>j.title+' ('+j.date+')').join(' · ')+'.',false)
   }
   const year=q.match(/\b(?:19|20)\d\d\b/);
   if(year&&!/publication|annual|broadcast|conference|graduat|magazine|report|issue/.test(q)){
     const matches=(employers.length?employers:jobs).filter(f=>start(f)<=Number(year[0])&&end(f)>=Number(year[0]));
     return matches.length?result(matches,matches.map(position).join(' '),false):unsure()
   }
   if(/\b(how many|number of)\b/.test(q)){
     if(/skills?|competenc(?:y|ies)/.test(q))return pick('skillsDirectory');
     if(/meals|lunches/.test(q))return pick('meals');
     if(/interviews|broadcasts|recordings/.test(q))return pick('radio');
     if(/films|videos|commercials/.test(q))return pick('film');
     if(/cards/.test(q))return pick('cards');
     if(/endorsements|professors|references/.test(q))return pick('recommend');
     if(/magazines|issues/.test(q))return pick('mag');
     if(/stores|states/.test(q))return pick('traders');
     if(/scholarships|fellowships/.test(q))return pick('distinctions');
     if(/hours/.test(q)&&/class|course|immersion/.test(q))return pick('urban');
     return unsure()
   }
   if(/\b(writing|articles|manuscripts|what have you written|what did you write|writing samples)\b/.test(q)&&getRanked()[0].f.kind!=='writing'){
     const works=facts.filter(f=>f.kind==='writing');
     return result([byId.write,...works],byId.write.body+' Titles include '+works.slice(0,3).map(f=>'“'+f.title+'”').join(', ')+'.',false)
   }
   if(/\b(what programs|which programs|programs at dei|dei programs|programs did you|what events)\b/.test(q))return pick('breadth');
   if(/\b(cbf|business forum)\b/.test(q)&&/\btap\b/.test(q))return result([byId.cbf,byId.tap],'I scheduled the events, recruited speakers and opened each gathering for both programs. CBF Network brought business professionals together to discuss faith and work. Theology on Tap was our outreach to younger generations in Albuquerque.');
   if(/\b(how can you help|how can you contribute|what can you offer|why hire|why should|what can you bring|strongest skills|what are your skills|what can you do|good at|skill set|strengths|unique|sets you apart)\b/.test(q)||q==='skills')return result([byId.skillsDirectory,byId.skills,byId.urban,byId.cbf],sentence(byId.skills)+' '+sentence(byId.skillsDirectory)+' '+sentence(byId.urban));
   if(/\b(what did you do|what was your job|responsibilities|your role|job title|what skills|did you work)\b/.test(q)&&employers.length&&!/lumen|network|tap|market|mission|dialogue|radio|cbf|book club/.test(q))return pick(employers[0].id);
   if(/\b(leadership style|type of leader|kind of leader|manage people|lead a team)\b/.test(q))return pick('style');
   if(/\b(impact|outcomes|results|achievement|achievements|accomplishment|accomplishments|proud of)\b/.test(q)&&!q.includes('scholarship'))return result([byId.meals,byId.urban],byId.meals.body+' '+sentence(byId.urban));
   if(/\b(portfolio|your work|work samples|examples of your work)\b/.test(q)&&getRanked()[0].score<7)return result([byId.design,byId.write,byId.science],'You can explore my visual design, read my published writing, or look at my research on asteroid 4 Vesta.',false);
   if(/\b(say|references|professors|endorsements|recommendations)\b/.test(q)&&/professor|endorsement|reference|recommendation|others/.test(q)&&getRanked()[0].f.kind!=='reference'){
     const refs=facts.filter(f=>f.kind==='reference');
     return result([byId.recommend,...refs],byId.recommend.body+' '+describe(refs[0]),false)
   }
   const clauses=q.split(/\b(?:and|versus|vs|compared to)\b/).filter(Boolean);
   const singles=clauses.map(s=>rank(s.trim())[0]).filter(o=>o.score>9).map(o=>o.f);
   if(clauses.length>1&&new Set(singles).size>1&&!/peace and justice|earth and planetary|savories and sweets|science and (faith|theology)|faith and science|theology and science/.test(q))return result([...new Set(singles)].slice(0,3));
   let {score,f}=getRanked()[0];
   if(score<4||(!tokens(q).length&&score<10))return unsure();
   if(/\b(what can you tell me about|tell me about|who is)\b/.test(q)&&score<8&&!employers.length)return unsure();
   if(f.kind==='project'||f.kind==='reference'||f.kind==='writing'||f.kind==='broadcast')return result([f],describe(f),false);
   if(['film','cards','design'].includes(f.id)&&/examples|which|show|list|see|what/.test(q)){
     const set=facts.filter(a=>a.kind==='project'&&a.group===({film:'films',cards:'cards',design:'dei'})[f.id]).slice(0,3);
     return result([f,...set],f.body+' A few examples are '+set.map(a=>'“'+a.title+'”').join(', ')+'.',false)
   }
   if(employers.length&&employers[0]!==f&&f.kind!=='program'&&score<15)return pick(employers[0].id);
   return result([f])
 }
 return {compose,byId,clean,firstSentence,describe,reset(){last=[];used.clear()}}
})();
