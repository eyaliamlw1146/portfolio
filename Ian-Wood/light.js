;(async()=>{
const root=document.querySelector('#hologram'),canvas=root.querySelector('canvas'),photo=root.querySelector('img'),caption=root.querySelector('figcaption'),pause=root.querySelector('.motion'),replay=root.querySelector('.replay');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');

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
uniform float tilt,t,phase,px;
uniform vec4 base,leftLeg,rightLeg,gesture;
varying vec4 tint;
void main(){
 float y=pos.y;
 float a=1.-smoothstep(0.,.34,phase*1.38-.98*y);
 float drift=sin(seed*1943.0+t*.7);
 float haze=step(.986,seed);
 float k=a+haze*.14;
 float arm=(1.-smoothstep(-.109,-.086,pos.x))*smoothstep(.19,.34,y)*(1.-smoothstep(.59,.61,y));
 float head=1.-smoothstep(.145,.207,y);
 float leg=(1.-arm)*smoothstep(.48,.59,y);
 float shin=smoothstep(.684,.72,y);
 float hip=clamp((y-.516)/.41,0.,1.);
 vec4 limb=pos.x<(-.012+.026*hip)?leftLeg:rightLeg;
 float bend=2.*min(hip,1.-hip);
 float neck=gesture.x*head;
 float look=gesture.y*head;
 vec3 v=vec3(pos.x,.5-y,pos.z);
 v.z+=.032*head;
 v.xz=mat2(cos(neck),-sin(neck),sin(neck),cos(neck))*v.xz;
 v.yz=vec2(.33,0.)+mat2(cos(look),sin(look),-sin(look),cos(look))*(v.yz-vec2(.33,0.));
 v.z-=.032*head;
 float swing=gesture.z*.215*arm;
 v.yz=vec2(.26,0.)+mat2(cos(swing),sin(swing),-sin(swing),cos(swing))*(v.yz-vec2(.26,0.));
 v.y+=gesture.w*(1.-leg);
 float face=base.w-.1*gesture.z*(1.-smoothstep(.25,.53,y));
 v.xz=mat2(cos(face),-sin(face),sin(face),cos(face))*v.xz;
 v+=leg*(vec3(limb.x,-limb.y,limb.z)*hip+vec3(sin(face)*limb.w,.0,cos(face)*limb.w)*bend);
 v.y+=leg*shin*(1.-hip)*limb.w*.14;
 v.x+=k*(sin(seed*2203.)*.45+drift*.1);
 v.y+=k*(cos(seed*2251.+t*.3)*.3-.45);
 v.z+=k*.4*drift;
 float z=v.z;
 float h=v.y*cos(tilt)-z*sin(tilt);
 float p=1.+z*.16;
 gl_Position=vec4(2.*(base.x+v.x*base.z*p),2.*(.5-base.y+h*base.z*p),-z,1.);
 gl_PointSize=px*(1.13+seed*.26+haze*.45)*p;
 float lum=dot(ink.rgb,vec3(.27,.63,.1));
 float grain=.96+.08*seed;
 vec3 col=mix(vec3(.10,.067,.033),vec3(1.,.90,.71),lum);
 col=mix(col,ink.rgb,.65)*1.07;
 col+=vec3(.27,.19,.065)*ink.a;
 col=mix(col,vec3(1.,.76,.39),haze*.8);
 float beam=exp(-abs(y-fract(t*.087)*1.65+.32)*46.);
 float lighting=.974+.038*sin(y*714.)+beam*.25;
 
 float alpha=(1.-a*.91)*mix(1.,.58,haze);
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
const tmp=document.createElement('canvas'),ctx=tmp.getContext('2d',{willReadFrequently:true});
 const body=photo,map=new Image()
 map.src='media/standing-depth.png'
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
const cloud=new Float32Array(data),count=cloud.length/8
let set
if(gl){
const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,cloud,gl.STATIC_DRAW)

for(const [name,size,offset] of [['pos',3,0],['ink',4,3],['seed',1,7]]){
 const id=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(id);gl.vertexAttribPointer(id,size,gl.FLOAT,false,32,offset*4)
}
set=Object.fromEntries(['tilt','t','phase','px','base','leftLeg','rightLeg','gesture'].map(k=>[k,gl.getUniformLocation(program,k)]))
gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
}
/* A two-bone leg solve for the standing point cloud. Distances are in body heights.
   The hand in the pocket follows the pelvis. The free arm counter-swings. */
const rig=root.querySelector('.projection'),ring=root.querySelector('.emitter');
const ease=x=>x*x*(3-2*x),unit=x=>Math.min(1,Math.max(0,x));
const lerp=(a,b,x)=>a+(b-a)*x;
const restFoot=[[-.049,0,.016],[.042,-.016,-.016]];
const anchors=[[0,0,0],[-.12,.11,.09],[.16,.11,.12],[-.13,.11,.07],[.16,.11,.12]];
function pose(t){
 let index=0,secs=Math.max(0,t-2.1),u=0;
 if(secs<4.4)u=secs/4.4;
 else{
   secs=(secs-4.4)%20;
   index=secs<10?1:2;
   u=unit((secs%10-3.6)/6.4)
 }
 const a=anchors[index],b=anchors[index+1],direction=Math.sign(b[0]-a[0]);
 const steps=index?6:4,s=u*steps,i=Math.min(steps-1,Math.floor(s)),v=s-i;
 const side=(i+(direction<0?0:1))%2;
 const active=Math.sin(Math.PI*v),swing=Math.sin(Math.PI*s)*(direction>0?1:-1);
 const down=r=>index?1:ease(unit(r*3.6-.35));
 function at(r){return [lerp(a[0],b[0],r),.067*down(r)+lerp(a[2],b[2],r)*.34,lerp(a[2],b[2],r)]}
 const body=at(u),weight=side?1:-1;
 body[0]-=weight*active*.009;
 body[1]+=active*active*.007;
 const yaw=angle+direction*.37*Math.sin(Math.PI*u)+swing*.058;
 const cs=Math.cos(yaw),sn=Math.sin(yaw);
 const size=.832+.069*down(u);
 const leg=restFoot.map(([x,y,z],j)=>{
    const travel=j===side?lerp(Math.max(0,(i-1)/steps),Math.min(1,(i+1)/steps),ease(v)):i/steps;
    const foot=at(travel);
    const lift=j===side?active*active*(index===0&&i<2?.05:.034):0;
    const dx=(foot[0]-body[0])/size+x*(1-cs)-z*sn;
    const dy=(foot[1]-body[1]-lift)/size;
    const dz=(foot[2]-body[2])/size+z*(1-cs)+x*sn;
    // A planted heel and an advancing knee, flexing in the sagittal plane.
    const knee=Math.sqrt(Math.max(0,.206*.206-((.412+dy)**2+dx*dx+dz*dz)*.25));
    return [dx,dy,dz,knee]
 });
 const gaze=.14*Math.sin(t*.72)+.13*direction*Math.sin(Math.PI*u);
 const dip=.075*(1-Math.cos(t*.91))+.05*active;
 rig.style.setProperty('--floor',(100*(1-(.456+body[1]+.482*size)))+'%');
 rig.style.setProperty('--feet',(50+100*body[0])+'%');
 ring.style.opacity=1-.68*down(u);
 return {base:[body[0],.456+body[1],size,yaw],leftLeg:leg[0],rightLeg:leg[1],gesture:[gaze,dip,swing,Math.sin(t*1.75)*.0024]}
}

function softwareDraw({base,leftLeg,rightLeg,gesture}){
 const points=cloud
 const w=canvas.width,h=canvas.height,data=cpu.createImageData(w,h),pixels=data.data
 const c=Math.cos(base[3]),s=Math.sin(base[3]),ct=Math.cos(pitch),st=Math.sin(pitch)
 for(let i=0;i<points.length;i+=8){
  const x=points[i],y=points[i+1],z=points[i+2],seed=points[i+7]
  const a=Math.min(1,Math.max(0,1-(phase*1.38-.98*y)/.34))
  const k=a+(seed>.986?.14:0),u=x+k*Math.sin(seed*2203+clock*.35)*.45,v=.5-y+k*(Math.cos(seed*2251+clock*.3)*.3-.45)
  const leg=(x<-.11&&y<.6)?0:unit((y-.515)/.41),joint=x<-.012+.026*leg?leftLeg:rightLeg;
  const depth=z*c-u*s+leg*joint[2]+2*Math.min(leg,1-leg)*joint[3],scale=(1+depth*.16)*base[2]
  const ix=Math.floor(w*(.5+base[0]+(u*c+z*s+leg*joint[0]+(y<.16?(z+.032)*gesture[0]:0))*scale)),iy=Math.floor(h*(base[1]-((v-leg*joint[1])*ct-depth*st)*scale))
  if(ix<0||ix>=w-1||iy<0||iy>=h-1)continue
  const n=4*(ix+iy*w),l=points[i+3]*.27+points[i+4]*.63+points[i+5]*.1
  const edge=points[i+6]*.25,f=(iy%3===0?.92:1)*255
  pixels[n]=f*(.046+l*.35+points[i+3]*.73+edge)
  pixels[n+1]=f*(.03+l*.32+points[i+4]*.73+edge*.8)
  pixels[n+2]=f*(.015+l*.27+points[i+5]*.73+edge*.4)
  pixels[n+3]=255*(1-a*.9)
  if(y<.7){for(let b=0;b<4;b++){pixels[n+4+b]=pixels[n+b];pixels[n+w*4+b]=pixels[n+b]}}
 }
 cpu.putImageData(data,0,0)
}
let running=!reduced.matches,phase=running?0:1,angle=0,pitch=0,clock=0,drag,raf,last=0,visible=true
function draw(){
 const state=pose(clock);if(cpu)return softwareDraw(state)
 for(const [key,v] of Object.entries(state))gl.uniform4fv(set[key],v)
 gl.clear(gl.COLOR_BUFFER_BIT)
 for(const [key,v] of Object.entries({tilt:pitch,t:clock,phase,px:canvas.width/540}))gl.uniform1f(set[key],v)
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
 clock+=dt*(root.classList.contains("speaking")?.75:1)
 angle+=(Math.sin(clock*.58)*.072-angle)*dt*2.8
 pitch+=(Math.sin(clock*.44)*.015-pitch)*dt*2.8
 }
 draw();if(running||phase<1)start()
}
function start(){if(!raf&&visible&&!document.hidden)raf=requestAnimationFrame(tick)}
function play(on){
 running=on;pause.title=on?'Pause motion':'Resume motion';pause.setAttribute('aria-label',pause.title);pause.textContent=on?'Ⅱ':'▶'
 if(on)start();else{phase=1;draw()}
}
pause.onclick=()=>play(!running)
replay.onclick=()=>{phase=0;angle=pitch=clock=0;play(true);start()}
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
resize();photo.hidden=true;caption.hidden=false;play(running)
})().catch(e=>{
 console.warn('Full-body fallback',e);
 const root=document.querySelector('#hologram')
 root.querySelector('img').hidden=false
 root.querySelector('canvas').hidden=root.querySelector('figcaption').hidden=true
})
