'use strict';

const GLSL = {
shared: `
precision highp float;
uniform vec3 uEye, uSun, uLight, uAmbient, uHorizon, uZenith, uFogTint;
uniform float uTime, uDay, uFog, uWeather, uSeason;
uniform mat4 uShadowVP;
uniform highp sampler2DShadow uShadow;
uniform int uPass, uMode;
const float lake = 13.0;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float grain(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.0),f.x),f.y);
}

float cloud(vec2 p) {
  return grain(p)*.57 + grain(p*2.16+8.1)*.25 + grain(p*4.39)*.12 + grain(p*8.6)*.06;
}

bool raining() { return uWeather>.9 && uWeather<1.1; }

vec3 sky(vec3 r) {
  float y = max(0.0, r.y);
  float s = max(0.0, dot(r,uSun));
  vec3 c = mix(uHorizon,uZenith,smoothstep(0.0,.68,pow(y,.74)));
  c += uLight * (pow(s, 10.0)*.13 + pow(s, 70.0)*.22 + pow(s,320.0)*.19);
  c += uLight * smoothstep(.99920,.99960,s)*1.32;
  float moon = dot(r, normalize(vec3(-.53,.58,-.75)));
  c += vec3(.55,.72,.92)*(1.0-uDay)*(smoothstep(.99955,.99984,moon)*.83+pow(max(0.0,moon),75.0)*.09);
  vec2 starCell = vec2(atan(r.x,-r.z)*260.0,r.y*280.0);
  float stars = step(.987,hash(floor(starCell)))*(1.0-smoothstep(.04,.38,length(fract(starCell)-.5)));
  c += vec3(.73,.88,1.0)*stars*(1.0-smoothstep(.06,.45,uDay))*smoothstep(.015,.25,y)*(1.0-uWeather*.85);

  vec2 p = r.xz / (y+.115) * vec2(1.06,2.13);
  p.x += uTime*.008;
  float mist = cloud(p);
  float cover = smoothstep(.47-uWeather*.16,.70-uWeather*.13,mist) * smoothstep(.006,.17,y);
  vec3 cloudColor = mix(uZenith*.68+uAmbient*.36, mix(uHorizon*1.11,uLight,.27), smoothstep(.42,.74,mist));
  c = mix(c,cloudColor,cover*(.35+.48*uWeather));
  float wisp = cloud(p*vec2(.57,1.3)+vec2(8.0,-12.0));
  float ribbons = smoothstep(.56,.70,wisp)*smoothstep(.017,.13,y)*(1.0-smoothstep(.25,.72,y));
  c = mix(c, mix(uHorizon*.91,uLight,.35),ribbons * (.14+.22*uDay));
  return c;
}

vec3 fogged(vec3 color, vec3 p) {
  float d = distance(uEye,p);
  float low = exp(-max(0.0,(max(p.y,lake)-lake))*.020);
  float amount = 1.0-exp(-d*uFog*(.56+.86*low));
  return mix(color,uFogTint,clamp(amount,0.0,.97));
}

float shade(vec3 p, float nl) {
  vec4 projected = uShadowVP * vec4(p,1);
  vec3 q = projected.xyz/projected.w*.5+.5;
  if (q.x<.002 || q.x>.998 || q.y<.002 || q.y>.998 || q.z<0.0 || q.z>1.0 || uDay<.12) return 1.0;
  q.z -= mix(.0021,.00065,nl);
  float sum = texture(uShadow, vec3(q.xy+vec2(-.72,-.72)/1024.0,q.z))
    + texture(uShadow, vec3(q.xy+vec2(.72,-.72)/1024.0,q.z))
    + texture(uShadow, vec3(q.xy+vec2(-.72,.72)/1024.0,q.z))
    + texture(uShadow, vec3(q.xy+vec2(.72,.72)/1024.0,q.z));
  return .24+sum*.19;
}

vec3 lightSurface(vec3 albedo,vec3 n,vec3 p,float specular) {
  float nl = max(0.0,dot(n,uSun));
  float visibility = shade(p,nl);
  vec3 halfVector = normalize(normalize(uEye-p)+uSun);
  float spec = pow(max(0.0,dot(halfVector,n)),32.0) * specular * nl;
  float ambient = mix(.39,1.0,clamp(.5+.5*n.y,0.0,1.0));
  float skyFill = .86+.14*n.y + .16*max(0.0,dot(n,normalize(vec3(-.43,.62,.67))));
  return albedo*(uAmbient*ambient*skyFill+uLight*nl*visibility)+uLight*spec*visibility;
}

vec3 grade(vec3 c) {
  c = max(c,0.0);
  return pow(clamp((c*(1.0+c/2.7))/(1.0+c*.76),0.0,1.0),vec3(.91));
}
`,
screen: `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vUV = p;
  gl_Position = vec4(p, .9999, 1);
}`,
sky: `
in vec2 vUV;
out vec4 frag;
uniform vec3 uRight, uUp, uForward;
uniform vec2 uTan;
void main() {
  vec3 ray = normalize(uForward+vUV.x*uTan.x*uRight+vUV.y*uTan.y*uUp);
  vec3 c = sky(ray);
  if (uMode > 0) c = mix(vec3(.042,.077,.084),vec3(.12,.21,.22),max(0.0,ray.y));
  frag = vec4(grade(c),1.0);
}`,
mesh: `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
uniform mat4 uVP;
out vec3 vP, vN;
void main() {
  vP = position; vN = normal;
  gl_Position = uVP * vec4(vP,1.0);
}`,
ground: `
in vec3 vP, vN;
out vec4 frag;
uniform vec2 uHeightRange;
void main() {
  if (uPass == 2) { frag=vec4(0.0); return; }
  if (uPass == 1 && vP.y < lake+.06) discard;
  vec3 n = normalize(vN);
  if (uMode == 1) {
    float h = clamp((vP.y-uHeightRange.x)/(uHeightRange.y-uHeightRange.x),0.0,1.0);
    vec3 c = mix(vec3(.045,.20,.24),vec3(.38,.75,.61),smoothstep(.02,.58,h));
    c = mix(c,vec3(.98,.91,.68),smoothstep(.48,1.0,h));
    float band = abs(fract(vP.y/15.0+.5)-.5);
    c *= mix(.66,1.0,smoothstep(.02,.11,band));
    frag=vec4(c,1.0); return;
  }
  if (uMode == 2 || uMode == 3) {
    vec3 c = uMode == 2 ? vec3(.047,.125,.132) : vec3(.09,.23,.25)*(.54+.46*n.y);
    frag=vec4(c,1.0); return;
  }
  float broad = cloud(vP.xz*.033);
  float detailFade=1.0-smoothstep(85.0,420.0,length(uEye-vP));
  float micro=mix(.52, grain(vP.xz*.95)*.73+grain(vP.xz*2.71)*.27,detailFade);
  float meadow=grain(vP.xz*.073 + vec2(9.3,3.6));
  float climate = grain(vP.xz*.007+25.0);
  vec3 grass = mix(vec3(.054,.191,.092),vec3(.39,.46,.169),broad*.55+meadow*.45);
  if (uSeason<.5) grass = mix(vec3(.15,.28,.14),vec3(.36,.43,.18),broad);
  if (uSeason>1.5) grass = mix(vec3(.197,.222,.12),vec3(.39,.318,.135),broad);
  vec3 rock = mix(vec3(.226,.299,.326),vec3(.473,.471,.418),broad);
  float stratum = vP.y*.17+vP.x*.049+vP.z*.073+23.0*grain(vP.xz*.014);
  float seam = smoothstep(.28,.7,grain(vec2(stratum,vP.x*.049-vP.z*.04)));
  float fissure = pow(1.0 - abs(grain(vec2(stratum*.85,vP.x*.091-vP.z*.07))-.5)*2.0,6.0);
  rock *= .86+.21*seam-.13*fissure;
  float steep = 1.0-n.y;
  float rockWeight = max(smoothstep(.093,.36,steep+broad*.045),smoothstep(167.0,253.0,vP.y+broad*31.0));
  vec3 surface = mix(grass,rock,rockWeight);
  float snowline = 239.0 - (uSeason>2.5 ? 197.0 : (uSeason>1.5 ? 29.0 : (uSeason<.5 ? 20.0 : 0.0)));
  float snow = smoothstep(snowline-23.0,snowline+19.0,vP.y+climate*65.0-steep*(82.0+seam*75.0));
  vec3 ice = mix(vec3(.60,.72,.78),vec3(.89,.92,.87),broad);
  surface = mix(surface,ice,snow);
  float pebbles=grain(vP.xz*1.85+2.1);
  vec3 shore=mix(vec3(.165,.177,.139),vec3(.54,.47,.32),.36*broad+.64*pebbles);
  shore*=.68+.32*smoothstep(lake-.3,lake+3.4,vP.y);
  float grassline=smoothstep(lake+.5,lake+9.0,vP.y+broad*3.1);
  surface = mix(shore,surface,grassline);
  float wet=raining()?mix(1.0,rockWeight,grassline)*(1.0-snow):0.0;
  float specular=.028+.025*(1.0-rockWeight)+.14*wet;
  vec3 lit = lightSurface(surface*(.77+.29*broad+.16*micro)*(1.0-.22*wet),n,vP,specular);
  frag=vec4(grade(fogged(lit,vP)),1.0);
}`,
instance: `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 traits;
layout(location=3) in vec4 originSize;
layout(location=4) in vec4 variation;
uniform mat4 uVP;
uniform float uTime, uWeather;
uniform highp int uKind;
out vec3 vP,vN;
out vec2 vTraits;
out vec4 vVar;
out float vLocalY;
void main() {
  vec3 p=position;
  float foreground=1.0-smoothstep(90.0,215.0,distance(originSize.xz,vec2(118.0,290.0)));
  vec3 shape=vec3(1.0);
  if(uKind==2) {
    vec3 profile=variation.y<.33 ? vec3(1.35,.63,.89) :
      (variation.y<.66 ? vec3(.85,1.18,1.07) : vec3(.97,.86,1.31));
    shape=mix(shape,profile,foreground);
  } else if(uKind<2) {
    vec3 profile=vec3(.75+.58*variation.z,.88+.23*variation.w,.79+.49*variation.z);
    shape=mix(shape,profile,foreground);
  }
  p*=shape;
  float wind=(sin(uTime*1.9+originSize.x*.11+originSize.z*.083)+sin(uTime*3.7+variation.z*6.0)*.31);
  float flexible = uKind>=3 ? .13 : (uKind==2 ? 0.0 : .019);
  p.x += (wind+.5)*p.y*flexible*(1.0+uWeather*1.4);
  float s=sin(variation.x), c=cos(variation.x);
  mat2 rot=mat2(c,s,-s,c);
  p.xz = rot * p.xz;
  vN = normal/shape;
  vN.xz = rot * vN.xz;
  vP = originSize.xyz + p*originSize.w;
  vTraits = traits;
  vVar = variation;
  vLocalY = position.y;
  gl_Position=uVP*vec4(vP,1);
}`,
plants: `
in vec3 vP,vN;
in vec2 vTraits;
in vec4 vVar;
in float vLocalY;
uniform highp int uKind;
out vec4 frag;
void main() {
  if (uPass == 2) { frag=vec4(0.0); return; }
  if (uPass == 1 && vP.y < lake+.06) discard;
  float detail = vTraits.y*.43 + vVar.y*.57;
  vec3 c;
  if (uKind==2) {
    c=mix(vec3(.24,.27,.26),vec3(.44,.46,.42),detail);
    float closeDetail=1.0-smoothstep(45.0,105.0,distance(uEye,vP));
    float strata=grain(vec2(vP.y*.89+vP.x*.25,vP.z*.42));
    c*=mix(1.0,.78+.35*strata,closeDetail);
  }
  else if(uKind==4) {
    if(vTraits.x<.5) c=mix(vec3(.12,.255,.114),vec3(.29,.39,.13),detail);
    else {
      vec3 flower=vVar.y>.58?vec3(.72,.69,.31):mix(vec3(.26,.27,.52),vec3(.72,.63,.70),detail);
      if(uSeason<.5) flower=mix(flower,vec3(.84,.71,.71),.38);
      if(uSeason>1.5) flower=mix(vec3(.26,.155,.077),vec3(.58,.44,.21),detail);
      if(uSeason>2.5) flower=mix(flower,vec3(.71,.76,.76),.73);
      c=flower;
    }
  } else if (uKind==3) {
    c=mix(vec3(.075,.17,.09),vec3(.41,.49,.16),detail);
    if (uSeason>1.5) c=mix(vec3(.12,.16,.09),vec3(.46,.36,.14),detail);
    if (uSeason>2.5) c=mix(c,vec3(.6,.68,.67),.63);
    if (vTraits.x>.5 && uSeason<1.5) c=mix(c,vec3(.75,.61,.23),.77);
    c *= .63+.17*vLocalY;
  } else if (vTraits.x<.5) {
    c=uKind==0 ? vec3(.22,.14,.087) : vec3(.64,.57,.49)*(.63+.38*grain(vP.xy*2.3));
  } else {
    c = uKind==0 ? mix(vec3(.031,.116,.076),vec3(.21,.39,.225),detail) :
        mix(vec3(.15,.26,.074),vec3(.48,.53,.16),detail);
    if (uSeason<.5 && uKind==1) c=mix(c,vec3(.67,.46,.46),smoothstep(.47,.88,vVar.y));
    if (uSeason>1.5 && uSeason<2.5) {
      if (uKind==1) c=mix(vec3(.41,.13,.048),vec3(.79,.51,.13),detail);
      if (uKind==0 && vVar.y>.71) c=mix(c,vec3(.48,.29,.077),.72);
    }
    if (uSeason>2.5) {
      float frost = smoothstep(.18,.82,normalize(vN).y)*(.42+.45*vVar.z);
      c=mix(c,vec3(.69,.76,.79),frost);
    }
    c *= (.73+.27*smoothstep(0.0,uKind==0?15.0:9.0,vLocalY))*(.91+.19*vVar.z);
  }
  vec3 n=normalize(vN);
  if (uKind>=3) n=normalize(vec3(n.x*.38,.9,n.z*.38));
  float wet=uKind==2 && raining()?1.0:0.0;
  frag=vec4(grade(fogged(lightSurface(c*(1.0-.18*wet),n,vP,.013+.12*wet),vP)),1);
}`,
water: `
in vec3 vP;
out vec4 frag;
uniform mat4 uReflectionVP;
uniform sampler2D uReflection, uHeight;
uniform int uGrid;
float bed(vec2 xz) {
  vec2 q = clamp((xz+900.0)/1800.0*float(uGrid),vec2(0),vec2(float(uGrid)-.001));
  ivec2 i = ivec2(q);
  vec2 f = fract(q);
  float a=texelFetch(uHeight,i,0).r,b=texelFetch(uHeight,i+ivec2(1,0),0).r;
  float c=texelFetch(uHeight,i+ivec2(0,1),0).r,d=texelFetch(uHeight,i+1,0).r;
  return f.x+f.y<1.0 ? a+f.x*(b-a)+f.y*(c-a) : d+(1.0-f.x)*(c-d)+(1.0-f.y)*(b-d);
}
vec3 rainRing(vec2 point,float salt,float width) {
  vec2 cell=floor(point);
  float clock=uTime*.88+hash(cell+salt);
  float age=fract(clock);
  if(age>.76 || hash(cell+floor(clock)*vec2(11.7,7.3)+salt)<.24) return vec3(0);
  vec2 center=.5+.34*(vec2(hash(cell+salt+floor(clock)*3.19),
                          hash(cell-salt-floor(clock)*7.13))-.5);
  vec2 delta=fract(point)-center;
  float distanceToCenter=length(delta);
  float radius=mix(.025,.29,age/.76);
  float edge=distanceToCenter-radius;
  float ring=(1.0-smoothstep(.0,width,abs(edge)))*(1.0-smoothstep(.12,.76,age));
  return vec3(delta/max(distanceToCenter,.001)*ring*clamp(-edge/width,-1.0,1.0),ring);
}
void main() {
  vec2 p=vP.xz;
  float depth=max(0.0,lake-bed(p));
  vec4 q=uReflectionVP*vec4(vP,1);
  vec2 uv=(q.xy/q.w)*.5+.5;
  vec3 v=normalize(uEye-vP);
  float w1=dot(p,vec2(.123,.178))+uTime*1.13;
  float w2=dot(p,vec2(-.35,.18))-uTime*1.34;
  float w3=dot(p,vec2(.55,.16))+uTime*1.92+grain(p*.07)*3.0;
  float w4=dot(p,vec2(.055,.077))-uTime*.51;
  float ripple=(.54+.46*smoothstep(0.0,6.0,depth))*(1.0+uWeather*.9);
  vec3 impacts=vec3(0);
  vec2 rainGrid=p/5.2;
  float ringWidth=clamp(fwidth(rainGrid.x)+fwidth(rainGrid.y),.016,.038);
  if(raining()) {
    float fade=1.0-smoothstep(50.0,155.0,length(uEye-vP));
    if(fade>0.0) impacts=(rainRing(rainGrid,13.1,ringWidth)+rainRing(rainGrid+.47,73.2,ringWidth))*fade;
  }
  vec2 slope=vec2(sin(w1)*.021+sin(w2)*.011+sin(w3)*.009,cos(w4)*.025+cos(w2)*.009+sin(w3)*.008);
  slope=slope*ripple+impacts.xy*.11;
  vec3 n=normalize(vec3(slope.x,1.0,slope.y));
  vec3 r=reflect(-v,n);
  vec3 refl=texture(uReflection, clamp(uv+vec2(n.x,n.z)*.16,.004,.996)).rgb;
  float fresnel=.10+.84*pow(1.0-max(0.0,dot(n,v)),3.4);
  vec3 shallow=vec3(.25,.39,.28)+grain(p*2.05+vec2(uTime*.19))*vec3(.08,.093,.048);
  vec3 deep=mix(vec3(.012,.054,.072),vec3(.043,.32,.355),uDay);
  vec3 water=mix(shallow*(.25+uDay*.65),deep,smoothstep(0.0,13.0,depth));
  float glint=pow(max(0.0,dot(r,uSun)),mix(95.0,235.0,uDay));
  float shoreline = 1.0-smoothstep(.30,2.45,depth);
  float foam=shoreline*smoothstep(.47,.79,grain(p*1.08+vec2(uTime*.21)))*
    (.57+.43*sin(w2+w1*.13))*smoothstep(.01,.25,depth);
  float shimmer = .83+.17*grain(p*.93+uTime*.27);
  vec3 c=mix(grade(fogged(water,vP)),refl*shimmer,min(1.0,fresnel+.115))+uLight*glint*.55+vec3(.29,.34,.25)*foam*uDay;
  c+=vec3(.45,.68,.72)*impacts.z*(.026+.066*uDay);
  frag=vec4(c,1.0);
}`,
lineVertex: `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
uniform mat4 uVP;
void main() { gl_Position = uVP*vec4(position,1); }`,
line: `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 frag;
void main() { frag = uColor; }`,
particleVertex: `#version 300 es
precision highp float;
layout(location=0) in vec4 particle;
uniform mat4 uVP;
uniform vec3 uEye;
uniform float uTime,uWeather,uPixel;
out float vOpacity;
void main() {
  float snow=step(1.5,uWeather);
  float speed=mix(33.0,5.2,snow);
  vec3 p=uEye+vec3(mod(particle.x+uTime*(1.8+snow*1.6),112.0)-56.0,
    mod(particle.y-uTime*speed,72.0)-27.0,mod(particle.z-uTime*1.4,112.0)-56.0);
  p.x+=sin(uTime*1.4+particle.w*15.0)*snow*2.0;
  gl_Position=uVP*vec4(p,1.0);
  gl_PointSize=clamp(mix(8.0,4.0,snow)*uPixel*23.0/max(2.0,gl_Position.w),2.0,14.0*uPixel);
  vOpacity=smoothstep(1.3,12.0,gl_Position.w);
}`,
particle: `#version 300 es
precision highp float;
uniform float uWeather;
in float vOpacity;
out vec4 frag;
void main() {
  vec2 p=gl_PointCoord-.5;
  float a;
  if (uWeather>1.5) a=(1.0-smoothstep(.08,.50,length(p)))*.73;
  else a=(1.0-smoothstep(.018,.14,abs(p.x+p.y*.21)))*(1.0-smoothstep(.24,.5,abs(p.y)))*.48;
  frag=vec4(.76,.86,.94,a*vOpacity);
}`
};
