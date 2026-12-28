(()=>{ 'use strict';
const $=id=>document.getElementById(id),voice=$('voice')||$('landing-welcome'),bed=$('background-music')||$('landing-background'),original=$('listen')||$('welcome-sound-toggle');
function syncPressed(button,pressed){if(button)button.setAttribute('aria-pressed',String(Boolean(pressed)))}
function syncToggleGroup(buttons,matcher){const list=Array.from(buttons||[]);list.forEach(button=>{const pressed=typeof matcher==='function'?matcher(button):button===matcher;syncPressed(button,pressed)})}
function ensureStatusRegion(container,id){
 let region=id?$(id):null;
 if(!region){
  region=document.createElement('p');
  if(id)region.id=id;
  region.className='iw-sr-only';
  region.setAttribute('role','status');
  region.setAttribute('aria-live','polite');
  region.setAttribute('aria-atomic','true');
  (container||document.body).append(region);
 }
 return region;
}
function announceStatus(region,message){if(region)region.textContent=message==null?'':String(message)}
window.iwA11y=Object.assign(window.iwA11y||{},{syncPressed,syncToggleGroup,ensureStatusRegion,announceStatus});
if(voice&&bed&&original){
 const dock=document.createElement('div');dock.className='iw-audio-dock';dock.setAttribute('role','group');dock.setAttribute('aria-label','Welcome audio controls');dock.hidden=true;
 const pause=document.createElement('button');pause.type='button';const label=document.createElement('label');label.textContent='Volume';const range=document.createElement('input');range.type='range';range.min=0;range.max=100;range.value=100;range.setAttribute('aria-label','Welcome audio volume');label.append(range);dock.append(pause,label);document.body.append(dock);
 let started=false,base=bed.volume;
 function sync(){const playing=[voice,bed].some(t=>!t.paused&&!t.ended);if(playing)started=true;dock.hidden=!started;pause.textContent=playing?'Pause welcome audio':'Resume welcome audio';syncPressed(pause,playing)}
 pause.addEventListener('click',()=>original.click());range.addEventListener('input',()=>{voice.volume=Number(range.value)/100;bed.volume=base*voice.volume});for(const audio of [voice,bed])for(const e of ['play','pause','ended'])audio.addEventListener(e,sync);sync();
 const world=$('world');if(world){const place=()=>{(world.hidden?document.body:world).append(dock);dock.inert=false};new MutationObserver(place).observe(world,{attributes:true,attributeFilter:['hidden']});place()}
}
if($('welcome-sound-toggle')){const header=document.querySelector('header'),button=document.createElement('button'),world=$('world');button.type='button';button.className='iw-motion-control';button.textContent='Pause page motion';syncPressed(button,false);header.append(button);button.addEventListener('click',()=>{const paused=document.documentElement.classList.toggle('iw-motion-paused');button.textContent=paused?'Resume page motion':'Pause page motion';syncPressed(button,paused);document.dispatchEvent(new CustomEvent('iw-motion-change',{detail:{paused}}))});if(world){const place=()=>{(world.hidden?header:($('switches')||world)).append(button);button.inert=false};new MutationObserver(place).observe(world,{attributes:true,attributeFilter:['hidden']});place()}}
})()
