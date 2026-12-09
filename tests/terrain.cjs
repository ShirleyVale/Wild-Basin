const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');
const {performance} = require('node:perf_hooks');
const context = vm.createContext({assert,performance,console});
const source = ['terrain.js','renderer.js'].map(file=>
  fs.readFileSync(path.join(__dirname,'../dist',file),'utf8')).join('\n');
vm.runInContext(source+`
  const start = performance.now();
  const t = new Terrain(DEFAULT_TERRAIN);
  const generation = performance.now()-start;
  assert.equal(t.heights.length,58081);
  assert.equal(t.triangles.length/3,115200);
  assert.equal(t.edges.length/2,173280);
  assert.equal(t.normalSegments().length/6,961);
  const {indices,chunks}=packTerrainChunks(t);
  assert.equal(chunks.length,64);
  const unorderedTriangles=buffer=>{
    const result=[];
    for(let i=0;i<buffer.length;i+=3) result.push(buffer.slice(i,i+3).join('/'));
    return result.sort();
  };
  assert.deepEqual(unorderedTriangles(indices),unorderedTriangles(t.triangles));
  const planes=frustumPlanes(camera([0,50,0],[0,50,-300],1,1.5).vp);
  const visible=chunks.filter(chunk=>boundsVisible(chunk,planes));
  assert.ok(visible.length>0 && visible.length<chunks.length);
  for(const chunk of chunks) {
    for(let i=chunk.first;i<chunk.first+chunk.count;i++) {
      const vertex=indices[i]*6;
      for(let axis=0;axis<3;axis++) {
        assert.ok(t.vertices[vertex+axis]>=chunk.min[axis] && t.vertices[vertex+axis]<=chunk.max[axis]);
      }
    }
  }
  const uniqueEdges=new Set();
  for(let i=0;i<t.edges.length;i+=2) {
    const a=t.edges[i],b=t.edges[i+1];
    assert.ok(a<t.heights.length && b<t.heights.length && a!==b);
    uniqueEdges.add(Math.min(a,b)*t.heights.length+Math.max(a,b));
  }
  assert.equal(uniqueEdges.size,173280);
  for(let i=0;i<t.vertices.length;i+=6) {
    const [x,y,z,nx,ny,nz]=t.vertices.subarray(i,i+6);
    assert.equal(t.at(x,z),y);
    assert.ok(Math.abs(Math.hypot(nx,ny,nz)-1)<1e-6);
    assert.ok(ny>0);
  }
  for(let i=0;i<t.triangles.length;i+=3) {
    let x=0,z=0,y=0;
    for(let j=0;j<3;j++) {
      const k=t.triangles[i+j]*6;
      x+=t.vertices[k]/3; y+=t.vertices[k+1]/3; z+=t.vertices[k+2]/3;
    }
    assert.ok(Math.abs(t.at(x,z)-y)<1e-8);
  }
  assert.ok(t.at(0,0)<WATER);
  assert.ok(t.at(112,284)>WATER);
  assert.ok(t.elevation(-175,-616)>215);
  const p = new Perlin(43127), q = new Perlin(43128);
  assert.equal(p.sample(-8,12),0);
  assert.ok(Math.abs(p.sample(-8-1e-5,12.37)-p.sample(-8+1e-5,12.37))<5e-5);
  assert.notEqual(p.sample(.45,.62),q.sample(.45,.62));
  const t2 = new Terrain(DEFAULT_TERRAIN,40);
  const t3 = new Terrain(DEFAULT_TERRAIN,40);
  assert.deepEqual(t2.heights,t3.heights);
  for(const relief of [.55,1.5]) for(const frequency of [.45,2.4]) for(const octaves of [1,7]) {
    const extreme=new Terrain({seed:4294967295,relief,frequency,octaves,persistence:.8},52);
    assert.ok(extreme.heights.every(Number.isFinite));
    assert.ok(extreme.at(0,0)<WATER);
  }
  const plants=populate(t);
  assert.deepEqual(plants,populate(t));
  console.log(JSON.stringify({vertices:t.heights.length,triangles:t.triangles.length/3,edges:uniqueEdges.size,
    displayedNormals:961,range:[t.min,t.max],generationMsVM:Math.round(generation),
    vegetation:Object.fromEntries(Object.entries(plants).map(([k,v])=>[k,v.length/8]))}));
`,context);
