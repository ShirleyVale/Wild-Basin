'use strict';

const $=id=>document.getElementById(id);
const canvas=$('world');
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile=matchMedia('(max-width: 660px)');
const number=new Intl.NumberFormat('zh-CN');
const toRad=Math.PI/180;
const homeView={eye:[126,60,314],target:[-56,106,-416],fov:57*toRad};
const defaults={period:2,season:1,weather:'clear',quality:mobile.matches?'economy':'standard',mode:0,cycle:false,culling:true};
const state={settings:{...defaults},config:{...DEFAULT_TERRAIN},page:'home',camera:'fly',params:false,environment:!mobile.matches};
const view={eye:[...homeView.eye],yaw:0,pitch:0,fov:homeView.fov};
const pressed=new Set();
const tours=[
  {eye:[125,93,304],target:[-76,91,-470],period:0,season:0,weather:'fog',title:'破晓 · 雾入山谷'},
  {eye:[79,55,147],target:[-92,106,-357],period:1,season:1,weather:'clear',title:'长昼 · 穿行湖岸'},
  {eye:[-108,90,6],target:[-1,115,-424],period:2,season:2,weather:'clear',title:'暮色 · 秋林染金'},
  {eye:[-116,106,-146],target:[-78,156,-573],period:3,season:3,weather:'snow',title:'星夜 · 雪落林线'},
  {eye:[105,105,280],target:[-82,92,-481],period:3,season:3,weather:'clear',title:'星夜 · 雪落林线'}
];
const tourStep=7.5;
const tourLength=(tours.length-1)*tourStep;
const explain=[
  ['最终着色','同一张地形网格融合高度、坡度和材质噪声。方向光计算漫反射与 Blinn–Phong 高光，阴影贴图决定直射光是否遮挡。','坡度 = acos(Nᵧ)；漫反射 = max(0, N·L)'],
  ['高度图','右图从实际高度场采样。深青为低地，浅金为山脊，蓝色区域低于湖面。三维地形上的条带以 15 m 为间隔。','h = (1−w)·盆底 + w·(山体 + fBm 起伏)'],
  ['三角网与索引','每个网格单元拆成两个三角形，共用相邻顶点。填充深度用于遮挡背面的线，便于观察三角形对角线。','每格 2 个三角形；三角形数 = 2 × 240²'],
  ['顶点法线','琥珀色线取自实际顶点法线，每 8 个网格顶点抽样一条。各顶点累加相邻面的面积加权法线，再归一化。','Nᵥ = normalize(Σ ((B−A) × (C−A)))'],
  ['Perlin 噪声与 fBm','右图显示生成高度时的同域噪声，可对照单层与加权叠加。频率逐层翻倍，振幅逐层按衰减系数缩小。左侧着色表示合成后的高度。','fBm(p) = Σ wⁱ Perlin(2ⁱ·f·p + offset) / Σ wⁱ']
];
let renderer,terrain,buildTimer,noticeTimer,tour,photoReturn;
let introSince=0,bootTime=0,frameTime=0,measureStart=0,measureFrames=0,qualitySamples=0;
let userQuality=false, drag=null, mapDirty=true, worldTime=0, cyclePhase=2;
let importFrame=0;

function toast(message,duration=2250) {
  $('notice').textContent=message;
  $('notice').hidden=false;
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>$('notice').hidden=true,duration);
}

function pointAt(target) {
  const delta=v3.normal(v3.sub(target,view.eye));
  view.yaw=Math.atan2(delta[0],-delta[2]);
  view.pitch=Math.asin(delta[1]);
}

function direction(pitch=view.pitch) {
  return [Math.sin(view.yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(view.yaw)*Math.cos(pitch)];
}

function currentView() {
  return {eye:view.eye,target:v3.add(view.eye,direction()),fov:view.fov};
}

function limitHeight() {
  const [x,y,z]=view.eye;
  const ground=terrain.at(x,z);
  view.eye[1]=clamp(y,Math.max(WATER+.58,ground+.64),820);
}

function goHome(animate=false) {
  view.eye=[...homeView.eye];
  limitHeight();
  view.fov=homeView.fov;
  pointAt(homeView.target);
  introSince=animate&&!reduced?performance.now():0;
}

function active(group,value) {
  for (const b of $(group).querySelectorAll('button[data-value]')) b.setAttribute('aria-pressed',String(b.dataset.value===String(value)));
}

function reflectControls() {
  const {settings}=state;
  active('period',Math.floor(settings.period+.00001));
  active('season',settings.season);
  active('weather',settings.weather);
  active('cameras',state.camera);
  active('modes',settings.mode);
  $('cycle').setAttribute('aria-pressed',String(settings.cycle));
  $('navLab').setAttribute('aria-pressed',String(state.page==='lab'));
  $('navExplore').setAttribute('aria-pressed',String(state.page!=='lab'));
  $('seedRead').textContent=String(terrain?.config.seed??state.config.seed);
  for(const key of ['relief','frequency','octaves','persistence']) {
    const el=$(key);
    el.value=state.config[key];
    document.querySelector('[data-output="'+key+'"]').value=key==='octaves'?String(state.config[key]):state.config[key].toFixed(2);
  }
  $('seed').value=state.config.seed;
  $('quality').value=settings.quality;
  $('culling').checked=settings.culling;
}

function setPage(page) {
  if(page!==state.page) {
    pressed.clear();
    drag=null;
  }
  state.page=page;
  document.body.dataset.page=page;
  $('hero').hidden=page!=='home';
  $('lab').hidden=page!=='lab';
  $('envPanel').hidden=!['home','explore'].includes(page);
  $('photoTools').hidden=page!=='photo';
  $('photoFrame').hidden=page!=='photo';
  $('tourUi').hidden=page!=='tour';
  $('movement').hidden=page==='tour';
  document.querySelector('.topbar').hidden=page==='photo';
  $('hint').hidden=page!=='home'&&page!=='explore';
  document.querySelector('.hud').hidden=page==='photo';
  if(page!=='lab') state.settings.mode=0;
  const section=page==='lab'?'labControlHost':'envBody';
  $(section).append($('controls'));
  if(page==='lab') updateLab();
  reflectControls();
}

function setParams(open) {
  state.params=open;
  $('controls').hidden=!open;
  for(const id of ['paramsToggle','labParams']) $(id).setAttribute('aria-expanded',String(open));
  for(const id of ['paramsSign','labParamsSign']) $(id).textContent=open?'−':'＋';
}

function setEnvironment(open) {
  state.environment=open;
  $('envBody').hidden=!open;
  $('envToggle').textContent=open?'−':'+';
  $('envToggle').setAttribute('aria-expanded',String(open));
}

function setCamera(type) {
  if(state.page==='home') setPage('explore');
  state.camera=type;
  if(type==='walk') {
    if(terrain.at(view.eye[0],view.eye[2])<WATER+.16) {
      moveToShore();
    } else {
      view.eye[1]=terrain.at(view.eye[0],view.eye[2])+3.3;
    }
  }
  active('cameras',type);
  document.querySelectorAll('[data-flight]').forEach(button=>button.hidden=type!=='fly');
  toast(type==='walk'?'地面漫游 · 沿湖岸移动':'自由飞行 · Q / E 调整高度');
}

function moveToShore() {
  const origin=view.eye;
  let nearest=null;
  for(let r=6;r<=395&&!nearest;r+=7) {
    for(let i=0;i<36;i++) {
      const a=i/36*Math.PI*2;
      const x=clamp(origin[0]+Math.cos(a)*r,-880,880);
      const z=clamp(origin[2]+Math.sin(a)*r,-880,880);
      const y=terrain.at(x,z);
      if(y>WATER+1.0) {nearest=[x,y+3.3,z];break;}
    }
  }
  view.eye=nearest??[600,terrain.at(600,300)+3.3,300];
}

function eraseIntro() {introSince=0}

function dragView(e) {
  if(!drag||drag.pointer!==e.pointerId) return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(state.page==='home'&&Math.hypot(dx,dy)>2) setPage('explore');
  if(!drag) {
    // Entering exploration clears the old gesture state.
    drag={pointer:e.pointerId,x:e.clientX,y:e.clientY};
  }
  view.yaw+=dx*.0042;
  view.pitch=clamp(view.pitch-dy*.0038,-1.42,1.42);
  drag.x=e.clientX;drag.y=e.clientY;
}

function navigation(dt) {
  if(!['explore','lab','photo'].includes(state.page)||!pressed.size) return;
  const has=(...codes)=>codes.some(code=>pressed.has(code));
  const forward=Number(has('KeyW','ArrowUp'))-Number(has('KeyS','ArrowDown'));
  const right=Number(has('KeyD','ArrowRight'))-Number(has('KeyA','ArrowLeft'));
  const ascend=Number(has('KeyE'))-Number(has('KeyQ'));
  const fast=has('ShiftLeft','ShiftRight');
  const flight=state.camera==='fly'||state.page==='photo';
  const f=direction(flight?view.pitch:0);
  const r=[Math.cos(view.yaw),0,Math.sin(view.yaw)];
  const move=v3.add(v3.scale(f,forward),v3.scale(r,right));
  if(flight) move[1]+=ascend;
  if(!Math.hypot(...move)) return;
  const delta=v3.scale(v3.normal(move),(flight?(fast?165:62):(fast?31:14))*dt);
  const x=clamp(view.eye[0]+delta[0],-887,887);
  const z=clamp(view.eye[2]+delta[2],-887,887);
  const y=terrain.at(x,z);
  if(flight) {
    view.eye=[x,view.eye[1]+delta[1],z];
    limitHeight();
  } else if(y>=WATER+.13 && y-terrain.at(view.eye[0],view.eye[2])<Math.hypot(delta[0],delta[2])*1.36) {
    view.eye=[x,y+3.3,z];
  } else {
    const px=view.eye[0],pz=view.eye[2];
    if(terrain.at(x,pz)>=WATER+.13) view.eye=[x,terrain.at(x,pz)+3.3,pz];
    else if(terrain.at(px,z)>=WATER+.13) view.eye=[px,terrain.at(px,z)+3.3,z];
  }
}

function buildTerrain() {
  buildTimer=0;
  const prior=terrain;
  try {
    const mesh=new Terrain(state.config);
    renderer.load(mesh);
    terrain=mesh;
    if(!prior||state.page==='home') goHome(!prior);
    else if(state.camera==='walk'&&state.page!=='photo') {
      const ground=terrain.at(view.eye[0],view.eye[2]);
      if(ground<WATER+.16) moveToShore();
      else view.eye[1]=ground+3.3;
    } else limitHeight();
    $('vertexCount').textContent=number.format(terrain.heights.length);
    $('triangleCount').textContent=number.format(terrain.triangles.length/3);
    $('maxHeight').textContent=Math.round(terrain.max)+' m';
    mapDirty=true;
    if(state.page==='lab') updateLab();
    reflectControls();
  } catch(error) {
    fail(error);
  }
}

function scheduleBuild() {
  clearTimeout(buildTimer);
  buildTimer=setTimeout(buildTerrain,105);
}

function drawMap() {
  if(!terrain) return;
  const map=$('map'), ctx=map.getContext('2d'), w=map.width,h=map.height;
  const pixels=ctx.createImageData(w,h);
  const mode=state.settings.mode;
  const octave=Number($('octave').value);
  const range=terrain.max-terrain.min;
  for(let py=0;py<h;py++) for(let px=0;px<w;px++) {
    const x=(px/(w-1)-.5)*1630,z=(py/(h-1)-.5)*1190-137;
    let a,b,t;
    const y=terrain.at(x,z);
    if(mode===4) {
      const n=octave<0?terrain.fbm(x,z):terrain.octave(x,z,octave);
      t=clamp(.5+n*.86,0,1);
      a=[29,61,65]; b=[239,220,155];
    } else if(y<WATER) {
      t=clamp((y-terrain.min)/45,0,1); a=[23,57,75]; b=[63,121,140];
    } else {
      const scaled=(y-terrain.min)/range;
      t=scaled<.55?scaled/.55:(scaled-.55)/.45;
      a=scaled<.55?[49,86,68]:[136,161,116]; b=scaled<.55?[136,161,116]:[251,231,187];
    }
    const contour=mode!==4&&y>=WATER&&Math.abs((y+10)%20-10)<1.3?.7:1;
    const i=(py*w+px)*4;
    for(let channel=0;channel<3;channel++) pixels.data[i+channel]=mix(a[channel],b[channel],t)*contour;
    pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  if(mode!==4) {
    ctx.fillStyle='#122728dd';ctx.fillRect(w-30,5,24,22);
    ctx.fillStyle='#eff7e4';ctx.font='bold 12px system-ui';ctx.textAlign='center';
    ctx.fillText('N',w-18,20);
  }
  $('mapLow').textContent=mode===4?'−0.58':Math.floor(terrain.min)+' m';
  $('mapHigh').textContent=mode===4?'+0.58':Math.ceil(terrain.max)+' m';
  $('mapGradient').style.background=mode===4?'linear-gradient(90deg,#1d3d41,#efdca1)':'';
  map.setAttribute('aria-label',mode===4?'当前 Perlin 噪声数据':'当前实际地形高度图，北在上方');
  mapDirty=false;
}

function updateLab() {
  const mode=state.settings.mode;
  const [title,desc,equation]=explain[mode];
  $('algorithmTitle').textContent=title;
  $('algorithmText').textContent=desc;
  $('equation').textContent=equation;
  $('layers').hidden=mode!==4;
  const list=$('octave');
  if(list.length!==state.config.octaves+1) {
    const selected=Number(list.value);
    list.replaceChildren(new Option('叠加 fBm','-1'));
    for(let i=0;i<state.config.octaves;i++) {
      list.append(new Option('第 '+(i+1)+' 层 · '+2**i+'× 基频',i));
    }
    list.value=Math.min(selected,state.config.octaves-1);
  }
  if(mapDirty) drawMap();
}

function catmull(a,b,c,d,t) {
  return b.map((y,i)=>.5*((2*y)+(-a[i]+c[i])*t+(2*a[i]-5*y+4*c[i]-d[i])*t*t+(-a[i]+3*y-3*c[i]+d[i])*t*t*t));
}

function updateTour() {
  const p=Math.min(tour.elapsed/tourStep,tours.length-1.00001);
  const i=Math.floor(p), f=p-i;
  const a=tours[Math.max(0,i-1)],b=tours[i],c=tours[i+1],d=tours[Math.min(tours.length-1,i+2)];
  view.eye=catmull(a.eye,b.eye,c.eye,d.eye,f);
  limitHeight();
  pointAt(catmull(a.target,b.target,c.target,d.target,f));
  view.fov=mix(52,56,smooth(0,1,Math.sin(Math.PI*f)))*toRad;
  const chapter=tours[Math.min(3,Math.floor(p+.29))];
  state.settings.period=mix(b.period,c.period,smooth(.54,1,f));
  state.settings.weather=chapter.weather;
  state.settings.season=chapter.season;
  $('tourProgress').style.width=(100*tour.elapsed/tourLength)+'%';
  $('tourCount').textContent='导览 '+(Math.min(3,Math.floor(p+.29))+1)+' / 4';
  $('tourTitle').textContent=chapter.title;
}

function startTour() {
  if(tour) return;
  eraseIntro();
  tour={elapsed:0,paused:false,previous:{...state.settings}};
  state.settings.cycle=false;
  state.camera='fly';
  $('tourPause').textContent='暂停';
  setPage('tour');
  updateTour();
}

function stopTour(finished=false) {
  if(!tour) return;
  const previous=tour.previous;
  tour=null;
  if(!finished) Object.assign(state.settings,previous);
  cyclePhase=state.settings.period;
  state.camera='fly';
  setPage('explore');
  if(finished) toast('导览完成 · 可继续自由探索');
}

function photoToggle() {
  if(state.page==='tour') stopTour();
  if(state.page==='photo') {
    state.settings.mode=photoReturn.mode;
    setPage(photoReturn.page);
    if(state.camera==='walk') setCamera('walk');
  } else {
    eraseIntro();
    photoReturn={page:state.page,mode:state.settings.mode};
    setPage('photo');
    const fov=Math.round(view.fov/toRad);
    $('photoFov').value=fov;
    $('fovValue').value=fov+'°';
  }
}

function capture() {
  const button=$('capture');
  button.disabled=true;
  renderer.render(currentView(),state.settings,worldTime);
  canvas.toBlob(blob=>{
    button.disabled=false;
    if(!blob) {toast('当前浏览器未能生成 PNG');return;}
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.download='wild-basin-'+terrain.config.seed+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.png';
    link.href=url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),15000);
    toast('已生成 '+canvas.width+' × '+canvas.height+' PNG');
  },'image/png');
}

function reset() {
  tour=null;
  state.settings={...defaults};
  state.config={...DEFAULT_TERRAIN};
  state.camera='fly';
  cyclePhase=defaults.period;
  userQuality=false;
  pressed.clear();
  clearTimeout(buildTimer);
  setParams(false);
  setEnvironment(!mobile.matches);
  setPage('home');
  document.querySelectorAll('[data-flight]').forEach(button=>button.hidden=false);
  buildTerrain();
  goHome(true);
  toast('已恢复默认场景');
}

const movementKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','KeyQ','KeyE','ShiftLeft','ShiftRight']);

function wire() {
  $('controls').append($('terrainControls').content.cloneNode(true));
  $('home').onclick=()=>{if(tour) stopTour();state.camera='fly';setPage('home');goHome(true);};
  $('enter').onclick=()=>{eraseIntro();setPage('explore');canvas.focus({preventScroll:true});};
  $('navExplore').onclick=()=>{if(tour) stopTour();eraseIntro();setPage('explore');};
  $('navLab').onclick=()=>{if(tour) stopTour();eraseIntro();setPage('lab');};
  $('labClose').onclick=()=>setPage('explore');
  $('tour').onclick=startTour;$('replay').onclick=startTour;
  $('tourEnd').onclick=()=>stopTour();
  $('tourPause').onclick=()=>{tour.paused=!tour.paused;$('tourPause').textContent=tour.paused?'继续':'暂停';};
  $('reset').onclick=reset;
  $('envToggle').onclick=()=>setEnvironment(!state.environment);
  $('paramsToggle').onclick=$('labParams').onclick=()=>setParams(!state.params);
  $('help').onclick=()=>{pressed.clear();$('guide').showModal();};
  $('closeGuide').onclick=()=>$('guide').close();
  $('guide').addEventListener('click',e=>{if(e.target===$('guide')) $('guide').close();});
  $('reload').onclick=()=>location.reload();
  $('photo').onclick=$('photoExit').onclick=photoToggle;
  $('photoFov').oninput=e=>{view.fov=Number(e.target.value)*toRad;$('fovValue').value=e.target.value+'°';};
  $('capture').onclick=capture;
  $('octave').onchange=()=>{mapDirty=true;updateLab();};
  $('cycle').onclick=()=>{
    state.settings.cycle=!state.settings.cycle;
    cyclePhase=state.settings.period;
    $('cycle').setAttribute('aria-pressed',String(state.settings.cycle));
  };

  for(const group of ['period','season','weather','modes','cameras']) {
    $(group).addEventListener('click',e=>{
      const button=e.target.closest('[data-value]');
      if(!button) return;
      const value=button.dataset.value;
      if(group==='cameras') {setCamera(value);return;}
      if(group==='modes') {state.settings.mode=Number(value);mapDirty=true;updateLab();}
      else {
        state.settings[group]=group==='weather'?value:Number(value);
        if(group==='period') {
          state.settings.cycle=false;
          cyclePhase=state.settings.period;
          $('cycle').setAttribute('aria-pressed','false');
        }
      }
      active(group,value);
    });
  }

  function applySeed() {
    const seed=$('seed');
    if(!seed.value||!seed.checkValidity()) {seed.reportValidity();return;}
    state.config.seed=Number(seed.value);
    scheduleBuild();
  }
  $('seedApply').onclick=applySeed;
  $('seed').addEventListener('keydown',e=>{if(e.key==='Enter') applySeed();});
  $('reroll').onclick=()=>{
    const data=new Uint32Array(1);
    do {crypto.getRandomValues(data);} while(data[0]===state.config.seed);
    state.config.seed=data[0];
    $('seed').value=data[0];
    scheduleBuild();
  };
  for(const key of ['relief','frequency','octaves','persistence']) {
    $(key).oninput=e=>{
      const val=Number(e.target.value);
      state.config[key]=val;
      document.querySelector('[data-output="'+key+'"]').value=key==='octaves'?String(val):val.toFixed(2);
      scheduleBuild();
    };
  }
  $('quality').onchange=e=>{state.settings.quality=e.target.value;userQuality=true;};
  $('culling').onchange=e=>{state.settings.culling=e.target.checked;};

  canvas.addEventListener('pointerdown',e=>{
    if(state.page==='tour'||e.button>0)return;
    eraseIntro();
    drag={pointer:e.pointerId,x:e.clientX,y:e.clientY};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',dragView);
  for(const event of ['pointerup','lostpointercapture','pointercancel']) {
    canvas.addEventListener(event,e=>{if(drag?.pointer===e.pointerId) drag=null;});
  }
  canvas.addEventListener('wheel',e=>{
    if(state.page==='tour')return;
    e.preventDefault();eraseIntro();
    view.fov=clamp(view.fov+e.deltaY*.0007,32*toRad,87*toRad);
    if(state.page==='photo') {
      const fov=Math.round(view.fov/toRad);
      $('photoFov').value=fov;
      $('fovValue').value=fov+'°';
    }
  },{passive:false});

  for(const button of document.querySelectorAll('.touch-controls button')) {
    button.addEventListener('pointerdown',e=>{
      e.preventDefault();button.setPointerCapture(e.pointerId);pressed.add(button.dataset.key);
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture']) {
      button.addEventListener(event,()=>pressed.delete(button.dataset.key));
    }
  }

  window.addEventListener('keydown',e=>{
    if($('guide').open||e.ctrlKey||e.metaKey||e.altKey||e.target.matches?.('input,select,textarea')) return;
    if(e.code==='Escape') {
      if(state.page==='photo') photoToggle();
      else if(tour) stopTour();
      else if(state.page==='lab') setPage('explore');
      return;
    }
    if(e.code==='KeyP'&&!e.repeat) {photoToggle();return;}
    if(movementKeys.has(e.code) && !tour) {
      if(e.target.matches?.('button')&&!['KeyW','KeyA','KeyS','KeyD','KeyE','KeyQ','ShiftLeft','ShiftRight'].includes(e.code)) return;
      e.preventDefault();eraseIntro();
      if(state.page==='home')setPage('explore');
      pressed.add(e.code);
    }
  });
  window.addEventListener('keyup',e=>pressed.delete(e.code));
  window.addEventListener('blur',()=>pressed.clear());
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();cancelAnimationFrame(importFrame);toast('图形上下文暂时中断，等待恢复',6000);});
  canvas.addEventListener('webglcontextrestored',()=>{
    try {renderer=new Renderer(canvas);renderer.load(terrain);importFrame=requestAnimationFrame(frame);}
    catch(error) {fail(error);}
  });
}

function frame(now) {
  if(!terrain||!$('fatal').hidden)return;
  const dt=frameTime?clamp((now-frameTime)/1000,0,.065):0;
  frameTime=now;
  worldTime+=(reduced?.50:1)*dt;
  if(tour && !tour.paused) {
    tour.elapsed=Math.min(tourLength,tour.elapsed+dt);
    updateTour();
    if(tour.elapsed>=tourLength) stopTour(true);
  } else if(introSince&&state.page==='home') {
    const f=clamp((now-introSince)/5300,0,1);
    const p=smooth(0,1,f);
    view.eye=[homeView.eye[0]+(1-p)*11,homeView.eye[1]+(1-p)*6,homeView.eye[2]+(1-p)*22];
    limitHeight();
    pointAt(homeView.target);
    if(f===1) introSince=0;
  } else navigation(dt);
  if(state.settings.cycle&&!tour) {
    cyclePhase=(cyclePhase+dt/22)%4;
    const i=Math.floor(cyclePhase);
    state.settings.period=i+smooth(.32,1,cyclePhase-i);
    active('period',i);
  }
  try {
    renderer.render(currentView(),{...state.settings,mode:state.settings.mode===4?1:state.settings.mode},worldTime);
    if(state.page==='lab') {
      const {blocks,triangles}=renderer.mainTerrainStats;
      const output='主视图绘制 '+blocks+' / '+renderer.terrainChunks.length+' 块，'+triangles.toLocaleString('zh-CN')+' 个三角形';
      const stats=$('cullingStats');
      if(stats.value!==output) stats.value=output;
    }
  } catch(error) {fail(error);return;}
  measureFrames++;
  if(now-measureStart>=1000) {
    const fps=Math.round(measureFrames*1000/(now-measureStart));
    $('fps').textContent=fps+' FPS';
    measureStart=now;
    measureFrames=0;
    if(fps<25&&state.settings.quality==='standard'&&now-bootTime>3500&&!userQuality&&state.settings.mode===0) {
      qualitySamples++;
      if(qualitySamples>=3) {
        state.settings.quality='economy';
        $('quality').value='economy';
        toast('已切换省电品质以改善帧率');
      }
    } else qualitySamples=0;
  }
  $('altitude').textContent=Math.round(view.eye[1])+' m';
  $('loading').hidden=true;
  importFrame=requestAnimationFrame(frame);
}

function fail(error) {
  console.error(error);
  $('loading').hidden=true;
  $('fatal').hidden=false;
  $('fatalMessage').textContent=error.message||String(error);
}

try {
  renderer=new Renderer(canvas);
  wire();
  setEnvironment(state.environment);
  setPage('home');
  buildTerrain();
  bootTime=measureStart=performance.now();
  importFrame=requestAnimationFrame(frame);
} catch(error) {fail(error);}
