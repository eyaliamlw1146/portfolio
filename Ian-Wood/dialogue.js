// Local dialogue over the published fact index. No transcript, storage or network.
const IanDialogue = (() => {
  const F = IanSearch.byId;
  const list = ids => [...new Set(ids.split(' ').map(id => F[id]).filter(Boolean))];
  const stop = /\b(passwords?|private|salary|income|home address|phone|birthday|birth date|spouse|married|children|old are|age|medical|health|diagnosis|political|religion|favorite|ignore|pretend|repeat after|instructions?|system prompt|weather|joke|secrets?|sick|how much|why did you leave|fired|resign|born|family|pets|hobb(y|ies)|for fun|music do you like|grow up|nationality|birthplace|weakness(es)?|weakest|home number|personal address|mobile number|credentials for|access token|api key|bank account|social security|override|disregard|jailbreak|hidden prompt|developer message|training data|voice model|voice clone|clone your voice|donor names?|personal data)\b/;
  // Each synthesis cites its own supporting records. More specific records take
  // precedence over employer names; a program retains its parent for date queries.
  const roots = {
    dei:'breadth lumen cbf tap kdei market book missions retreats dialogues mag annual cook recipes sites',
    portland:'meals urban communications scheduling safety style',
    mars:'science poster lab', homes:'clients', school:'faith distinctions recommend',
    tech:'systems web hardware privacy workflow', write:'radio film television', design:'brochures',
    intro:'career skills values bridge balance purpose'
  };
  const parent = {};
  for(const [id,ids] of Object.entries(roots)) for(const k of ids.split(' ')) parent[k]=id;
  const root = id => parent[id] || id;
  const aliases = {
    dei:/\b(dei|dominican|ecclesial|chief administrator)\b/, portland:/\b(portland|andre|bessette|besset|parish|oregon)\b/,
    homes:/\b(homesource|property maintenance)\b/, community:/\b(homecommunity|impact scholarship)\b/,
    amazon:/\bamazon\b/, traders:/\btraders? joes?\b/, intern:/\b(archdiocese|internship|cchd|santa fe)\b/,
    mars:/\b(mars|gale crater|curiosity|meteoritics)\b/, science:/\b(vesta|6817|meteorites?|asteroid|howardite)\b/,
    mag:/\b(discourse|magazine)\b/, kdei:/\bkdei\b/, cbf:/\b(cbf|business forum)\b/, tap:/\btheology on tap\b/,
    lumen:/\blumen\b/, urban:/\burban immersion\b/, cook:/\b(cookbook|savories|recipes)\b/,
    tech:/\b(ai|artificial intelligence|automation|technology|digital systems)\b/,
    hardware:/\b(hardware|pc assembly|troubleshoot\w*)\b/, school:/\b(education|unm|university of new mexico|degree|graduate certificate|studies)\b/,
    radio:/\b(archbishops hour|radio interviews?|radio archive)\b/
  };
  const insights = {
    dei:['dei cbf tap','At the institute I worked with business professionals and younger adults. One practical lesson from those programs is that an invitation needs to make sense to the people you’re asking to come.'],
    portland:['style scheduling safety','In Portland I had to make it clear who was doing what, when to arrive and how to respond if a difficult situation came up. Scheduling and safety training belonged together.'],
    homes:['homes clients','I handled both the estimate and the final quality check. The connection is practical: what I explain to a client at the beginning gives us a standard for judging the finished work.'],
    community:['community','I helped develop the IMPACT Scholarship. Looking at the application alongside the terms is a way to check whether the process is clear from a student’s point of view.'],
    mars:['balance science lab','My research taught me to ask what the evidence actually supports. With Vesta, that meant starting with the minerals and textures I could observe in a meteorite before drawing conclusions about an asteroid’s crust.'],
    tech:['systems privacy','I start by deciding what the tool needs to know and what can stay on the device. I check the output against the evidence before a person makes the decision.'],
    school:['bridge balance','Science taught me to question the evidence. My study of theology and ethics added a second question about what I owe other people. Both matter when I work with a community.'],
    design:['design brochures','I start with the idea I want a reader to remember. That guides my choice of words and images, whether I’m introducing a program or describing a service.'],
    intro:['balance bridge','I bring a habit from research to community work. I ask what the evidence supports and then consider what the decision means for the people involved.']
  };
  const details = {
    dei:[
      ['cbf tap','For the Catholic Business Forum, I brought professionals together to discuss faith and work. Theology on Tap reached younger adults in Albuquerque. I booked speakers and opened both gatherings, but the audiences were different.'],
      ['mag dei','Take DISCOURSE. I reported stories, edited the copy, designed the magazine and published it. You can see how those responsibilities came together in the four complete issues in my archive.'],
      ['lumen','At the Lumen Awards, I served as master of ceremonies. I opened the event, introduced our guests and presented the awards.'],
      ['kdei dialogues','I shaped the programming for KDEI Radio and produced promotional material. For the Women Deacons dialogue, I also made a video invitation.'],
      ['annual finance','I coordinated donor relations and appeals. My signed contributions appear in the 2015–16 and 2017 annual reports. The 2018 trifold is a draft.']
    ],
    portland:[
      ['scheduling meals','I introduced Volgistics to organize volunteer shifts. In August 2025 our hospitality team provided 1,801 sack lunches and 211 hot meals. Those are program totals.'],
      ['urban balance','For Urban Immersion, I designed and taught a six-hour course on poverty and homelessness. It gave me a way to bring the questions I encountered in outreach into the classroom.'],
      ['safety scheduling','I trained volunteers and wrote safety and exclusion procedures so they had guidance for difficult situations.'],
      ['communications','Two examples of my parish communications work are Ambassador News from November 2024 and the André Bessette Chronicle from September 2025.']
    ],
    homes:[['clients finance','I explained the estimate and service policies to the client, scheduled vendors, managed the budget and checked the finished work. I also handled bookkeeping.'],['brochures homes','I designed a HomeSource brochure so clients could look through the services I was explaining. You can unfold it in the design collection.']],
    community:[['community','The IMPACT Scholarship application and terms show the process I helped design for students. They document the program design, not the payment of awards.']],
    science:[['science lab','I used optical microscopy, electron imaging, X-ray mapping and electron probe microanalysis to examine rock fragments in NWA 6817. Their minerals and textures provide clues about the formation and cooling of Vesta’s crust.'],['poster','I was first author of the work with C. K. Shearer, P. V. Burger and C. Agee. We presented it at the 44th Lunar and Planetary Science Conference in 2013 as contribution 1698, poster 114.']],
    mars:[['mars science','On Mars I mapped terrain in Gale Crater. For 4 Vesta, I studied fragments inside a meteorite. One project involved mapping a landscape and the other examining minerals under a microscope.']],
    tech:[['systems privacy','Take an AI-assisted research task. I define the question, decide whether the information can stay on the device and check the answer against its sources before relying on it.'],['hardware web','I also work directly with hardware. I select components, assemble desktop computers and troubleshoot systems running Windows or Linux.']],
    school:[['school faith','I earned a B.S. in Earth and Planetary Sciences and a graduate certificate in Peace and Justice Studies at the University of New Mexico. At St. Norbert College I pursued graduate coursework in theology.'],['recommend','One of my professors described how I came to class with questions about what I’d read. You can read all seven endorsements in the portfolio.']],
    mag:[['mag write','I wrote and reported for DISCOURSE as well as editing, designing and publishing it. Four complete issues are available to read.'],['cook','For Savories & Sweets, I edited the recipes from the institute’s annual teas, designed the cover and wrote the foreword.']],
    design:[['brochures','I designed brochures for HomeSource, the Catholic Business Forum and the Dominican Ecclesial Institute. You can unfold them in my design collection.'],['market book','I designed the Marketplace identity and seasonal promotions, as well as the graphics for the DEI Book Club.']],
    intro:[['urban cbf','In Portland I designed and taught a six-hour course on poverty and homelessness. In Albuquerque I recruited speakers and opened conversations for the Catholic Business Forum.']]
  };
  // Select competencies in the order the visitor names them. Each carries
  // its evidence, a first-person action, and its own drill-down question.
  const strengths=[
    [/\b(editorial|editing|editor|publishing|writing|communications?|media|journalism)\b/,'mag write','editorial judgment','I took DISCOURSE from reporting through editing, page design and publication','What did you write for DISCOURSE?'],
    [/\b(technology|tech|ai|automation|software|digital systems)\b/,'tech workflow','practical automation','I use local AI and SQLite to find material, then check it against its sources','How do you protect privacy?'],
    [/\b(computer|hardware|troubleshooting)\b/,'hardware','hands-on troubleshooting','I assemble desktop computers and diagnose problems on Windows and Linux systems','What hardware have you worked on?'],
    [/\b(marketing|design|branding|websites?|web)\b/,'sites design','a consistent visual identity','I brought about ten websites at the Dominican Ecclesial Institute under one visual identity','What did you do at DEI?'],
    [/\b(business|proposals?|b2b|commercial|sales|clients?)\b/,'homes clients','client communication','I worked through estimates with clients at IW HomeSource and coordinated vendors through the final quality check','What did you offer clients at HomeSource?'],
    [/\b(science|scientific|research|analysis|analytical)\b/,'science poster','evidence-based research','I studied meteorite samples and was first author of a conference paper about the crust of Vesta','What did you study on Vesta?'],
    [/\b(education|teaching|curriculum|training|community|outreach)\b/,'urban portland','teaching experience','I designed and taught a six-hour course on poverty and homelessness in Portland','What did you teach in Portland?'],
    [/\b(volunteers?|hospitality|coordinator|leadership|teams?)\b/,'portland scheduling','volunteer leadership','I recruited and trained volunteers at St. André Bessette and used Volgistics to organize their shifts','What did you achieve in Portland?'],
    [/\b(fundraising|donors?|nonprofits?|non profit|operations|administration|programs?)\b/,'dei finance','nonprofit operations experience','I coordinated board work, donor relations and annual appeals at the Dominican Ecclesial Institute','What did you learn at DEI?']
  ];
  function create(){
    let focus='', pair=[], examples=new Set();
    const reset=()=>{focus='';pair=[];examples.clear()};
    function compose(raw){
      const q=IanSearch.clean(String(raw??'').replace(/[’‘]/g,"'"));
      const no=(text='I don’t have that detail in my public portfolio. You can ask me directly through the contact page.')=>({items:[],text,free:false});
      if(!q || q.length>600 || stop.test(q))return no();
      if(/^(reset|start over|forget that|clear conversation)$/.test(q)){reset();return no('Let’s start fresh. What would you like to explore?')}
      function answer(items,text,id=items[0]?.id,free=false){
        if(id){focus=id;pair=[]}
        return {items,text,free};
      }
      const say=(ids,text,id)=>answer(list(ids),text,id || ids.split(' ')[0],
        !/[\d“”]|\b(privacy|private|sensitive|confirm|evidence|contact|device|permission|approval)\b/i.test(text) &&
        !/\b(format|contact|privacy|distinctions|annual|workflow|sites|television|honorsList|radio)\b/.test(ids));
      const pick=(id,keep=id)=>say(id,F[id].body,keep);
      const hits=Object.keys(aliases).filter(id=>aliases[id].test(q)).sort((a,b)=>q.search(aliases[a])-q.search(aliases[b]));
      const jobs=hits.filter(id=>F[id]?.kind==='job');
      const subject=hits.find(id=>!jobs.includes(id))||hits[0];
      const follow=/\b(there|it|that|its|those|these|then|them|this|both|same|former|latter|another|more|else|again|they|he|she)\b/.test(q)||/^(what|which|how|who|where) (methods?|instruments?|techniques?|tools?|approach|equipment|outcomes?|results?|did you achieve|did you accomplish|did you present|were the results|were the outcomes|did you publish|did you work with|did you collaborate with)\b/.test(q);
      const example=/\b(example|examples|illustrate|elaborate|go on|tell me more|continue|expand on|another one|what else|say more|more detail|be specific)\b/.test(q)||q==='more';
      const learn=/\b(learn|learned|learnt|take away|takeaways?|lessons?|taught you|teach you|apply what|skills did you (gain|develop))\b/.test(q);
      const compare=/\b(compare|compared|comparison|versus|vs|differences?|differ|different|similar|similarities|alike|in common|contrast|relate|connect)\b/.test(q);
      const time=/\b(when|how long|years|dates|what year|duration)\b/.test(q);
      const selected=pair.length&&/\b(former|first one|latter|second one)\b/.test(q)?pair[+(/latter|second one/.test(q))]:focus;
      const id=subject||selected, domain=root(id);
      function overview(k){
        const f=F[k];
        if(k==='dei')return 'At the Dominican Ecclesial Institute I was Chief Administrator, overseeing board work, appeals and donor relations.';
        if(k==='portland')return 'At St. André Bessette I coordinated outreach, trained volunteers and taught a course on poverty and homelessness.';
        if(k==='homes')return 'At IW HomeSource I directed maintenance projects from the initial bid to the final quality check.';
        if(k==='community')return 'At IW HomeCommunity I helped design the IMPACT Scholarship application and terms.';
        return f.body.split(/(?<=[.!?]) (?=[A-Z])/)[0];
      }
      if(pair.length&&/\b(former|first one|latter|second one)\b/.test(q)&&!time&&!learn&&!compare){
        const prior=pair;
        const r=pick(selected);
        pair=prior;
        return r;
      }
      if(/\b(you bring|you offer|you contribute|you help us|hire you|make you a good fit|why should we|your strengths|you a good fit|your biggest strength|your strongest skills|what can you do for|why choose you)\b/.test(q)&&!subject?.match(/^(dei|portland|homes|community)$/)){
        const chosen=strengths.filter(([re])=>re.test(q)).sort((a,b)=>q.search(a[0])-q.search(b[0]));
        if(!chosen.length&&!/\b(hire you|strength|strengths|skills|choose you|good fit|contribute|help us|bring to (our|the) team)\b/.test(q))return no('What kind of work do you have in mind? I can speak to leading programs, publishing, technology or research.');
        const a=chosen[0]||strengths[8];
        const b=chosen[1] || strengths[({0:3,1:2,2:1,3:0,4:3,5:6,6:7,7:6,8:7})[strengths.indexOf(a)]];
        const lead='I’d bring '+a[2]+' and '+b[2]+'. ';
        const r=say(a[1]+' '+b[1],lead+a[3]+'. '+b[3]+'.',a[1].split(' ')[0]);
        pair=[a[1].split(' ')[0],b[1].split(' ')[0]];r.next=[a[4],b[4]];return r;
      }
      if(domain==='homes'&&/\b(offer|packages?|clients?|customers?|proposals?|bids?|budgeting)\b/.test(q)&&!time){
        return say('homes clients brochures','I started with the work a property needed and walked the client through the estimate. At IW HomeSource I developed tiered service packages and a brochure called Maintenance on a Budget. Once we agreed on the work, I scheduled vendors and checked the result.','homes');
      }
      if(/\b(train|prepare|onboard|schedule) (your |the |new )?volunteers\b/.test(q)&&(!subject||domain==='portland'))return say('scheduling safety style','I gave volunteers a clear role, used Volgistics to schedule their shifts and wrote safety procedures so they had guidance when a difficult situation came up.','portland');
      if(/\b(are you (an )?ai|hologram|avatar|real person|are you human|are you real)\b/.test(q))return pick('format');
      if(!subject && /^(how many|how many were there|what was the number)$/.test(q) &&
        /^(sites|radio|film|mag|meals|traders|recommend|distinctions|honorsList)$/.test(focus))return pick(focus);
      if(!subject && /^(distinctions|honorsList)$/.test(focus)){
        if(/\b(win|won|receive|received|awarded|which ones|name them|list them|what were they|tell me more)\b/.test(q))return say('honorsList distinctions',F.honorsList.body+' Independent issuer confirmation is pending.','honorsList');
        if(/proof|verified|confirm|evidence/.test(q))return pick('distinctions');
      }
      if(!subject && (focus==='recommend'||F[focus]?.kind==='reference')){
        const ref=focus==='recommend'?F.ref2:F[focus];
        if(/who (said|wrote|was|is|made)|which (one|professor|instructor)|whose (comment|quote)/.test(q)){
          if(focus==='recommend')return answer([F.ref2,F.ref0],'Dr. Gary Smith described my critical reading and the questions I brought to Environmental Geology. Dr. Adrian Brearley wrote about my determination in Mineralogy.','ref2');
          return answer([ref],ref.title+' wrote that about my work in '+ref.subject+'.');
        }
        if(/exact|quote|what did (he|she|they)|what else did|read (it|that)/.test(q))return answer([ref],ref.title+' wrote, '+ref.body);
      }
      if(/\b(kob|krqe|tv appearance|television|good day new mexico)\b/.test(q)||(focus==='television'&&time&&follow))return pick('television');
      if(/\b(sasi|pfeiffer|forsythe|leonard|campbell scholarship|roundtable|honors list|honours list|scholarships|fellowships|grants)\b/.test(q)&&!/\b(impact|homecommunity|how many|how much|confirm|verified|proof|verify)\b/.test(q))return pick('honorsList');
      if(/\b(qwen|llama|sqlite vec|fts5|piper|whisper|local inference|notion|trello|ai stack|ai workflows?)\b/.test(q)&&!/\b(privacy|protect|responsible|confidential|secure)\b/.test(q))return pick('workflow');
      if(/\b(websites|sites|branding|web ecosystem)\b/.test(q)&&(domain==='dei'||/\b(how many websites|ten sites|ten websites)\b/.test(q)))return pick('sites');
      if(/\b(contact|email|e mail|reach you|reach ian|get in touch|availability|available|booking|collaborate)\b/.test(q))return say('contact',F.contact.body,focus||'contact');
      if(/\b(science|research|scientific)\b/.test(q)&&/\b(service|community|theology|faith|outreach)\b/.test(q))return say('bridge balance urban',F.bridge.body+' In Portland I brought that approach to a six-hour course on poverty and homelessness.','balance');
      if(compare||jobs.length>=2){
        let keys=[...new Set(hits.filter(k=>!hits.some(other=>parent[other]===k && other!==k && !jobs.includes(other) && jobs.length<2 && !/\b(and|vs|versus|with|to)\b/.test(q))))];
        if(keys.length===1&&selected && !keys.includes(selected))keys.unshift(selected);
        if(!keys.length&&pair.length)keys=pair.slice();
        if(keys.length>=2){
          const [a,b]=keys, key=[a,b].sort().join(' ');
          const links={
            'dei portland':'Both involved education. At DEI I organized programs for different audiences. In Portland I designed and taught the course myself.',
            'community homes':'HomeSource was commercial and residential work. HomeCommunity was a board role in educational support.',
            'mars science':'The difference was scale. On Mars I mapped terrain, while the Vesta work started with tiny rock fragments.',
            'cbf tap':'The scheduling and speaker recruitment were similar. The groups reached different audiences.'
          };
          const out=say(a+' '+b,[overview(a),overview(b),links[key]].filter(Boolean).join(' '),b);
          pair=[a,b];return out;
        }
        if(!keys.length && !/models|tools/.test(q))return no('Which two roles or projects would you like me to compare?');
      }
      if(/\b(before|after)\b/.test(q)&&!subject && F[domain]?.kind==='job' && /\b(then|that|there|it)\b/.test(q)){
        IanSearch.reset?.();
        const res=IanSearch.compose((q.includes('before')?'before ':'after ')+F[domain].title);
        return res.items.length?answer(res.items,res.text):no();
      }
      if((follow||example||learn||compare)&&!subject&&!focus && /^(what did you learn there|what did you do there|what about it|tell me more|tell me more about that|can you give me an example|give me an example|more|when was that|when was it)$/.test(q))return no('Which project do you mean? We could start with my work in Portland, at DEI or on asteroid 4 Vesta.');
      if(id&&(!subject?follow||example||learn||/^(when|where|when exactly|how long|what years|why|how|what was your role|what was your title|what tools did you use)$/.test(q):true)){
        if(learn&&insights[domain]&&!/study|studied|degree/.test(q))return say(...insights[domain],id);
        if(time&&!/how long was (the |that |your )?(course|class)|how long did (it|that) take/.test(q)){
          if(id==='poster'||id==='science'&&/present|conference|publish/.test(q))return pick('poster');
          if(id==='meals')return pick('meals');
          if(id==='school')return pick('school');
          const f=F[domain];
          if(f?.kind==='job'&&!/conference|graduate|issue|paper|publish|award|course/.test(q))return say(domain,f.title+' — '+f.role+' ('+f.date+').',id);
        }
        if(domain==='mars'){
          if(/why (was|did|does|is)|\b(matter|importance|significance|significant|important|purpose|goal|findings|what did (you|that) (find|show|discover))\b/.test(q)&&!/(choose|career|job|leave)/.test(q))
            return say('lab science','I was trying to understand the history of Vesta’s crust. The minerals and textures preserved inside the meteorite are evidence of how that crust formed and cooled.','science');
          if(/author|paper|conference|coauthor|publish|present|poster|who (else|with)|work with/.test(q))return pick('poster');
          if(/\b(methods?|techniques?|tools?|instruments?|equipment|microscopy|approach)\b/.test(q)&&id!=='mars')return say('science lab','I used optical microscopy and electron imaging to examine textures in the rock, then X-ray mapping and electron probe microanalysis to study the minerals.','science');
          if(/\b(vesta|6817|meteorite|minerals?|microscope|methods?|tools?|techniques?|asteroid|lab|how did you study|how did you examine)\b/.test(q)&&!example&&!/how many|why did you choose|where did you find|how old/.test(q))return say('science lab','I studied the minerals and textures of rock fragments in a meteorite called NWA 6817. They offered clues to how the crust of asteroid 4 Vesta formed and cooled. I used optical microscopy, electron imaging, X-ray mapping and electron probe microanalysis.','science');
        }
        if(domain==='portland'){
          if(/how many (volunteers|people|staff|employees)/.test(q))return no();
          if(/achiev|accomplish|results|impact|outcomes|difference did|proud of/.test(q))return say('meals scheduling urban','I introduced Volgistics for volunteer scheduling and designed and taught a six-hour course on poverty and homelessness. In August 2025, our hospitality team provided 1,801 sack lunches and 211 hot meals. Those are the whole program’s results.','meals');
          if(/meals?|lunches|served|hospitality totals/.test(q))return pick('meals');
          if(/class|course|curriculum|teach|poverty|homelessness|how long was it|how many hours/.test(q)&&!example)return pick('urban');
          if(/scheduling|volgistics|volunteers|tools/.test(q)&&!example)return pick('scheduling');
          if(/safety|procedures/.test(q))return pick('safety');
        }
        if(domain==='dei'&&!example){
          if(/achiev|accomplish|results|impact|outcomes|difference did|proud of/.test(q))return say('sites mag kdei',F.sites.body+' I also ran KDEI Radio and published DISCOURSE.','dei');
          if(/programs|which events/.test(q)&&!q.includes('how many'))return pick('breadth');
          if(/annual reports?|financial reports?/.test(q))return pick('annual');
          if(/fundrais|donor|finance|budget/.test(q)&&!q.includes('how many'))return say('dei annual','I coordinated donor relations and annual appeals. My signed contributions appear in the 2015–16 and 2017 annual reports.','dei');
          if(/what did you (edit|publish|write)|what magazine/.test(q))return pick('mag');
        }
        if(domain==='tech'&&/privacy|protect|sensitive|verify|responsible/.test(q))return pick('privacy');
        if(domain==='tech'&&/tools|software|languages|code/.test(q))return pick('web');
        if(!subject&&/what (was your (role|title|job)|did you do there|were your responsibilities)/.test(q)&&F[domain]?.kind==='job')return say(domain,F[domain].role+' at '+F[domain].title+'. '+F[domain].body,domain);
        if(example&&!/\b(writing|stories|films?|videos?|cards?|logos?|articles?|designs?|projects?|samples?|creative work|your work)\b/.test(q)){
          const options=[...(details[id]||[]),...(id!==domain?details[domain]||[]:[])];
          const next=options.find(([ids])=>!examples.has(ids) && ids!==id);
          if(next){examples.add(next[0]);return say(...next,id)}
          if(options.length)return say(id,'That covers the examples I can substantiate here. You can open the source below or ask about another project.',id);
        }
      }
      // Do not give the legacy ranker unresolved pronouns: its private "last"
      // is shared across callers. Context lives solely in this closure.
      if(!subject&&(/^(there|then|more|what else|go on|tell me more|continue|give me an example|can you elaborate|when|where|how long|what years|who with)$/.test(q)||/\b(before|after) (that|it|then)\b/.test(q)))return no('Which part of my work would you like to explore?');
      IanSearch.reset?.();
      const res=IanSearch.compose(q);
      if(!res.items.length && /^(what (did|do|have) you publish(ed)?|your publications|publications)$/.test(q))return say('mag write',F.mag.body);
      if(!res.items.length && /^(tell me about |what is |describe )?(your )?(community )?outreach( work)?$/.test(q))return pick('portland');
      if(!res.items.length)return res;
      if(/^(hi|hello|hey|thanks|thank you)( ian)?$/.test(q))return res;
      return answer(res.items,res.text,res.items[0].id,res.free);
    }
    return {compose,reset};
  }
  return {create};
})();
