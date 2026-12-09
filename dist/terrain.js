'use strict';

const WORLD = 900;
const WATER = 13;
const DEFAULT_TERRAIN = Object.freeze({seed: 43127, relief: 1, frequency: 1, octaves: 5, persistence: 0.5});
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, n) => {
  const t = clamp((n - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);

function randomStream(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

const GRADIENT_X = [1, -1, 0, 0, Math.SQRT1_2, -Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2];
const GRADIENT_Y = [0, 0, 1, -1, Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2, -Math.SQRT1_2];

class Perlin {
  constructor(seed) {
    const next = randomStream(seed);
    const base = Uint8Array.from({length: 256}, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [base[i], base[j]] = [base[j], base[i]];
    }
    this.perm = new Uint8Array(512);
    this.perm.set(base);
    this.perm.set(base, 256);
  }

  sample(x, y) {
    const gx = Math.floor(x);
    const gy = Math.floor(y);
    const ix = gx & 255;
    const iy = gy & 255;
    const u = x - gx;
    const v = y - gy;
    const sx = fade(u);
    const sy = fade(v);
    const p = this.perm;
    const a = p[ix] + iy;
    const b = p[ix + 1] + iy;
    return mix(
      mix(Perlin.dot(p[a], u, v), Perlin.dot(p[b], u - 1, v), sx),
      mix(Perlin.dot(p[a + 1], u, v - 1), Perlin.dot(p[b + 1], u - 1, v - 1), sx),
      sy
    );
  }

  static dot(hash, x, y) {
    const i = hash & 7;
    return GRADIENT_X[i] * x + GRADIENT_Y[i] * y;
  }
}

const SUMMITS = [
  [-520, -662, 300, 204, 195], [-335, -612, 236, 172, 185],
  [-181, -630, 339, 165, 173], [3, -550, 246, 126, 159],
  [144, -670, 365, 190, 212], [310, -557, 239, 137, 154],
  [487, -489, 299, 212, 174], [638, -272, 256, 187, 220],
  [-410, -247, 220, 155, 207], [-333, 68, 132, 120, 263],
  [320, 85, 143, 135, 212], [517, 283, 194, 169, 230],
  [-420, 500, 167, 210, 191], [62, 540, 107, 266, 142]
];

class Terrain {
  constructor(config, cells = 240) {
    this.config = {...config};
    this.noise = new Perlin(config.seed);
    this.cells = cells;
    this.side = cells + 1;
    this.step = WORLD * 2 / cells;
    this.heights = new Float32Array(this.side ** 2);
    this.vertices = new Float32Array(this.side ** 2 * 6);
    this.triangles = new Uint32Array(cells ** 2 * 6);
    this.edges = new Uint32Array((3 * cells ** 2 + 2 * cells) * 2);
    this.build();
  }

  octave(x, z, layer) {
    const f = this.config.frequency * 0.0064 * 2 ** layer;
    return this.noise.sample(x * f + 19.37, z * f - 6.81);
  }

  fbm(x, z) {
    let sum = 0;
    let weights = 0;
    let amplitude = 1;
    for (let i = 0; i < this.config.octaves; i++) {
      sum += amplitude * this.octave(x, z, i);
      weights += amplitude;
      amplitude *= this.config.persistence;
    }
    return sum / weights;
  }

  elevation(x, z) {
    const n = this.noise;
    const dx = 53 * n.sample(x * 0.004 + 12.7, z * 0.004 + 23.9);
    const dz = 48 * n.sample(x * 0.003 - 16.2, z * 0.003 + 7.1);
    const lakeX = x + dx + 30 - z * 0.20;
    const lakeZ = z + dz + 27;
    const basin = Math.hypot(lakeX / 155, lakeZ / 265);
    const octave = this.fbm(x, z);
    const ridgeSample = n.sample((x + dx * 1.3) * 0.012 + 5.7, (z + dz) * 0.010 + 8.4);
    const ridge = 1 - Math.abs(ridgeSample * 1.75);
    let mountains = 0;
    for (const [cx, cz, height, wx, wz] of SUMMITS) {
      const distance = Math.hypot((x + dx - cx) / wx, (z + dz - cz) / wz);
      const peak = height * Math.exp(-(distance ** 1.38));
      mountains = Math.max(mountains, peak);
    }
    const shore = smooth(0.68, 1.48, basin);
    const hills = mountains * (0.75 + 0.31 * ridge + octave * 0.70);
    const knolls = 20 + 38 * octave + 8 * ridge;
    const bottom = -23 + basin * 23 + 8 * octave;
    return mix(bottom, (hills + knolls) * this.config.relief, shore);
  }

  build() {
    const {cells, side, step, vertices, heights, triangles, edges} = this;
    let tri = 0;
    let edge = 0;
    this.min = Infinity;
    this.max = -Infinity;
    for (let row = 0; row <= cells; row++) {
      const z = row * step - WORLD;
      for (let col = 0; col <= cells; col++) {
        const x = col * step - WORLD;
        const i = row * side + col;
        const y = this.elevation(x, z);
        heights[i] = y;
        vertices[i * 6] = x;
        vertices[i * 6 + 1] = y;
        vertices[i * 6 + 2] = z;
        this.min = Math.min(this.min, y);
        this.max = Math.max(this.max, y);
        if (col < cells) { edges[edge++] = i; edges[edge++] = i + 1; }
        if (row < cells) { edges[edge++] = i; edges[edge++] = i + side; }
        if (row < cells && col < cells) {
          const a = i, b = i + 1, c = i + side, d = c + 1;
          triangles[tri++] = a; triangles[tri++] = c; triangles[tri++] = b;
          triangles[tri++] = b; triangles[tri++] = c; triangles[tri++] = d;
          edges[edge++] = b; edges[edge++] = c;
        }
      }
    }

    // Sum unnormalized face cross products, which weight faces by area.
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i] * 6, b = triangles[i + 1] * 6, c = triangles[i + 2] * 6;
      const ux = vertices[b] - vertices[a], uy = vertices[b + 1] - vertices[a + 1], uz = vertices[b + 2] - vertices[a + 2];
      const vx = vertices[c] - vertices[a], vy = vertices[c + 1] - vertices[a + 1], vz = vertices[c + 2] - vertices[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const j of [a, b, c]) {
        vertices[j + 3] += nx;
        vertices[j + 4] += ny;
        vertices[j + 5] += nz;
      }
    }
    for (let i = 0; i < vertices.length; i += 6) {
      const length = Math.hypot(vertices[i + 3], vertices[i + 4], vertices[i + 5]);
      vertices[i + 3] /= length;
      vertices[i + 4] /= length;
      vertices[i + 5] /= length;
    }
  }

  // Sample the same pair of triangles WebGL draws, including their diagonal.
  at(x, z) {
    const col = clamp((x + WORLD) / this.step, 0, this.cells);
    const row = clamp((z + WORLD) / this.step, 0, this.cells);
    const c = Math.min(this.cells - 1, Math.floor(col));
    const r = Math.min(this.cells - 1, Math.floor(row));
    const u = col - c, v = row - r;
    const i = r * this.side + c;
    const a = this.heights[i], b = this.heights[i + 1], d = this.heights[i + this.side];
    const e = this.heights[i + this.side + 1];
    return u + v <= 1 ? a + u * (b - a) + v * (d - a) : e + (1 - u) * (d - e) + (1 - v) * (b - e);
  }

  normalSegments(stride = 8) {
    const segments = [];
    for (let z = 0; z <= this.cells; z += stride) {
      for (let x = 0; x <= this.cells; x += stride) {
        const i = (z * this.side + x) * 6;
        const [px, py, pz, nx, ny, nz] = this.vertices.subarray(i, i + 6);
        segments.push(px + nx * 0.4, py + ny * 0.4, pz + nz * 0.4, px + nx * 12, py + ny * 12, pz + nz * 12);
      }
    }
    return new Float32Array(segments);
  }
}

function populate(terrain) {
  const next = randomStream(terrain.config.seed ^ 0x7fe591);
  const groups = {pine: [], birch: [], rock: [], grass: [], bloom: [], fir: []};
  function instance(group, x, y, z, scale, variant) {
    groups[group].push(x, y, z, scale, next() * Math.PI * 2, variant, next(), next());
  }
  for (let i = 0; i < 17400; i++) {
    const x = (next() - 0.5) * 1540;
    const z = (next() - 0.5) * 1470 - 40;
    const y = terrain.at(x, z);
    if (y < WATER + 3 || y > 205) continue;
    const steep = Math.hypot(terrain.at(x + 5, z) - y, terrain.at(x, z + 5) - y) / 5;
    const grove = terrain.noise.sample(x * 0.014 + 3.4, z * 0.014 + 9.1);
    const clearing = Math.hypot((x - 115) / 40, (z - 269) / 53);
    if (clearing < 0.85) continue;
    if (steep < 0.81 && next() < smooth(-0.31, 0.40, grove) * 0.85) {
      const crown = next() < 0.21 && y < 111 ? 'birch' : 'pine';
      const close = Math.hypot((x-118)*.87,z-290) < 126;
      const kind = crown==='pine' && close ? 'fir' : crown;
      instance(kind, x, y - 0.46, z, 0.57 + next() ** 1.3 * 1.40, next());
    } else if (next() < 0.078 && steep < 1.8) {
      instance('rock', x, y - 0.5, z, 0.35 + next() ** 2 * 3.0, next());
    }
  }
  for (let i = 0; i < 18000; i++) {
    const x = (next() - 0.5) * 710;
    const z = (next() - 0.5) * 810 + 90;
    const y = terrain.at(x, z);
    if (y < WATER + 0.5 || y > 103) continue;
    if (Math.abs(terrain.at(x + 3, z + 3) - y) > 2.3) continue;
    if (terrain.noise.sample(x * 0.058, z * 0.058) < -0.12) continue;
    instance('grass', x, y - 0.16, z, 0.39 + next() * 1.46, next());
  }
  // Small shoreline clusters and foreground scatter share the seeded stream.
  // Place them against the rendered mesh so the props stay seated after a rebuild.
  for (let i = 0; i < 6900; i++) {
    const x = (next() - 0.5) * 570;
    const z = (next() - 0.5) * 680 + 38;
    const y = terrain.at(x, z);
    if (y <= WATER + 0.17 || y > WATER + 10.5) continue;
    const bed = terrain.noise.sample(x * .081 - 5, z * .081 + 2);
    if (bed > -.11) {
      instance('grass', x, y - .12, z, .7 + next() * 1.37, next());
      if (next() > .79) instance('rock', x, y - .29, z, .25 + next() ** 1.6 * 1.85, next());
    }
  }

  const patches = [
    [112, 276, 37, 34], [148, 251, 26, 45], [50, 260, 42, 35],
    [173, 214, 33, 47], [181, 311, 39, 33], [69, 321, 23, 26]
  ];
  // Scatter from patches, then thin by slope and a finer noise field.
  for(const [cx, cz, rx, rz] of patches) {
    for(let i=0; i<625; i++) {
      const angle=next()*Math.PI*2, radius=Math.sqrt(next());
      const x=cx+Math.cos(angle)*rx*radius, z=cz+Math.sin(angle)*rz*radius;
      const y=terrain.at(x,z);
      if(y<WATER+.4 || y>162 || Math.abs(terrain.at(x+2,z-2)-y)>2.7) continue;
      const patch=terrain.noise.sample(x*.092,z*.092);
      if(patch<-.24) continue;
      if(next()<.33 && patch>-.09) instance('bloom',x,y-.11,z,.66+next()*1.45,next());
      else instance('grass',x,y-.11,z,.52+next()**1.2*1.78,next());
      if(next()<.025) instance('rock',x,y-.31,z,.27+next()**2*1.62,next());
    }
  }

  for(let i=0;i<340;i++) {
    const x=154+next()*94, z=191+next()*95;
    const y=terrain.at(x,z);
    const trail=Math.hypot((x-124)/16,(z-308)/31);
    if(y<WATER+8 || y>173 || trail<1 || Math.abs(terrain.at(x+4,z)-y)>2.5) continue;
    const grove=terrain.noise.sample(x*.030-6,z*.030+8);
    if(grove<.02 || next()>.35) continue;
    instance(next()<.19?'birch':'fir',x,y-.47,z,.57+next()**1.7*1.55,next());
  }
  return Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, new Float32Array(v)]));
}
