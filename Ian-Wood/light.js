/* Joint skinning for a depth-sampled full-length portrait. Positions are in body
   heights, x right, y down, z toward the viewer. Each point follows one or two
   adjacent bones. All animation stays on this device. */
;(async()=>{
const root=document.getElementById('hologram'),rig=root.querySelector('.projection'),canvas=rig.querySelector('canvas'),photo=rig.querySelector('img'),caption=root.querySelector('figcaption'),pause=root.querySelector('.motion'),replay=root.querySelector('.replay'),answer=document.getElementById('answer');
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const {sin,cos,sqrt,PI,min,max}=Math;
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,n)=>a.map(x=>x*n);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],len=a=>Math.hypot(...a),norm=a=>mul(a,1/max(1e-8,len(a)));
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const unit=x=>max(0,min(1,x)),ease=x=>unit(x)**2*(3-2*unit(x)),mix=(a,b,k)=>a+(b-a)*k;
const X=a=>[[1,0,0],[0,cos(a),-sin(a)],[0,sin(a),cos(a)]];
const Y=a=>[[cos(a),0,sin(a)],[0,1,0],[-sin(a),0,cos(a)]];
const Z=a=>[[cos(a),-sin(a),0],[sin(a),cos(a),0],[0,0,1]];
const rot=(m,v)=>m.map(row=>dot(row,v)),mm=(a,b)=>a.map(r=>b[0].map((_,i)=>r[0]*b[0][i]+r[1]*b[1][i]+r[2]*b[2][i]));
const bind=(r,a,b)=>({r,t:sub(b,rot(r,a))}),apply=(m,v)=>add(rot(m.r,v),m.t);
const child=(m,p,r)=>bind(mm(m.r,r),p,apply(m,p));
const pelvis=[-.012,.50,0],neck=[-.013,.162,0],shoulder=[-.108,.226,0],elbow=[-.126,.362,.006],wrist=[-.128,.511,.012];
const legs=[
 [[-.058,.508,0],[-.056,.696,.018],[-.044,.923,.018]],
 [[.036,.508,0],[.059,.694,-.001],[.019,.901,-.018]]
];
// Align a bone with its target while retaining the rest twist of the leg.
function orient(rest,goal,yaw){
 const a=norm(rot(yaw,rest)),b=norm(goal),v=cross(a,b),c=1/(1+dot(a,b));
 const turn=p=>add(p,add(cross(v,p),mul(cross(v,cross(v,p)),c)));
 return mm([0,1,2].map(i=>turn([0,1,2].map(j=>+(i===j)))).map((_,i,m)=>m.map(row=>row[i])),yaw)
}
function legSolve(parts,i,hip,ankle,yaw,lift){
 const [h,k,a]=legs[i],u=sub(k,h),v=sub(a,k),axis=norm(sub(ankle,hip));
 const L=len(u),S=len(v),d=min(L+S-.00001,len(sub(ankle,hip)));
 const along=(d*d+L*L-S*S)/(2*d),height=sqrt(max(0,L*L-along*along));
 const restAxis=norm(sub(a,h)),bias=sub(u,mul(restAxis,dot(u,restAxis)));
 const guide=rot(yaw,add(bias,[0,0,height*.90+lift*.55]));
 const pole=norm(sub(guide,mul(axis,dot(axis,guide)))),knee=add(hip,add(mul(axis,along),mul(pole,height)));
 parts.push(bind(orient(u,sub(knee,hip),yaw),h,hip),bind(orient(v,sub(ankle,knee),yaw),k,knee),bind(mm(yaw,X(lift*2.3)),a,ankle));
}
const depth=new Image();depth.src='media/standing-depth.png';
await Promise.all([photo.decode(),depth.decode()]);
const tmp=document.createElement('canvas');tmp.width=540;tmp.height=1080;
const ctx=tmp.getContext('2d',{willReadFrequently:true});
function read(im){ctx.clearRect(0,0,540,1080);ctx.drawImage(im,0,0,540,1080);return ctx.getImageData(0,0,540,1080).data}
const rgb=read(photo),map=read(depth);
// Bone numbers: pelvis, chest, head, upper arm, forearm, hand, then three per leg.
const cloud=new Float32Array(540*1080*11);let count=0;
for(let j=0;j<1080;j++)for(let i=0;i<540;i++){
 const n=4*(540*j+i);if(rgb[n+3]<128)continue;
 const x=(i-270)/1080,y=j/1080;
 // Reject matte pixels from the depth field. Extend the nearby surface to
 // the edge, so its skin and the contour rotate through the same arc.
 const d=max(map[n],map[n-16]||0,map[n+16]||0,map[n-8640]||0,map[n+8640]||0);
 const z=(max(136,min(235,d))-166)/2400;
 let a=1,b=2,f=1-ease((y-.137)/.055);
 // Trace the gap under the sleeve and the inside of the free hand.
 const edge=y<.29?-.095+.015*ease((y-.21)/.08):y<.46?-.080-.023*ease((y-.29)/.17):-.103+.011*ease((y-.49)/.10);
 if(y>.205&&y<.60&&x<edge){
   if(y<.335){b=3;f=ease((y-.206)/.09)*ease((edge-x)/.019)}
   else if(y<.48){a=3;b=4;f=ease((y-.34)/.05)}
   else{a=4;b=5;f=ease((y-.49)/.04)}
 }else if(y>.33){
   a=1;b=0;f=ease((y-.33)/.165);
   const pocket=x>.032&&x<.11&&y<.475+.042*ease((x-.032)/.046);
   if(y>.48&&!pocket){
     const leg=x<(-.012+.002*ease((y-.51)/.38))?6:9;
     if(y<.638){a=0;b=leg;f=ease((y-.48)/.085)}
     else if(y<.85){a=leg;b=leg+1;f=ease((y-.662)/.065)}
     else{a=leg+1;b=leg+2;f=ease((y-(leg===6?.898:.875))/.049)}
   }
 }
 const o=count++*11;
 cloud[o]=x;cloud[o+1]=y;cloud[o+2]=z;cloud[o+3]=rgb[n]/255;cloud[o+4]=rgb[n+1]/255;cloud[o+5]=rgb[n+2]/255;
 cloud[o+6]=(rgb[n-5]<128||rgb[n+11]<128)?1:0;cloud[o+7]=((n*16807)%104729)/104729;
 cloud[o+8]=a;cloud[o+9]=b;cloud[o+10]=f;
}
let gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false}),cpu,loc;
const palette=new Float32Array(12*16);
if(gl){
 const program=gl.createProgram();
 const shader=(type,src)=>{const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));gl.attachShader(program,sh)};
 shader(gl.VERTEX_SHADER,`
 attribute vec3 xyz,skin;
 attribute vec4 ink;
 attribute float seed;
 uniform mat4 bones[12];
 uniform vec4 view;
 uniform vec3 state;
 varying vec4 tint;
 void main(){
  vec4 p=vec4(xyz,1.);
  vec3 v=mix((bones[int(skin.x)]*p).xyz,(bones[int(skin.y)]*p).xyz,skin.z);
  float t=state.x, fade=1.-smoothstep(0.,.32,state.y*1.34-xyz.y);
  float sparkle=step(.9996,seed);
  float drift=fade+sparkle*.045;
  v.xy+=vec2(sin(seed*812.+t*.5)*.28,cos(seed*1213.+t*.44)*.23+.36)*drift;
  float scale=view.z*(1.+v.z*.105);
  float h=(v.y-.50)*cos(view.w)+v.z*sin(view.w);
  gl_Position=vec4(2.*(view.x+v.x*scale*1.2),2.*(.5-view.y-h*scale),-v.z,1.);
  gl_PointSize=max(2.0,state.z*2.20*scale);
  vec3 col=ink.rgb*vec3(1.10,1.055,1.01)+vec3(.11,.08,.042)*ink.a;
  float beam=exp(-abs(xyz.y-fract(t*.075)*1.8+.4)*58.);
  float light=.99+.025*sin(xyz.y*815.)+.16*beam;
  tint=vec4(col*light+vec3(.77,.5,.18)*(fade+sparkle*.34),1.-fade*.95);
 }`);
 shader(gl.FRAGMENT_SHADER,`
 precision mediump float;
 varying vec4 tint;
 void main(){
  float a=tint.a*(1.-smoothstep(.28,.52,length(gl_PointCoord-.5)));
  gl_FragColor=vec4(tint.rgb*a,a);
 }`);
 gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,cloud.subarray(0,count*11),gl.STATIC_DRAW);
 for(const [key,n,off] of [['xyz',3,0],['ink',4,3],['seed',1,7],['skin',3,8]]){
  const id=gl.getAttribLocation(program,key);gl.enableVertexAttribArray(id);gl.vertexAttribPointer(id,n,gl.FLOAT,false,44,off*4);
 }
 loc=['bones[0]','view','state'].map(k=>gl.getUniformLocation(program,k));gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
}else cpu=canvas.getContext('2d');
let running=!motion.matches,phase=running?0:1,clock=0,walk=0,turn=0,pitch=0,last=0,visible=true,drag,raf=0,talk=0,replyTime=0,hold=0,variant=0;
function begin(seconds){
 if(!running)return;
 if(!talk)variant=(variant+1)%3;
 replyTime=0;hold=seconds;
}
if(answer)new MutationObserver(()=>{
 const line=answer.querySelector('p')?.textContent.trim();
 if(line)begin(min(10,max(4,line.length/23)));else hold=0;
}).observe(answer,{childList:true});
const speaking=()=>root.classList.contains('speaking')||root.classList.contains('answering');
function pose(){
 const first=walk<5.2,elapsed=max(0,walk-1.8),period=12.6,cycle=max(0,(walk-5.2)/period);
 const dir=first?-1:(Math.floor(cycle)%2? -1:1);
 const left=first?0:-dir*.114,right=dir*.114,steps=first?4:6;
 const u=first?unit(elapsed/3.4):unit(((cycle%1)*period-6.8)/4.65);
 const progress=u*steps,i=min(steps-1,Math.floor(progress)),v=progress-i;
 const active=(i+(dir>0?1:0))%2,beat=sin(PI*v)**2,move=sin(PI*u),swing=sin(PI*progress)*(dir===1?-1:1);
 const gait=ease(move*3),still=1-gait,alive=running||clock>0?1:0;
 const stride=r=>[mix(left,right,r),0,first?-.32+.32*r:.043*sin(PI*r)];
 const c=stride(u),scale=.902+c[2]*.14;
 const shift=(active?-1:1)*beat*.010+still*.012*sin(clock*1.12)*alive;
 const pitchBody=.027*sin(clock*.86)+.052*talk;
 const yaw=turn+dir*.36*move+.086*swing+.102*still*sin(clock*.74)+talk*.084;
 const sway=.017*swing+.019*still*sin(clock*1.05);
 const rootPos=add(pelvis,[shift,.007*gait+.006*(1-beat)*gait+.002*still*sin(clock*1.66),0]);
 const hips=bind(mm(Y(yaw),Z(sway)),pelvis,rootPos);
 const headPulse=sin(replyTime*4.1)*talk;
 const pulse=sin(PI*unit((replyTime%3.7)/2.25))**2*talk;
 const lift=sin(PI*unit(((replyTime+.19)%3.7)/2.35))**2*talk;
 const think=(root.classList.contains('thinking')?1:still*(1-talk)*ease((sin(clock*.49)-.42)/.58))*alive;
 const rib=child(hips,pelvis,mm(Y(-.14*swing+talk*.068*sin(replyTime*2.3)),mm(X(-pitchBody),Z(-.64*sway-.032*lift))));
 const look=-.53*(yaw-turn)+.16*think+.056*headPulse+.062*sin(clock*.97);
 const chin=.14*think+.067*headPulse+.022*sin(clock*1.33);
 const head=child(rib,neck,mm(Y(look),mm(X(chin),Z(.064*think+.036*pulse))));
 // One hand rests in the pocket. The other opens from the shoulder, bends
 // through the elbow, then turns at the wrist, each around its own joint.
 const arm=child(rib,shoulder,mm(Z(.055*gait+.19*lift+.042*think),X(-.34*swing+.13*lift)));
 const fore=child(arm,elbow,mm(Z((variant===1?.32:.18)*pulse),X(.16*gait+.82*pulse+.12*think)));
 const hand=child(fore,wrist,mm(Y(.31*pulse),mm(Z(.14*pulse),X(-.1*pulse))));
 const parts=[hips,rib,head,arm,fore,hand];
 for(let j=0;j<2;j++){
  const [h,,a]=legs[j],start=max(0,(i-1)/steps),finish=min(1,(i+1)/steps);
  const at=j===active?mix(start,finish,ease(v)):i/steps;
  const foot=stride(at),toe=j===active?beat*(first?.034:.029):0;
  const legYaw=Y(turn+dir*.29*sin(PI*at)),ankle=add(rot(legYaw,a),[foot[0]-c[0],-toe,foot[2]-c[2]]);
  legSolve(parts,j,apply(hips,h),ankle,legYaw,toe);
 }
 for(let i=0;i<parts.length;i++){
  const {r,t}=parts[i];palette.set([r[0][0],r[1][0],r[2][0],0,r[0][1],r[1][1],r[2][1],0,r[0][2],r[1][2],r[2][2],0,...t,1],i*16);
 }
 const center=c[0]*1.2*scale,floor=.948+c[2]*.16;
 rig.style.setProperty('--feet',(50+center*100)+'%');rig.style.setProperty('--floor',(100*(1-floor))+'%');
 rig.style.setProperty('--presence',String(.30+.45*talk+.1*move));
 return [center,floor-.487*scale,scale,pitch];
}
// The 2D fallback uses exactly the same joint transforms as the GPU.
function software(view){
 const w=canvas.width,h=canvas.height,img=cpu.createImageData(w,h),pixels=img.data;
 const [cx,cy,scale,tilt]=view,ct=cos(tilt),st=sin(tilt),m=palette;
 for(let k=0;k<count*11;k+=11){
  const x=cloud[k],y=cloud[k+1],z=cloud[k+2],s=cloud[k+7],a=16*cloud[k+8],b=16*cloud[k+9],f=cloud[k+10];
  const fade=1-ease((phase*1.34-y)/.32);
  let u=mix(x*m[a]+y*m[a+4]+z*m[a+8]+m[a+12],x*m[b]+y*m[b+4]+z*m[b+8]+m[b+12],f);
  let v=mix(x*m[a+1]+y*m[a+5]+z*m[a+9]+m[a+13],x*m[b+1]+y*m[b+5]+z*m[b+9]+m[b+13],f);
  const depth=mix(x*m[a+2]+y*m[a+6]+z*m[a+10]+m[a+14],x*m[b+2]+y*m[b+6]+z*m[b+10]+m[b+14],f);
  if(fade){u+=fade*.28*sin(s*812+clock*.5);v+=fade*(.36+.23*cos(s*1213+clock*.44))}
  const p=scale*(1+depth*.105),ix=Math.floor(w*(.5+cx+u*p*1.2)),iy=Math.floor(h*(cy+((v-.5)*ct+depth*st)*p));
  if(ix<0||ix>=w-1||iy<0||iy>=h-1)continue;
  const n=4*(ix+iy*w),edge=cloud[k+6],g=iy%3===0?245:255;
  pixels[n]=g*(cloud[k+3]*1.1+edge*.19);pixels[n+1]=g*(cloud[k+4]*1.055+edge*.13);pixels[n+2]=g*(cloud[k+5]+edge*.056);pixels[n+3]=255*(1-.95*fade);
 }
 cpu.putImageData(img,0,0);
}
function draw(){
 const view=pose();if(cpu)return software(view);
 gl.uniformMatrix4fv(loc[0],false,palette);gl.uniform4fv(loc[1],view);gl.uniform3f(loc[2],clock,phase,canvas.height/1080);
 gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.POINTS,0,count);
}
function resize(){
 canvas.width=max(1,Math.round(canvas.clientWidth*min(cpu?1:2,devicePixelRatio)));
 canvas.height=Math.round(canvas.width*1.2);if(gl)gl.viewport(0,0,canvas.width,canvas.height);draw();
}
function start(){if(running&&!raf&&visible&&!document.hidden)raf=requestAnimationFrame(tick)}
let lastFrame=performance.now();
function tick(now){
 raf=0;if(!running||!visible||document.hidden)return;
 if(now-last<(cpu?48:30)){start();return}
 const dt=min(.08,(now-last)/1000);last=now;clock+=dt;phase=unit(phase+(speaking()?3.8:1.0)*min(.18,(now-lastFrame)/1000));lastFrame=now;
 const active=speaking()||hold>0;hold=max(0,hold-dt);
 if(active)replyTime+=dt;else if(talk<.01)replyTime=0;
 talk=mix(talk,active?1:0,1-Math.exp(-dt*5));
 if(!active&&talk<.01)talk=0;
 // Finish a step before settling for a reply; never freeze a raised foot.
 const cycle=max(0,(walk-5.2)%12.6);
 if(walk<5.2||cycle>6.8||talk<.10)walk+=dt;
 turn*=Math.exp(-dt*2.25);pitch*=Math.exp(-dt*2.25);
 draw();start();
}
function play(on){
 running=on;pause.title=on?'Pause motion':'Resume motion';pause.setAttribute('aria-label',pause.title);pause.textContent=on?'Ⅱ':'▶';
 if(on){lastFrame=last=performance.now();start()}else{phase=1;draw()}
}
pause.onclick=()=>play(!running);
replay.onclick=()=>{phase=turn=pitch=clock=walk=talk=replyTime=hold=0;play(true)};
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,turn,pitch];canvas.setPointerCapture(e.pointerId);play(false)};
const clamp=(n,l)=>min(l,max(-l,n));
canvas.onpointermove=e=>{if(!drag)return;turn=clamp(drag[2]+(e.clientX-drag[0])/canvas.clientWidth,.28);pitch=clamp(drag[3]+(e.clientY-drag[1])/canvas.clientHeight,.11);draw()};
canvas.onlostpointercapture=()=>drag=null;
canvas.onkeydown=e=>{
 if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return;
 e.preventDefault();play(false);turn=e.key==='Home'?0:clamp(turn+(e.key==='ArrowLeft'?-.07:.07),.28);pitch=0;draw();
};
new ResizeObserver(resize).observe(canvas);
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible)start()}).observe(root);
document.addEventListener('visibilitychange',start);
motion.addEventListener('change',()=>{if(motion.matches){clock=walk=talk=replyTime=hold=turn=pitch=0}play(!motion.matches)});
canvas.addEventListener('webglcontextlost',()=>{running=visible=false;photo.hidden=false;caption.hidden=canvas.hidden=true});
resize();photo.hidden=true;caption.hidden=false;play(running);
})().catch(e=>{
 console.warn('Full-body fallback',e);
 const root=document.querySelector('#hologram');
 root.querySelector('img').hidden=false;root.querySelector('canvas').hidden=root.querySelector('figcaption').hidden=true;
});
