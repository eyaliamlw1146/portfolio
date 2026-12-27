(()=>{'use strict';
const $=id=>document.getElementById(id),voice=$('voice')||$('landing-welcome'),bed=$('background-music')||$('landing-background'),original=$('listen')||$('welcome-sound-toggle');
if(voice&&bed&&original){
 const dock=document.createElement('div');dock.className='iw-audio-dock';dock.setAttribute('role','group');dock.setAttribute('aria-label','Welcome audio controls');dock.hidden=true;
 const pause=document.createElement('button');pause.type='button';const label=document.createElement('label');label.textContent='Volume';const range=document.createElement('input');range.type='range';range.min=0;range.max=100;range.value=100;range.setAttribute('aria-label','Welcome audio volume');label.append(range);dock.append(pause,label);document.body.append(dock);
 let started=false,base=bed.volume;
 function sync(){const playing=[voice,bed].some(t=>!t.paused&&!t.ended);if(playing)started=true;dock.hidden=!started;pause.textContent=playing?'Pause welcome audio':'Resume welcome audio';pause.setAttribute('aria-pressed',String(playing))}
 pause.addEventListener('click',()=>original.click());range.addEventListener('input',()=>{voice.volume=Number(range.value)/100;bed.volume=base*voice.volume});for(const audio of [voice,bed])for(const e of ['play','pause','ended'])audio.addEventListener(e,sync);sync();
 const world=$('world');if(world){const place=()=>{(world.hidden?document.body:world).append(dock);dock.inert=false};new MutationObserver(place).observe(world,{attributes:true,attributeFilter:['hidden']});place()}
}
if($('welcome-sound-toggle')){const header=document.querySelector('header'),button=document.createElement('button'),world=$('world');button.type='button';button.className='iw-motion-control';button.textContent='Pause page motion';button.setAttribute('aria-pressed','false');header.append(button);button.addEventListener('click',()=>{const paused=document.documentElement.classList.toggle('iw-motion-paused');button.textContent=paused?'Resume page motion':'Pause page motion';button.setAttribute('aria-pressed',String(paused))});if(world){const place=()=>{(world.hidden?header:world).append(button);button.inert=false};new MutationObserver(place).observe(world,{attributes:true,attributeFilter:['hidden']});place()}}
})()
