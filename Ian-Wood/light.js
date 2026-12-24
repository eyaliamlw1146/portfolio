/* Local audio clock controls a set of mouth poses on the portrait's 3D points. */
function createSpeech(root,points,faceStart,inside){
 const voice=root.querySelector('audio')
 const base=new Float32Array(points.slice(faceStart)),live=base.slice()
 const shapes={X:[0,0,0],A:[0,-.035,0],B:[3,.025,1],C:[7,.042,.95],D:[11,0,.92],E:[8,-.14,.4],F:[4,-.22,.05],G:[2,0,.98],H:[5,.02,.78]}
 const frames=JSON.parse(root.querySelector('.visemes')?.textContent||'[]')
 const zero=shapes.X
 const lip=x=>351+Math.max(0,Math.min(1,(x-220)/36))*7+(x-255)*.04
 for(let n=inside;n<base.length;n+=8)base[n+1]=(lip(base[n]*600+252)-13)/720
 const soft=x=>Math.min(1,Math.max(0,x))
 const bones=[]
 for(let n=0;n<base.length;n+=8){
  const x=base[n]*600+252,y=base[n+1]*720+13
  const dx=(x-256)/44,dy=y-lip(x),rim=Math.max(0,1-dx*dx)
  const chin=soft((y-358)/28)*soft((464-y)/50)*soft((104-Math.abs(x-256))/45)
  const stretch=Math.exp(-(dx*dx*.7+dy*dy/560))
  const rise=dy>0?.78*rim*soft(1-dy/49)+.53*chin:-.22*rim*soft(1+dy/18)
  bones.push([rise/720,(x-256)*stretch/600,stretch,dx,dy])
 }
 let last=-1
 function update(){
  if(!voice||!frames.length)return false
  const time=voice.ended||voice.paused?-1:voice.currentTime
  if(time===last)return false
  last=time
  let lo=0,hi=frames.length
  while(lo<hi){const mid=(lo+hi)>>1;if(frames[mid][0]<=time)lo=mid+1;else hi=mid}
  const i=lo-1,pose=k=>shapes[frames[k]?.[1]]||zero
  const from=frames[i]?.[0]??0,to=frames[i+1]?.[0]??Infinity
  const ramp=Math.min(.042,(to-from)*.46)
  let a=pose(i),b=a,t=0
  if(i>=0&&time-from<ramp){a=pose(i-1);t=.5+.5*(time-from)/ramp}
  else if(to-time<ramp){b=pose(i+1);t=.5-.5*(to-time)/ramp}
  const [open,width,teeth]=a.map((v,k)=>v+(b[k]-v)*t)
  for(let n=0;n<live.length;n+=8){
   const [rise,spread,weight,dx,dy]=bones[n/8]
   live[n]=base[n]+spread*width
   live[n+1]=base[n+1]+rise*open
   live[n+2]=base[n+2]-weight*width*.042
   if(n>=inside){
    const f=base[n+6],rim=Math.max(0,1-dx*dx)
    live[n+1]=open<.65?3:base[n+1]+((f-.22)*open*rim)/720
    const tooth=f*open<Math.min(3,open*.49)*teeth&&f>.045
    const light=tooth?.42+.25*rim+.024*Math.cos(dx*28):.092+.14*f*f*rim
    live[n+3]=light;live[n+4]=light*(tooth?.94:.32);live[n+5]=light*(tooth?.86:.33);live[n+6]=0
   }
  }
  return true
 }
 return {voice,live,update,active:()=>voice&&!voice.paused&&!voice.ended}
}

;(async()=>{
const root=document.querySelector('#hologram'),canvas=root.querySelector('canvas'),photo=root.querySelector('img'),caption=root.querySelector('figcaption'),pause=root.querySelector('.motion'),replay=root.querySelector('.replay');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const depth=new Image();depth.src='media/cardigan-depth.png';
const gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:true});
const cpu=gl?null:canvas.getContext('2d');let program
function compile(type,src){
 const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
 if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s
}
if(gl){program=gl.createProgram()
gl.attachShader(program,compile(gl.VERTEX_SHADER,`
attribute vec3 pos;
attribute vec4 ink;
attribute float seed;
uniform float yaw,tilt,t,phase,px,full;
varying vec4 tint;
void main(){
 float y=pos.y;
 float a=1.-smoothstep(0.,.34,phase*1.38-.98*y);
 float drift=sin(seed*1943.0+t*.7);
 float haze=step(.986,seed);
 float k=a+haze*.14;
 vec3 v=vec3(pos.x,0.5-y,pos.z);
 v.x+=k*(sin(seed*2203.)*.45+drift*.1);
 v.y+=k*(cos(seed*2251.+t*.3)*.3-.45);
 v.z+=k*.4*drift;
 float x=v.x*cos(yaw)+v.z*sin(yaw);
 float z=v.z*cos(yaw)-v.x*sin(yaw);
 float h=v.y*cos(tilt)-z*sin(tilt);
 float p=1.+z*.16;
 gl_Position=vec4(x*2.*p,h*2.*p,-z,1.);
 gl_PointSize=px*(1.13+seed*.26+haze*.45)*p;
 float lum=dot(ink.rgb,vec3(.27,.63,.1));
 float grain=.96+.08*seed;
 vec3 col=mix(vec3(.10,.067,.033),vec3(1.,.90,.71),lum);
 col=mix(col,ink.rgb,.65)*1.07;
 col+=vec3(.27,.19,.065)*ink.a;
 col=mix(col,vec3(1.,.76,.39),haze*.8);
 float beam=exp(-abs(y-fract(t*.087)*1.65+.32)*46.);
 float lighting=.974+.038*sin(y*714.)+beam*.25;
 float fade=mix(1.-smoothstep(.72,.93,y),1.,full);
 float alpha=fade*(1.-a*.91)*mix(1.,.58,haze);
 tint=vec4(col*grain*lighting+vec3(.69,.43,.12)*a,alpha);
}`))
gl.attachShader(program,compile(gl.FRAGMENT_SHADER,`
precision mediump float;
varying vec4 tint;
void main(){
 float alpha=tint.a*(1.-smoothstep(.28,.53,length(gl_PointCoord-.5)));
 gl_FragColor=vec4(tint.rgb*alpha,alpha);
}`))
gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
gl.useProgram(program)}
await Promise.all([photo.decode(),depth.decode()])
const tmp=document.createElement('canvas');tmp.width=540;tmp.height=720;
const ctx=tmp.getContext('2d',{willReadFrequently:true});
function pixels(im){ctx.clearRect(0,0,540,720);ctx.drawImage(im,0,0,540,720);return ctx.getImageData(0,0,540,720).data}
const img=pixels(photo),relief=pixels(depth),points=[],face=[]
for(let j=0;j<707;j++)for(let i=0;i<540;i++){
 const n=(540*j+i)*4,seed=Math.random(),x=(i-252)/600,y=(j-13)/720
 if(img[n+3]<152||y<0||y>.93||Math.abs(x)>.49-Math.max(0,y-.67)*.86+seed*.03)continue
 // Sample toward the interior at the silhouette to avoid pulling in the window depth.
 const inward=i<252?4:-4
 let value=relief[n]
 if(y<.61){
  let offset=0
  if(img[n-32+3]<152||img[n+32+3]<152)offset=inward*10
  if(img[n-2160*9+3]<152)offset+=2160*8
  if(offset)value=Math.max(value,relief[n+offset]-8)
 }
 const z=(Math.max(97,Math.min(190,value))-141)/436
 let edge=0
 for(const d of [-12,12,-6480,6480])if(img[n+d+3]<140)edge=1
 const dissolve=Math.max(0,(y-.72)*4.76)
 if(Math.random()<dissolve*dissolve*.85)continue
 
 if(y>.58 && Math.abs(x)>.44-Math.random()*.07)continue
 const target=i>151&&i<361&&j>320&&j<465?face:points
 target.push(x+(Math.random()-.5)*(.0006+dissolve*dissolve*.09),y+(Math.random()-.5)*(.0006+dissolve*dissolve*.065),z,img[n]/255,img[n+1]/255,img[n+2]/255,edge,y<.6 && !edge ? seed*.983 : seed)
}
const faceStart=points.length
for(const value of face)points.push(value)
const inside=face.length
if(root.querySelector('audio')){
 for(let i=213;i<=299;i++)for(let j=0;j<=16;j++){
  const y=351+Math.max(0,Math.min(1,(i-220)/36))*7+(i-255)*.04
  const z=(Math.max(97,Math.min(190,relief[(540*Math.round(y)+i)*4]))-141)/436
  points.push((i-252)/600,3,z,.1,.03,.03,j/16,.4)
 }
}
if(cpu)for(let i=faceStart;i<points.length;i++)points[i]=Math.fround(points[i])
const speech=createSpeech(root,points,faceStart,inside)

const standingView=document.getElementById('standingView')
const buttons=standingView.querySelectorAll('button')
let full=false,standing=null
const portrait=new Float32Array(points)
let cloud=portrait,count=portrait.length/8
async function buildFigure(){
 const body=new Image(),map=new Image()
 body.src='media/ian-standing.webp';map.src='media/standing-depth.png'
 await Promise.all([body.decode(),map.decode()])
 tmp.width=540;tmp.height=1080
 const read=im=>{ctx.clearRect(0,0,540,1080);ctx.drawImage(im,0,0,540,1080);return ctx.getImageData(0,0,540,1080).data}
 const rgb=read(body),depths=read(map),data=[]
 for(let j=0;j<1080;j++)for(let i=0;i<540;i++){
  const n=(540*j+i)*4
  if(rgb[n+3]<125)continue
  const x=(i-270)/940,y=.018+j/1130
  const z=(Math.max(65,Math.min(238,depths[n]))-161)/1850
  const edge=rgb[n-8+3]<128||rgb[n+8+3]<128?1:0
  const seed=Math.random()
  data.push(x,y,z,rgb[n]/255,rgb[n+1]/255,rgb[n+2]/255,edge,edge||j>200?seed*.99:seed*.97)
 }
 standing=new Float32Array(data)
 buttons[0].onclick=()=>switchView(true)
 buttons[1].onclick=()=>switchView(false)
 standingView.hidden=false
 switchView(!speech.active())
}
function switchView(value){
 full=value;cloud=full?standing:portrait;count=cloud.length/8
 root.classList.toggle('full',full)
 buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String((i===0)===full)))
 if(gl)gl.bufferData(gl.ARRAY_BUFFER,cloud,gl.DYNAMIC_DRAW)
 angle=0;pitch=0;draw()
}

let set
if(gl){
const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,cloud,gl.DYNAMIC_DRAW)
points.length=0
for(const [name,size,offset] of [['pos',3,0],['ink',4,3],['seed',1,7]]){
 const id=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(id);gl.vertexAttribPointer(id,size,gl.FLOAT,false,32,offset*4)
}
set=Object.fromEntries(['yaw','tilt','t','phase','px','full'].map(k=>[k,gl.getUniformLocation(program,k)]))
gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
}
function softwareDraw(){
 const points=cloud
 const w=canvas.width,h=canvas.height,data=cpu.createImageData(w,h),pixels=data.data
 const c=Math.cos(angle),s=Math.sin(angle),ct=Math.cos(pitch),st=Math.sin(pitch)
 for(let i=0;i<points.length;i+=8){
  const x=points[i],y=points[i+1],z=points[i+2],seed=points[i+7]
  const a=Math.min(1,Math.max(0,1-(phase*1.38-.98*y)/.34))
  const k=a+(seed>.986?.14:0),u=x+k*Math.sin(seed*2203+clock*.35)*.45,v=.5-y+k*(Math.cos(seed*2251+clock*.3)*.3-.45)
  const depth=z*c-u*s,scale=1+depth*.16
  const ix=Math.floor(w*(.5+(u*c+z*s)*scale)),iy=Math.floor(h*(.5-(v*ct-depth*st)*scale))
  if(ix<0||ix>=w-1||iy<0||iy>=h-1)continue
  const n=4*(ix+iy*w),l=points[i+3]*.27+points[i+4]*.63+points[i+5]*.1
  const edge=points[i+6]*.25,f=(iy%3===0?.92:1)*255
  pixels[n]=f*(.046+l*.35+points[i+3]*.73+edge)
  pixels[n+1]=f*(.03+l*.32+points[i+4]*.73+edge*.8)
  pixels[n+2]=f*(.015+l*.27+points[i+5]*.73+edge*.4)
  pixels[n+3]=255*(full?1:Math.min(1,(.93-y)/.21))*(1-a*.9)
  if(y<.7){for(let b=0;b<4;b++){pixels[n+4+b]=pixels[n+b];pixels[n+w*4+b]=pixels[n+b]}}
 }
 cpu.putImageData(data,0,0)
}
let running=!reduced.matches,phase=running?0:1,angle=0,pitch=0,clock=0,drag,raf,last=0,visible=true
function draw(){
 if(!full&&speech.update()){
  portrait.set(speech.live,faceStart)
  if(gl)gl.bufferSubData(gl.ARRAY_BUFFER,faceStart*4,speech.live)
  
 }
 if(cpu)return softwareDraw()
 gl.clear(gl.COLOR_BUFFER_BIT)
 for(const [key,v] of Object.entries({yaw:angle,tilt:pitch,t:clock,phase,full:full?1:0,px:canvas.width/(full?540:365)}))gl.uniform1f(set[key],v)
 gl.drawArrays(gl.POINTS,0,count)
}
function resize(){
 canvas.width=Math.max(1,Math.round(canvas.clientWidth*Math.min(cpu?1:2,devicePixelRatio)))
 canvas.height=Math.round(canvas.width*1.2);if(gl)gl.viewport(0,0,canvas.width,canvas.height);draw()
}
function tick(now){
 raf=0;if(!visible||document.hidden)return
 if(now-last<(cpu?48:32)){start();return}
 const dt=Math.min(.07,(now-last)/1000);last=now
 if(phase<1)phase=Math.min(1,phase+dt*.62)
 if(running&&!drag){
 clock+=dt
 angle+=(Math.sin(clock*.58)*.155-angle)*dt*2.8
 pitch+=(Math.sin(clock*.44)*.032-pitch)*dt*2.8
 }
 draw();if(running||phase<1||speech.active())start()
}
function start(){if(!raf&&visible&&!document.hidden)raf=requestAnimationFrame(tick)}
function play(on){
 running=on;pause.title=on?'Pause motion':'Resume motion';pause.setAttribute('aria-label',pause.title);pause.textContent=on?'Ⅱ':'▶'
 if(on)start();else{phase=1;draw()}
}
pause.onclick=()=>play(!running)
replay.onclick=()=>{phase=0;angle=pitch=clock=0;start()}
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,angle,pitch];canvas.setPointerCapture(e.pointerId);play(false)}
const clamp=(n,l)=>Math.min(l,Math.max(-l,n))
canvas.onpointermove=e=>{if(!drag)return;angle=clamp(drag[2]+(e.clientX-drag[0])/canvas.clientWidth,.245);pitch=clamp(drag[3]+(e.clientY-drag[1])/canvas.clientHeight,.13);draw()}
canvas.onlostpointercapture=()=>drag=null
canvas.onkeydown=e=>{
 if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return
 e.preventDefault();play(false);angle=e.key==='Home'?0:clamp(angle+(e.key==='ArrowLeft'?-.055:.055),.245);pitch=0;draw()
}
new ResizeObserver(resize).observe(canvas)
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible)start()}).observe(root)
document.addEventListener('visibilitychange',start)
reduced.addEventListener('change',()=>play(!reduced.matches))
canvas.addEventListener('webglcontextlost',()=>{visible=false;photo.hidden=false;caption.hidden=canvas.hidden=true})
if(speech.voice){
 speech.voice.onplay=()=>{if(full)switchView(false);phase=1;start()}
 speech.voice.onended=speech.voice.onpause=()=>{draw()}
 speech.voice.onseeked=start
}
resize();photo.hidden=true;caption.hidden=false;play(running);buildFigure().catch(e=>console.warn(e))
})().catch(e=>{console.warn('Portrait fallback',e);document.querySelector('#hologram canvas').hidden=true})

