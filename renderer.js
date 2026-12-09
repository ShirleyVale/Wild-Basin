'use strict';

const v3 = {
  add: (a,b) => a.map((v,i) => v+b[i]),
  sub: (a,b) => a.map((v,i) => v-b[i]),
  scale: (a,s) => a.map(v => v*s),
  dot: (a,b) => a.reduce((v,x,i) => v+x*b[i],0),
  cross: (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
  normal: a => v3.scale(a,1/(Math.hypot(...a)||1))
};

function multiply(a,b) {
  const m = new Float32Array(16);
  for (let i=0; i<4; i++) for (let j=0;j<4;j++) {
    m[i*4+j] = a[j]*b[i*4]+a[j+4]*b[i*4+1]+a[j+8]*b[i*4+2]+a[j+12]*b[i*4+3];
  }
  return m;
}

function basis(eye,target,worldUp=[0,1,0]) {
  const forward=v3.normal(v3.sub(target,eye));
  const right=v3.normal(v3.cross(forward,worldUp));
  const up=v3.cross(right,forward);
  const matrix=[
    right[0],up[0],-forward[0],0, right[1],up[1],-forward[1],0, right[2],up[2],-forward[2],0,
    -v3.dot(right,eye),-v3.dot(up,eye),v3.dot(forward,eye),1
  ];
  return {forward,right,up,matrix};
}

function camera(eye,target,fov,aspect,worldUp) {
  const t=Math.tan(fov*.5), n=.36, f=3890;
  const projection=[1/(t*aspect),0,0,0, 0,1/t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0];
  const axes=basis(eye,target,worldUp);
  return {...axes,eye,tan:[t*aspect,t],vp:multiply(projection,axes.matrix)};
}

function frustumPlanes(matrix) {
  // The clip-space bounds are -w <= x, y, z <= w.
  return [0,1,2].flatMap(axis=>[-1,1].map(sign=>
    [0,4,8,12].map(column=>matrix[column+3]+sign*matrix[column+axis])));
}

function boundsVisible(chunk,planes) {
  return planes.every(([x,y,z,d])=>
    x*(x>=0?chunk.max[0]:chunk.min[0])+
    y*(y>=0?chunk.max[1]:chunk.min[1])+
    z*(z>=0?chunk.max[2]:chunk.min[2])+d>=-1e-5);
}

function packTerrainChunks(terrain,chunkSize=30) {
  const {cells,side,heights,triangles,step}=terrain;
  const indices=new Uint32Array(triangles.length);
  const chunks=[];
  let offset=0;
  for(let row=0;row<cells;row+=chunkSize) {
    for(let col=0;col<cells;col+=chunkSize) {
      const endRow=Math.min(row+chunkSize,cells);
      const endCol=Math.min(col+chunkSize,cells);
      const first=offset;
      let low=Infinity, high=-Infinity;
      for(let y=row;y<=endRow;y++) {
        for(let x=col;x<=endCol;x++) {
          const height=heights[y*side+x];
          low=Math.min(low,height);
          high=Math.max(high,height);
        }
        if(y===endRow) break;
        const start=(y*cells+col)*6;
        const strip=triangles.subarray(start,start+(endCol-col)*6);
        indices.set(strip,offset);
        offset+=strip.length;
      }
      chunks.push({first,count:offset-first,
        min:[col*step-WORLD,low,row*step-WORLD],
        max:[endCol*step-WORLD,high,endRow*step-WORLD]});
    }
  }
  return {indices,chunks};
}

function shadowCamera(sun) {
  const center=[0,55,-92], eye=v3.add(center,v3.scale(sun,920));
  const radius=730, near=18, far=2040;
  return multiply([1/radius,0,0,0, 0,1/radius,0,0, 0,0,-2/(far-near),0, 0,0,-(far+near)/(far-near),1],
    basis(eye,center).matrix);
}

function geometry(kind) {
  const values=[];
  const next=randomStream(391750+kind);
  function face(a,b,c,part,tone) {
    const n=v3.normal(v3.cross(v3.sub(b,a),v3.sub(c,a)));
    for (const p of [a,b,c]) values.push(...p,...n,part,tone);
  }

  function ring(x,y,z,rx,rz,sides,phase,irregularity) {
    return Array.from({length:sides},(_,i)=>{
      const a=i/sides*Math.PI*2+phase, r=1+(next()-.5)*irregularity;
      return [x+Math.cos(a)*rx*r,y+(next()-.5)*irregularity*rx*.42,z+Math.sin(a)*rz*r];
    });
  }
  function between(a,b,part) {
    for (let i=0;i<a.length;i++) {
      const j=(i+1)%a.length, tone=next();
      face(a[i],b[i],a[j],part,tone);
      face(a[j],b[i],b[j],part,tone*.91+.08);
    }
  }
  function cap(a,top,part) {
    for(let i=0;i<a.length;i++) face(a[i],top,a[(i+1)%a.length],part,next());
  }
  if (kind===0) {
    between(ring(0,0,0,.71,.65,6,.1,.21),ring(.19,12,.1,.16,.15,6,.1,0),0);
    for (let i=0;i<5;i++) {
      const y=3.5+i*2.58, r=4.04-i*.63, phase=i*.9;
      const low=ring(.10*i,y,.16*i,r*.69,r*.71,8,phase,.39);
      const tips=ring(.10*i,y+.52,.16*i,r,r*.88,8,phase,.70);
      between(low,tips,1);
      cap(tips,[.35+i*.09,y+6.05-i*.20,.68],1);
    }
  }
  if (kind===1) {
    between(ring(0,0,0,.56,.56,6,0,.16),ring(-.3,7.5,.16,.17,.15,6,0,.14),0);
    for(const [x,y,z,r] of [[0,5.1,0,3.0],[-2.19,5.25,.51,2.34],[1.72,6.0,-.69,2.67],[.2,7.85,.26,2.39],[.64,6.34,1.66,1.87]]) {
      const lower=ring(x,y-1.8,z,r*.68,r*.66,6,1,.42);
      const middle=ring(x,y,z,r,r*.92,6,1,.35);
      between(lower,middle,1);
      cap(middle,[x+.3,y+2.65,z-.41],1);
    }
  }
  if (kind===2) {
    const low=ring(0,.1,0,3.03,2.65,7,0,.8);
    const mid=ring(.34,1.66,-.4,2.71,2.26,7,0,.66);
    const top=ring(.27,3.19,-.31,1.62,1.34,7,.22,.68);
    between(low,mid,1); between(mid,top,1); cap(top,[.67,3.49,-.24],1);
  }
  if (kind===3) {
    for(let i=0;i<6;i++) {
      const a=next()*6.283, x=Math.cos(a), z=Math.sin(a), b=next()*.65, h=.85+next()*1.64, w=.06+next()*.14;
      const tone=next(), bend=.21+next()*.65;
      const l=[x*b-z*w,0,z*b+x*w], r=[x*b+z*w,0,z*b-x*w];
      const ml=[x*(b+bend*.51)-z*w*.69,h*.54,z*(b+bend*.51)+x*w*.69];
      const mr=[x*(b+bend*.51)+z*w*.69,h*.54,z*(b+bend*.51)-x*w*.69];
      face(l,r,ml,i===4?1:0,tone);face(r,mr,ml,i===4?1:0,tone);face(ml,mr,[x*(b+bend),h,z*(b+bend)],i===4?1:0,tone);
    }
  }
  if (kind===4) {
    for(let i=0;i<3;i++) {
      const x=(next()-.5)*1.6,z=(next()-.5)*1.6,h=.50+next()*.52;
      const tx=x+(next()-.4)*.28, tz=z+(next()-.4)*.28;
      face([x-.031,0,z],[x+.031,0,z],[tx,h+.04,tz],0,next());
      face([x,0,z-.031],[x,0,z+.031],[tx,h+.04,tz],0,next());
      face([x,h*.30,z],[x+.23,h*.53,z+.06],[x+.17,h*.23,z+.11],0,next());
      const petals=ring(tx,h,tz,.11+next()*.081,.115+next()*.049,5,next()*Math.PI,.39);
      for(let j=0;j<petals.length;j++) {
        const a=petals[j],b=petals[(j+1)%petals.length];
        face(a,[tx,h+.025,tz],b,1,next());
      }
      face([tx-.11,h-.045,tz],[tx+.12,h+.016,tz+.03],[tx-.025,h+.125,tz],1,next());
    }
  }
  if(kind===5) {
    between(ring(0,0,0,.63,.56,7,.1,.27),ring(.31,14.9,-.27,.10,.08,7,.1,.23),0);
    for(let i=0;i<8;i++) {
      const y=3.2+i*1.69, r=4.74-i*.49, phase=i*.81;
      const centerX=i*.067, centerZ=-i*.10;
      const tips=ring(centerX,y,centerZ,r,r*.95,14,phase,.36);
      for(let j=0;j<tips.length;j++) {
        const isBough=j%2===0, tip=tips[j], scale=isBough?1.0-next()*.18:.52+next()*.23;
        tip[0]=mix(centerX,tip[0],scale); tip[2]=mix(centerZ,tip[2],scale);
        tip[1]+=isBough?-r*.18:r*.17;
      }
      const raised=ring(centerX,y+1.26,centerZ,r*.57,r*.57,14,phase,.41);
      const inner=ring(centerX,y+.24,centerZ,r*.28,r*.27,14,phase,.34);
      between(tips, raised,1);
      cap(raised,[centerX+.28,y+4.35-i*.155,centerZ-.19],1);
      between(inner,tips,1);
    }
  }
  return new Float32Array(values);
}

function makeProgram(gl,sourceVertex,sourceFragment) {
  function shader(type,code) {
    const id=gl.createShader(type);
    gl.shaderSource(id,code);
    gl.compileShader(id);
    if(!gl.getShaderParameter(id,gl.COMPILE_STATUS)) {
      const log=gl.getShaderInfoLog(id);
      gl.deleteShader(id);
      throw new Error(log);
    }
    return id;
  }
  const v=shader(gl.VERTEX_SHADER,sourceVertex);
  const f=shader(gl.FRAGMENT_SHADER,sourceFragment);
  const program=gl.createProgram();
  gl.attachShader(program,v); gl.attachShader(program,f); gl.linkProgram(program);
  gl.deleteShader(v); gl.deleteShader(f);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const locations={};
  for(let i=0;i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i++) {
    const name=gl.getActiveUniform(program,i).name;
    locations[name]=gl.getUniformLocation(program,name);
  }
  return {program,locations};
}

const TIMES = [
  {sun:[-.57,.29,-.65],light:[.79,.51,.34],ambient:[.50,.62,.72],horizon:[.75,.69,.58],zenith:[.28,.47,.59],fog:[.69,.716,.69],density:.00175,day:.85},
  {sun:[-.39,.79,-.37],light:[.89,.86,.72],ambient:[.62,.72,.79],horizon:[.63,.78,.82],zenith:[.18,.48,.68],fog:[.54,.68,.75],density:.00091,day:1},
  {sun:[-.63,.29,-.72],light:[1.19,.74,.42],ambient:[.89,.99,1.05],horizon:[.99,.72,.47],zenith:[.19,.47,.70],fog:[.52,.68,.72],density:.00082,day:.93},
  {sun:[-.53,.58,-.75],light:[.14,.20,.35],ambient:[.17,.26,.43],horizon:[.10,.18,.28],zenith:[.025,.045,.092],fog:[.078,.129,.216],density:.00116,day:.035}
];

function atmosphere(period,weather) {
  const base=TIMES[Math.floor(period)%4], next=TIMES[(Math.floor(period)+1)%4], part=period%1;
  const result={};
  for (const key of Object.keys(base)) {
    result[key]=Array.isArray(base[key]) ? base[key].map((v,i)=>mix(v,next[key][i],part)) : mix(base[key],next[key],part);
  }
  result.sun=v3.normal(result.sun);
  if(weather!=='clear') {
    const haze=weather==='fog' ? 1.18 : .62;
    const tint=weather==='rain' ? [.43,.53,.56] : [.65,.72,.75];
    result.density += haze*.00146;
    result.light=result.light.map(v=>v*(weather==='fog'?.62:.51));
    result.horizon=result.horizon.map((v,i)=>mix(v,tint[i]*(.26+result.day*.74),.64));
    result.zenith=result.zenith.map((v,i)=>mix(v,tint[i]*(.22+result.day*.65),.54));
    result.fog=result.fog.map((v,i)=>mix(v,result.horizon[i],.63));
  }
  return result;
}

class Renderer {
  constructor(canvas) {
    this.canvas=canvas;
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'});
    if(!gl) throw new Error('浏览器没有提供 WebGL 2.0。请开启浏览器图形加速或使用支持 WebGL 2.0 的浏览器。');
    this.gl=gl;
    const fragment=(source)=>'#version 300 es\n'+GLSL.shared+source;
    this.progs={
      sky:makeProgram(gl,GLSL.screen,fragment(GLSL.sky)),
      ground:makeProgram(gl,GLSL.mesh,fragment(GLSL.ground)),
      water:makeProgram(gl,GLSL.mesh,fragment(GLSL.water)),
      plants:makeProgram(gl,GLSL.instance,fragment(GLSL.plants)),
      line:makeProgram(gl,GLSL.lineVertex,GLSL.line),
      drops:makeProgram(gl,GLSL.particleVertex,GLSL.particle)
    };
    this.empty=gl.createVertexArray();
    this.surface=this.array(new Float32Array([
      -900,WATER,-900, -900,WATER,900, 900,WATER,-900, 900,WATER,-900, -900,WATER,900, 900,WATER,900
    ]),3);
    this.terrainVAO=this.array(new Float32Array(6),6,true);
    this.normalVAO=this.array(new Float32Array(6),3);
    this.index=gl.createBuffer();
    this.edges=gl.createBuffer();
    this.plants=['pine','birch','rock','grass','bloom','fir'].map((name,i)=>this.makePlant(name,i));
    this.height=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.height);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    this.makeShadow();
    const rng=randomStream(79);
    const drops=new Float32Array(1500*4);
    for(let i=0;i<drops.length;i+=4) {
      drops[i]=rng()*112; drops[i+1]=rng()*72; drops[i+2]=rng()*112; drops[i+3]=rng();
    }
    this.drops=this.array(drops,4);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    this.shadowVP=shadowCamera(TIMES[2].sun);
  }

  array(data,size,normal=false) {
    const gl=this.gl, vao=gl.createVertexArray(), buffer=gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,normal?3:size,gl.FLOAT,false,size*4,0);
    if(normal) {
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1,3,gl.FLOAT,false,size*4,12);
    }
    gl.bindVertexArray(null);
    return {vao,buffer,count:data.length/size};
  }

  makePlant(name,index) {
    const gl=this.gl, shape=this.array(geometry(index),8,true), buffer=gl.createBuffer();
    gl.bindVertexArray(shape.vao);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2,2,gl.FLOAT,false,32,24);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    for(let i=3;i<=4;i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,(i-3)*16);
      gl.vertexAttribDivisor(i,1);
    }
    gl.bindVertexArray(null);
    return {name,index,shape,buffer,count:0};
  }

  makeShadow() {
    const gl=this.gl;
    this.shadowTexture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.shadowTexture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,1024,1024,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    for (const parameter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,parameter,gl.LINEAR);
    for (const parameter of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,parameter,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
    this.shadowFBO=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadowFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,this.shadowTexture,0);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    this.checkFramebuffer('阴影');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }

  checkFramebuffer(label) {
    const status=this.gl.checkFramebufferStatus(this.gl.FRAMEBUFFER);
    if(status!==this.gl.FRAMEBUFFER_COMPLETE) throw new Error(label+'帧缓冲初始化失败 ('+status+')');
  }

  resize(quality) {
    const gl=this.gl;
    const device=Math.min(window.devicePixelRatio||1,1.55);
    const scale=quality==='economy' ? .72 : 1;
    const w=Math.max(2,Math.min(2050,Math.round(this.canvas.clientWidth*device*scale)));
    const h=Math.max(2,Math.min(1480,Math.round(this.canvas.clientHeight*device*scale)));
    if(this.reflection && w===this.canvas.width && h===this.canvas.height) return;
    this.canvas.width=w; this.canvas.height=h;
    if(this.reflection) {
      gl.deleteTexture(this.reflection.texture);
      gl.deleteRenderbuffer(this.reflection.depth);
      gl.deleteFramebuffer(this.reflection.fbo);
    }
    const ratio=quality==='economy' ? .41 : .58;
    const rw=Math.max(2,Math.round(w*ratio)), rh=Math.max(2,Math.round(h*ratio));
    const texture=gl.createTexture(), depth=gl.createRenderbuffer(), fbo=gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,rw,rh,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR);
    for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,rw,rh);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    this.checkFramebuffer('湖面反射');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    this.reflection={texture,depth,fbo,w:rw,h:rh};
  }

  load(terrain) {
    const gl=this.gl;
    this.terrain=terrain;
    const upload=(buffer,data)=>{
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    };
    upload(this.terrainVAO.buffer,terrain.vertices);
    const segments=terrain.normalSegments();
    upload(this.normalVAO.buffer,segments);
    this.normalVAO.count=segments.length/3;
    gl.bindVertexArray(this.terrainVAO.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.index);
    const {indices,chunks}=packTerrainChunks(terrain);
    this.terrainChunks=chunks;
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.edges);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,terrain.edges,gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D,this.height);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,terrain.side,terrain.side,0,gl.RED,gl.FLOAT,terrain.heights);
    const plants=populate(terrain);
    for(const obj of this.plants) {
      upload(obj.buffer,plants[obj.name]);
      obj.count=plants[obj.name].length/8;
    }
    this.shadowKey='';
  }

  use(name) {
    const {gl}=this;
    const {program,locations}=this.progs[name];
    gl.useProgram(program);
    this.u=locations;
  }

  mat(key,value) { if(this.u[key]) this.gl.uniformMatrix4fv(this.u[key],false,value); }
  vec(key,value) { if(this.u[key]) this.gl['uniform'+value.length+'fv'](this.u[key],value); }
  float(key,value) { if(this.u[key]) this.gl.uniform1f(this.u[key],value); }
  int(key,value) { if(this.u[key]) this.gl.uniform1i(this.u[key],value); }

  common(cam,env,pass,mode) {
    this.mat('uVP',cam.vp);
    this.mat('uShadowVP',this.shadowVP);
    this.vec('uEye',cam.eye);
    this.vec('uSun',env.sun); this.vec('uLight',env.light); this.vec('uAmbient',env.ambient);
    this.vec('uHorizon',env.horizon); this.vec('uZenith',env.zenith); this.vec('uFogTint',env.fog);
    this.float('uDay',env.day); this.float('uFog',env.density); this.float('uTime',env.time);
    this.float('uWeather',env.weather); this.float('uSeason',env.season);
    this.int('uShadow',1); this.int('uPass',pass); this.int('uMode',mode);
  }

  drawSky(cam,env,mode) {
    const gl=this.gl;
    this.use('sky');
    this.common(cam,env,0,mode);
    this.vec('uRight',cam.right); this.vec('uUp',cam.up); this.vec('uForward',cam.forward);
    this.vec('uTan',cam.tan);
    gl.bindVertexArray(this.empty);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.depthMask(true);
  }

  drawTerrain(cam,env,pass,mode,culling=false) {
    const gl=this.gl;
    this.use('ground');
    this.common(cam,env,pass,mode);
    this.vec('uHeightRange',[this.terrain.min,this.terrain.max]);
    gl.bindVertexArray(this.terrainVAO.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.index);
    if(mode===2) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1,1);
    }
    const total=this.terrain.triangles.length;
    if(culling) {
      const planes=frustumPlanes(cam.vp);
      let first=0, count=0, submitted=0, blocks=0;
      for(const chunk of this.terrainChunks) {
        if(boundsVisible(chunk,planes)) {
          if(count===0) first=chunk.first;
          count+=chunk.count;
          submitted+=chunk.count;
          blocks++;
        } else if(count) {
          gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,first*Uint32Array.BYTES_PER_ELEMENT);
          count=0;
        }
      }
      if(count) gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,first*Uint32Array.BYTES_PER_ELEMENT);
      this.mainTerrainStats={blocks,triangles:submitted/3};
    } else {
      gl.drawElements(gl.TRIANGLES,total,gl.UNSIGNED_INT,0);
      if(pass===0) this.mainTerrainStats={blocks:this.terrainChunks.length,triangles:total/3};
    }
    if(mode===2) gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  drawPlants(cam,env,pass,quality) {
    const gl=this.gl;
    this.use('plants');
    this.common(cam,env,pass,0);
    for (const obj of this.plants) {
      if(obj.index===3 && (pass===2 || (pass===1 && quality==='economy'))) continue;
      if(obj.index===4 && pass!==0) continue;
      this.int('uKind',obj.index===5?0:obj.index);
      gl.bindVertexArray(obj.shape.vao);
      const density=quality==='economy' ? (obj.index===3||obj.index===4?.54:.70) : 1;
      gl.drawArraysInstanced(gl.TRIANGLES,0,obj.shape.count,Math.floor(obj.count*density));
    }
  }

  drawDiagnostics(cam,mode) {
    const gl=this.gl;
    this.use('line');
    this.mat('uVP',cam.vp);
    gl.enable(gl.BLEND);
    if(mode===2) {
      this.vec('uColor',[.38,.84,.75,.70]);
      gl.bindVertexArray(this.terrainVAO.vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.edges);
      gl.drawElements(gl.LINES,this.terrain.edges.length,gl.UNSIGNED_INT,0);
    }
    if(mode===3) {
      this.vec('uColor',[.98,.73,.30,.94]);
      gl.bindVertexArray(this.normalVAO.vao);
      gl.drawArrays(gl.LINES,0,this.normalVAO.count);
    }
    gl.disable(gl.BLEND);
  }

  render(view,settings,seconds) {
    const gl=this.gl, {canvas}=this;
    this.resize(settings.quality);
    const env=atmosphere(settings.period,settings.weather);
    Object.assign(env,{season:settings.season,time:seconds,weather:{clear:0,fog:.70,rain:1,snow:2}[settings.weather]});
    const aspect=canvas.width/canvas.height;
    const cam=camera(view.eye,view.target,view.fov,aspect);
    const mode=settings.mode;
    const reflector=this.reflection;
    if(mode===0) {
      const key=env.sun.map(x=>Math.round(x*19)).join(',')+'/'+settings.quality;
      gl.activeTexture(gl.TEXTURE1);
      if(env.day>.12 && this.shadowKey!==key) {
        this.shadowKey=key;
        this.shadowVP=shadowCamera(env.sun);
        gl.bindTexture(gl.TEXTURE_2D,null);
        gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadowFBO);
        gl.viewport(0,0,1024,1024); gl.clear(gl.DEPTH_BUFFER_BIT);
        this.drawTerrain({vp:this.shadowVP,eye:cam.eye},env,2,0);
        this.drawPlants({vp:this.shadowVP,eye:cam.eye},env,2,settings.quality);
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,this.shadowTexture);
      const mirror=p=>[p[0],2*WATER-p[1],p[2]];
      const mirrored=camera(mirror(view.eye),mirror(view.target),view.fov,aspect,[0,-1,0]);
      gl.bindFramebuffer(gl.FRAMEBUFFER,reflector.fbo);
      gl.viewport(0,0,reflector.w,reflector.h);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      this.drawSky(mirrored,env,0);
      this.drawTerrain(mirrored,env,1,0);
      this.drawPlants(mirrored,env,1,settings.quality);
      this.mirrorVP=mirrored.vp;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    this.drawSky(cam,env,mode);
    this.drawTerrain(cam,env,0,mode,settings.culling);
    if(mode===2 || mode===3) this.drawDiagnostics(cam,mode);
    if(mode===0) {
      this.drawPlants(cam,env,0,settings.quality);
      this.use('water');
      this.common(cam,env,0,0);
      this.mat('uReflectionVP',this.mirrorVP);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,reflector.texture);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D,this.height);
      this.int('uReflection',0); this.int('uHeight',2); this.int('uGrid',this.terrain.cells);
      gl.bindVertexArray(this.surface.vao);
      gl.drawArrays(gl.TRIANGLES,0,6);
      if(env.weather>=1) {
        this.use('drops');
        this.common(cam,env,0,0);
        this.float('uPixel',canvas.width/Math.max(1,canvas.clientWidth));
        gl.enable(gl.BLEND); gl.depthMask(false);
        gl.bindVertexArray(this.drops.vao);
        gl.drawArrays(gl.POINTS,0,settings.quality==='economy'?850:this.drops.count);
        gl.depthMask(true); gl.disable(gl.BLEND);
      }
    }
    gl.bindVertexArray(null);
  }
}
