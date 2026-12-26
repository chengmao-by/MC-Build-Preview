/* 轻量 WebGL2 体素渲染器：支持原版/外置材质包图集、低开销光影（体素AO+缓存太阳阴影+冷暖天光）、虚影、按需重绘。 */
const Viewer = (() => {
  'use strict';

  const VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aUV;
layout(location=2) in vec4 aCol;
layout(location=3) in vec4 aNrm;
layout(location=4) in vec4 aTile;
layout(location=5) in vec2 aTexUV;
uniform mat4 uVP;
uniform mat4 uLightVP;
out vec3 vPos; out vec4 vUV; out vec4 vCol; flat out vec3 vN; out vec4 vTile; out vec2 vTexUV; out float vAO; out vec4 vLightPos;
void main(){
  vPos=aPos; vUV=aUV; vCol=aCol; vN=aNrm.xyz; vTile=aTile; vTexUV=aTexUV;
  vAO=clamp(aNrm.w, 0.0, 1.0);
  vLightPos=uLightVP * vec4(aPos + aNrm.xyz * 0.06, 1.0);
  gl_Position=uVP*vec4(aPos,1.0);
}`;

  const FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec4 vUV; in vec4 vCol; flat in vec3 vN; in vec4 vTile; in vec2 vTexUV; in float vAO; in vec4 vLightPos;
uniform int uMode; uniform vec4 uGhost; uniform sampler2D uAtlas; uniform int uHasAtlas; uniform int uCutout;
uniform int uShader; uniform sampler2D uShadow; uniform vec3 uSunDir;
out vec4 o;
float hash(vec3 p){ p=fract(p*vec3(0.1031,0.1030,0.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float sampleShadow(vec4 lp){
  vec3 p=lp.xyz/lp.w * 0.5 + 0.5;
  if(p.x<0.0||p.x>1.0||p.y<0.0||p.y>1.0||p.z>1.0) return 1.0;
  float texel=1.0/1024.0;
  float bias=0.0022;
  float s=0.0;
  s += (p.z - bias <= texture(uShadow, p.xy).r) ? 1.0 : 0.0;
  s += (p.z - bias <= texture(uShadow, p.xy + vec2( texel,  texel)).r) ? 1.0 : 0.0;
  s += (p.z - bias <= texture(uShadow, p.xy + vec2(-texel,  texel)).r) ? 1.0 : 0.0;
  s += (p.z - bias <= texture(uShadow, p.xy + vec2( texel, -texel)).r) ? 1.0 : 0.0;
  s += (p.z - bias <= texture(uShadow, p.xy + vec2(-texel, -texel)).r) ? 1.0 : 0.0;
  return s * 0.2;
}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
void main(){
  vec2 uv=vUV.xy, wh=vUV.zw;
  float d=min(min(uv.x,wh.x-uv.x),min(uv.y,wh.y-uv.y));
  float fw=max(fwidth(uv.x),fwidth(uv.y));
  float edge=(1.0-smoothstep(0.022,0.022+fw*1.3,d))*clamp(1.25-fw*7.0,0.0,1.0);
  if(uMode==1){ o=vec4(uGhost.rgb,uGhost.a*(0.6+edge*2.2)); return; }
  vec3 n=normalize(vN);
  vec3 base; float alpha;
  if(uHasAtlas==1 && vTile.z>0.0){
    vec4 tex=texture(uAtlas, vTile.xy + vTexUV * vTile.zw);
    if(uCutout==1 && tex.a<0.15) discard;
    if(uCutout==0 && tex.a<0.02) discard;
    base=tex.rgb * vCol.rgb;
    alpha=uCutout==1 ? 1.0 : tex.a * vCol.a;
  } else {
    float h=hash(floor(vPos*16.0-n*0.02));
    base=vCol.rgb*(0.9+0.16*h)*(1.0-0.33*edge);
    alpha=vCol.a;
  }
  if(uShader==1){
    float ndl=max(dot(n, uSunDir), 0.0);
    float sh=ndl>0.01 ? sampleShadow(vLightPos) : 0.0;
    float ao=mix(0.46, 1.0, vAO);
    vec3 sky=mix(vec3(0.32, 0.31, 0.36), vec3(0.47, 0.56, 0.69), n.y*0.5+0.5);
    vec3 sun=vec3(1.18, 1.06, 0.88) * ndl * (0.14 + 0.86 * sh);
    vec3 lit=base * (sky * ao * 0.86 + sun * mix(0.72, 1.0, vAO));
    lit=aces(lit * 1.12);
    o=vec4(lit, alpha);
  } else {
    float sh=n.y>0.5?1.0:(n.y<-0.5?0.55:(abs(n.x)>0.5?0.78:0.89));
    o=vec4(base*sh, alpha);
  }
}`;

  const SVS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=4) in vec4 aTile;
layout(location=5) in vec2 aTexUV;
uniform mat4 uLightVP;
out vec4 vTile; out vec2 vTexUV;
void main(){ vTile=aTile; vTexUV=aTexUV; gl_Position=uLightVP*vec4(aPos,1.0); }`;
  const SFS = `#version 300 es
precision mediump float;
in vec4 vTile; in vec2 vTexUV;
uniform sampler2D uAtlas; uniform int uHasAtlas;
void main(){
  if(uHasAtlas==1 && vTile.z>0.0){
    if(texture(uAtlas, vTile.xy + vTexUV * vTile.zw).a < 0.25) discard;
  }
}`;

  const LVS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aCol;
uniform mat4 uVP; out vec4 vCol;
void main(){ vCol=aCol; gl_Position=uVP*vec4(aPos,1.0); }`;
  const LFS = `#version 300 es
precision mediump float; in vec4 vCol; out vec4 o; void main(){ o=vCol; }`;

  // ---------- 矩阵（列主序） ----------
  function persp(f, a, n, fa) { const t = 1 / Math.tan(f / 2), nf = 1 / (n - fa); return new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) * nf, -1, 0, 0, 2 * fa * n * nf, 0]); }
  function ortho(l, r, b, t, n, f) { return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]); }
  function lookAt(e, c, u) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2], l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  }
  function mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
  function invert(a) {
    const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = a;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null; det = 1 / det;
    return [
      (a11 * b11 - a12 * b10 + a13 * b09) * det, (a02 * b10 - a01 * b11 - a03 * b09) * det, (a31 * b05 - a32 * b04 + a33 * b03) * det, (a22 * b04 - a21 * b05 - a23 * b03) * det,
      (a12 * b08 - a10 * b11 - a13 * b07) * det, (a00 * b11 - a02 * b08 + a03 * b07) * det, (a32 * b02 - a30 * b05 - a33 * b01) * det, (a20 * b05 - a22 * b02 + a23 * b01) * det,
      (a10 * b10 - a11 * b08 + a13 * b06) * det, (a01 * b08 - a00 * b10 - a03 * b06) * det, (a30 * b04 - a31 * b02 + a33 * b00) * det, (a21 * b02 - a20 * b04 - a23 * b00) * det,
      (a11 * b07 - a10 * b09 - a12 * b06) * det, (a00 * b09 - a01 * b07 + a02 * b06) * det, (a31 * b01 - a30 * b03 - a32 * b00) * det, (a20 * b03 - a21 * b01 + a22 * b00) * det];
  }
  function tx(m, x, y, z) { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w]; }

  function program(gl, vs, fs) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  // ---------- 网格构建 ----------
  const FACES = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
  const FULL = [[0, 0, 0, 1, 1, 1]];
  const NO_TILE = [0, 0, 0, 0];
  const FULL_AO = [127, 127, 127, 127];
  const AO_LUT = [28, 62, 96, 127];

  class Builder {
    constructor() {
      this.cap = 1 << 13; this.n = 0;
      this.pos = new Float32Array(this.cap * 3);
      this.uv = new Uint8Array(this.cap * 4);
      this.col = new Uint8Array(this.cap * 4);
      this.nrm = new Int8Array(this.cap * 4); // xyz=法线, w=AO(0..127)
      this.tile = new Float32Array(this.cap * 4);
      this.tuv = new Uint8Array(this.cap * 2);
    }
    reserve(k) {
      if (this.n + k <= this.cap) return;
      let c = this.cap; while (c < this.n + k) c *= 2;
      const g = (A, old, s) => { const a = new A(c * s); a.set(old); return a; };
      this.pos = g(Float32Array, this.pos, 3);
      this.uv = g(Uint8Array, this.uv, 4);
      this.col = g(Uint8Array, this.col, 4);
      this.nrm = g(Int8Array, this.nrm, 4);
      this.tile = g(Float32Array, this.tile, 4);
      this.tuv = g(Uint8Array, this.tuv, 2);
      this.cap = c;
    }
    vert(n, a, c, pn, pa, pc, u, v, w, h, r, g, b, al, s, tile, tu, tv, ao) {
      const i = this.n++, p = i * 3, q = i * 4, t2 = i * 2;
      this.pos[p + n] = pn; this.pos[p + a] = pa; this.pos[p + c] = pc;
      this.uv[q] = u * 255 + 0.5 | 0; this.uv[q + 1] = v * 255 + 0.5 | 0; this.uv[q + 2] = w * 255 + 0.5 | 0; this.uv[q + 3] = h * 255 + 0.5 | 0;
      this.col[q] = r; this.col[q + 1] = g; this.col[q + 2] = b; this.col[q + 3] = al;
      this.nrm[q] = 0; this.nrm[q + 1] = 0; this.nrm[q + 2] = 0; this.nrm[q + n] = s * 127; this.nrm[q + 3] = ao;
      this.tile[q] = tile[0]; this.tile[q + 1] = tile[1]; this.tile[q + 2] = tile[2]; this.tile[q + 3] = tile[3];
      this.tuv[t2] = Math.max(0, Math.min(255, tu * 255 + 0.5 | 0));
      this.tuv[t2 + 1] = Math.max(0, Math.min(255, tv * 255 + 0.5 | 0));
    }
    face(base, bx, n, s, r, g, b, al, tile, ao) {
      this.reserve(4);
      const a = (n + 1) % 3, c = (n + 2) % 3;
      const a0 = base[a] + bx[a], a1 = base[a] + bx[a + 3], c0 = base[c] + bx[c], c1 = base[c] + bx[c + 3];
      const pn = base[n] + (s > 0 ? bx[n + 3] : bx[n]);
      const w = bx[a + 3] - bx[a], h = bx[c + 3] - bx[c];
      const la0 = bx[a], la1 = bx[a + 3], lc0 = bx[c], lc1 = bx[c + 3];
      const mapUV = (la, lc) => {
        if (n === 0) return [s > 0 ? 1 - lc : lc, 1 - la];
        if (n === 1) return [lc, s > 0 ? la : 1 - la];
        return [s > 0 ? la : 1 - la, 1 - lc];
      };
      const uv0 = mapUV(la0, lc0), uv1 = mapUV(la1, lc0), uv2 = mapUV(la1, lc1), uv3 = mapUV(la0, lc1);
      ao = ao || FULL_AO;
      this.vert(n, a, c, pn, a0, c0, 0, 0, w, h, r, g, b, al, s, tile, uv0[0], uv0[1], ao[0]);
      this.vert(n, a, c, pn, a1, c0, w, 0, w, h, r, g, b, al, s, tile, uv1[0], uv1[1], ao[1]);
      this.vert(n, a, c, pn, a1, c1, w, h, w, h, r, g, b, al, s, tile, uv2[0], uv2[1], ao[2]);
      this.vert(n, a, c, pn, a0, c1, 0, h, w, h, r, g, b, al, s, tile, uv3[0], uv3[1], ao[3]);
    }
    /** 交叉十字面（草、花、作物、树苗、蘑菇、蜘蛛网等） */
    cross(base, r, g, b, al, tile) {
      this.reserve(8);
      const x0 = base[0] + 0.146, x1 = base[0] + 0.854;
      const y0 = base[1], y1 = base[1] + 1.0;
      const z0 = base[2] + 0.146, z1 = base[2] + 0.854;
      const pushV = (px, py, pz, tu, tv) => {
        const i = this.n++, p = i * 3, q = i * 4, t2 = i * 2;
        this.pos[p] = px; this.pos[p + 1] = py; this.pos[p + 2] = pz;
        this.uv[q] = tu * 255 | 0; this.uv[q + 1] = tv * 255 | 0; this.uv[q + 2] = 255; this.uv[q + 3] = 255;
        this.col[q] = r; this.col[q + 1] = g; this.col[q + 2] = b; this.col[q + 3] = al;
        this.nrm[q] = 0; this.nrm[q + 1] = 127; this.nrm[q + 2] = 0; this.nrm[q + 3] = 127;
        this.tile[q] = tile[0]; this.tile[q + 1] = tile[1]; this.tile[q + 2] = tile[2]; this.tile[q + 3] = tile[3];
        this.tuv[t2] = tu * 255 | 0; this.tuv[t2 + 1] = tv * 255 | 0;
      };
      // 对角面 1
      pushV(x0, y0, z0, 0, 1); pushV(x1, y0, z1, 1, 1); pushV(x1, y1, z1, 1, 0); pushV(x0, y1, z0, 0, 0);
      // 对角面 2
      pushV(x0, y0, z1, 0, 1); pushV(x1, y0, z0, 1, 1); pushV(x1, y1, z0, 1, 0); pushV(x0, y1, z1, 0, 0);
    }
    /** 渲染真实 Minecraft 模型元素的一个面（含精确子区域 UV、贴图旋转与任意轴元素旋转） */
    elemFace(base, f3, t3, fi, ef, rot) {
      this.reserve(4);
      const [x0, y0, z0] = f3, [x1, y1, z1] = t3;
      let pts;
      let nx = 0, ny = 0, nz = 0;
      switch (fi) {
        case 0: pts = [[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]]; nx = 1; break;  // +X east
        case 1: pts = [[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]]; nx = -1; break; // -X west
        case 2: pts = [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]; ny = 1; break;  // +Y up
        case 3: pts = [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]]; ny = -1; break; // -Y down
        case 4: pts = [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]]; nz = 1; break;  // +Z south
        default: pts = [[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]]; nz = -1; break; // -Z north
      }
      if (rot) {
        const [ox, oy, oz, ax, ang] = rot;
        const c = Math.cos(ang), sn = Math.sin(ang);
        const rotV = p => {
          let px = p[0] - ox, py = p[1] - oy, pz = p[2] - oz;
          if (ax === 0) { const y = py * c - pz * sn, z = py * sn + pz * c; py = y; pz = z; }
          else if (ax === 1) { const x = px * c + pz * sn, z = -px * sn + pz * c; px = x; pz = z; }
          else { const x = px * c - py * sn, y = px * sn + py * c; px = x; py = y; }
          return [px + ox, py + oy, pz + oz];
        };
        pts = pts.map(rotV);
        const rn = rotV([nx + ox, ny + oy, nz + oz]);
        nx = rn[0] - ox; ny = rn[1] - oy; nz = rn[2] - oz;
      }
      const u0 = ef[4], v0 = ef[5], u1 = ef[6], v1 = ef[7];
      const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      const shift = (((ef[12] || 0) / 90) | 0) & 3;
      const r = Math.round(ef[8] * 255), g = Math.round(ef[9] * 255), b = Math.round(ef[10] * 255);
      const al = ef[11] === 2 ? 190 : 255;
      const inx = Math.max(-127, Math.min(127, Math.round(nx * 127)));
      const iny = Math.max(-127, Math.min(127, Math.round(ny * 127)));
      const inz = Math.max(-127, Math.min(127, Math.round(nz * 127)));
      for (let k = 0; k < 4; k++) {
        const i = this.n++, p = i * 3, q = i * 4, t2 = i * 2;
        const pt = pts[k], uv = uvs[(k + shift) & 3];
        this.pos[p] = base[0] + pt[0]; this.pos[p + 1] = base[1] + pt[1]; this.pos[p + 2] = base[2] + pt[2];
        this.uv[q] = 128; this.uv[q + 1] = 128; this.uv[q + 2] = 255; this.uv[q + 3] = 255;
        this.col[q] = r; this.col[q + 1] = g; this.col[q + 2] = b; this.col[q + 3] = al;
        this.nrm[q] = inx; this.nrm[q + 1] = iny; this.nrm[q + 2] = inz; this.nrm[q + 3] = 127;
        this.tile[q] = ef[0]; this.tile[q + 1] = ef[1]; this.tile[q + 2] = ef[2]; this.tile[q + 3] = ef[3];
        this.tuv[t2] = Math.max(0, Math.min(255, Math.round(uv[0] * 255)));
        this.tuv[t2 + 1] = Math.max(0, Math.min(255, Math.round(uv[1] * 255)));
      }
    }
  }

  class Mesh {
    constructor(gl) {
      this.gl = gl; this.count = 0;
      this.vao = gl.createVertexArray(); this.bufs = [0, 1, 2, 3, 4, 5].map(() => gl.createBuffer()); this.ibo = gl.createBuffer();
      gl.bindVertexArray(this.vao);
      const set = (i, size, type, norm) => { gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[i]); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, type, norm, 0, 0); };
      set(0, 3, gl.FLOAT, false);
      set(1, 4, gl.UNSIGNED_BYTE, true);
      set(2, 4, gl.UNSIGNED_BYTE, true);
      set(3, 4, gl.BYTE, true);
      set(4, 4, gl.FLOAT, false);
      set(5, 2, gl.UNSIGNED_BYTE, true);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.bindVertexArray(null);
    }
    upload(b) {
      const gl = this.gl, n = b.n;
      const data = [
        b.pos.subarray(0, n * 3),
        b.uv.subarray(0, n * 4),
        b.col.subarray(0, n * 4),
        b.nrm.subarray(0, n * 4),
        b.tile.subarray(0, n * 4),
        b.tuv.subarray(0, n * 2),
      ];
      data.forEach((d, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[i]); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); });
      const quads = n / 4, idx = new Uint32Array(quads * 6);
      for (let k = 0, v = 0, o = 0; k < quads; k++, v += 4, o += 6) { idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2; idx[o + 3] = v; idx[o + 4] = v + 2; idx[o + 5] = v + 3; }
      gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindVertexArray(null);
      this.count = quads * 6;
    }
    draw() { if (!this.count) return; const gl = this.gl; gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0); }
  }

  class Lines {
    constructor(gl) {
      this.gl = gl; this.n = 0; this.vao = gl.createVertexArray(); this.pb = gl.createBuffer(); this.cb = gl.createBuffer();
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cb); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
      gl.bindVertexArray(null);
    }
    set(L) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(L.p), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cb); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(L.c), gl.DYNAMIC_DRAW);
      this.n = L.p.length / 3;
    }
    draw() { if (!this.n) return; this.gl.bindVertexArray(this.vao); this.gl.drawArrays(this.gl.LINES, 0, this.n); }
  }
  class LineList {
    constructor() { this.p = []; this.c = []; }
    seg(a, b, col) { this.p.push(a[0], a[1], a[2], b[0], b[1], b[2]); this.c.push(...col, ...col); }
    box(b, col) {
      const [x0, y0, z0, x1, y1, z1] = b;
      const P = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
      for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) this.seg(P[i], P[j], col);
    }
  }

  // ---------- 视图 ----------
  const VIEWS = { iso: [Math.PI / 4, 0.6155], top: [0, 1.5697], front: [0, 0.12], side: [Math.PI / 2, 0.12] };
  const SUN_RAW = [0.56, 0.80, 0.36];
  const SUN_LEN = Math.hypot(...SUN_RAW);
  const SUN_DIR = SUN_RAW.map(v => v / SUN_LEN);

  class V {
    constructor(canvas) {
      const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false });
      if (!gl) throw new Error('当前环境不支持 WebGL2');
      this.canvas = canvas; this.gl = gl;
      this.prog = program(gl, VS, FS);
      this.sprog = program(gl, SVS, SFS);
      this.lprog = program(gl, LVS, LFS);
      this.u = {
        vp: gl.getUniformLocation(this.prog, 'uVP'),
        lightVP: gl.getUniformLocation(this.prog, 'uLightVP'),
        mode: gl.getUniformLocation(this.prog, 'uMode'),
        ghost: gl.getUniformLocation(this.prog, 'uGhost'),
        atlas: gl.getUniformLocation(this.prog, 'uAtlas'),
        hasAtlas: gl.getUniformLocation(this.prog, 'uHasAtlas'),
        cutout: gl.getUniformLocation(this.prog, 'uCutout'),
        shader: gl.getUniformLocation(this.prog, 'uShader'),
        shadow: gl.getUniformLocation(this.prog, 'uShadow'),
        sunDir: gl.getUniformLocation(this.prog, 'uSunDir'),
        sLightVP: gl.getUniformLocation(this.sprog, 'uLightVP'),
        sAtlas: gl.getUniformLocation(this.sprog, 'uAtlas'),
        sHasAtlas: gl.getUniformLocation(this.sprog, 'uHasAtlas'),
        lvp: gl.getUniformLocation(this.lprog, 'uVP'),
      };
      this.solid = new Mesh(gl); this.trans = new Mesh(gl); this.ghost = new Mesh(gl);
      this.gridLines = new Lines(gl); this.overlay = new Lines(gl); this.hoverLines = new Lines(gl); this.measureLines = new Lines(gl);

      // 纹理图集
      this.atlasTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.hasAtlas = false; this.atlasFaces = null; this.atlasElems = null;

      // 轻量级缓存太阳阴影贴图（仅在模型/切层变化时渲染一次，旋转视角零开销）
      this.shadowSize = 1024;
      this.shadowTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.shadowFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
      gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.lightVP = new Float32Array(16);
      this.shaderOn = false;
      this.shadowDirty = true;

      this.fov = 40 * Math.PI / 180; this.yaw = VIEWS.iso[0]; this.pitch = VIEWS.iso[1]; this.dist = 30; this.target = [0, 0, 0]; this.radius = 10;
      this.flyFov = 75 * Math.PI / 180;
      this.fly = false; this.eye = [0, 10, 30]; this.flyYaw = 0; this.flyPitch = -0.3; this.flySpeed = 12;
      this.ortho = false; this.showGrid = true; this.explode = 0; this.measureMode = false; this.measurePts = [];
      this.model = null; this.vis = null; this.region = null; this.hover = null; this.onHover = null; this.onMeasure = null;
      this._raf = 0; this._keys = new Set(); this._lastT = 0;
      this._input();
      new ResizeObserver(() => this.request()).observe(canvas);
    }

    request() { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this._render(); }); }

    setAtlas(img, faces, elements) {
      const gl = this.gl;
      if (!img || (!faces && !elements)) {
        this.hasAtlas = false; this.atlasFaces = null; this.atlasElems = null;
      } else {
        gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        this.hasAtlas = true; this.atlasFaces = faces || null; this.atlasElems = elements || null;
      }
      this.shadowDirty = true;
      if (this.model && this.vis) this._rebuild();
      this.request();
    }

    setShader(on) {
      this.shaderOn = !!on;
      if (this.shaderOn) this.shadowDirty = true;
      this.request();
    }

    setFly(on) {
      on = !!on;
      this.walker = null;
      this._keys.clear(); this._lastT = 0;
      this.request();
      if (this.fly === on) return;
      if (on) {
        const cp = Math.cos(this.pitch);
        this.eye = [
          this.target[0] + this.dist * cp * Math.sin(this.yaw),
          this.target[1] + this.dist * Math.sin(this.pitch),
          this.target[2] + this.dist * cp * Math.cos(this.yaw),
        ];
        // 从 eye 看向 target 的方向角
        const dx = this.target[0] - this.eye[0], dy = this.target[1] - this.eye[1], dz = this.target[2] - this.eye[2];
        const l = Math.max(1e-5, Math.hypot(dx, dy, dz));
        this.flyYaw = Math.atan2(dx, dz);
        this.flyPitch = Math.max(-1.55, Math.min(1.55, Math.asin(dy / l)));
        this.flySpeed = Math.max(6, Math.min(40, this.radius * 0.6));
      } else {
        // 切回轨道模式：保持当前观察方向，将目标点放在视线前方
        const d = Math.max(4, Math.min(this.dist, this.radius * 2.5));
        const cp = Math.cos(this.flyPitch);
        const fx = cp * Math.sin(this.flyYaw), fy = Math.sin(this.flyPitch), fz = cp * Math.cos(this.flyYaw);
        this.target = [this.eye[0] + fx * d, this.eye[1] + fy * d, this.eye[2] + fz * d];
        this.dist = d;
        this.yaw = Math.atan2(-fx, -fz);
        this.pitch = Math.max(-1.5697, Math.min(1.5697, Math.asin(-fy)));
      }
      this.fly = on;
    }

    setModel(m, reframe) {
      this.doors = new Map();
      this.model = m; this.hover = null;
      this.radius = 0.5 * Math.hypot(m.W, m.H, m.D);
      this.shadowDirty = true;
      const L = new LineList(), pad = 3, y = -0.002;
      for (let x = -pad; x <= m.W + pad; x++) L.seg([x, y, -pad], [x, y, m.D + pad], (x === 0 || x === m.W) ? [255, 255, 255, 46] : [255, 255, 255, 16]);
      for (let z = -pad; z <= m.D + pad; z++) L.seg([-pad, y, z], [m.W + pad, y, z], (z === 0 || z === m.D) ? [255, 255, 255, 46] : [255, 255, 255, 16]);
      this.gridLines.set(L);
      this._overlay(); this.hoverLines.set(new LineList());
      if (reframe) { this.yaw = VIEWS.iso[0]; this.pitch = VIEWS.iso[1]; this.frame(); }
      this.request();
    }
    setVisibility(vis) { this.vis = vis; this._rebuild(); this.request(); }
    setRegion(box) { this.region = box; this._overlay(); this.request(); }
    setGrid(on) { this.showGrid = on; this.request(); }
    setOrtho(on) { this.ortho = on; this.request(); }
    setExplode(gap) {
      this.explode = Math.max(0, Math.min(2, +gap || 0));
      if (this.model && this.vis) this._rebuild();
      this._updateMeasureLines();
      this.request();
    }
    setMeasureMode(on) {
      this.measureMode = !!on;
      if (!on) { this.measurePts = []; this._updateMeasureLines(); if (this.onMeasure) this.onMeasure(null, null); }
      this.request();
    }
    _updateMeasureLines() {
      const L = new LineList(), pts = this.measurePts, ex = this.explode;
      const boxAt = (p, col) => { const y = p.y * (1 + ex), e = 0.015; L.box([p.x - e, y - e, p.z - e, p.x + 1 + e, y + 1 + e, p.z + 1 + e], col); };
      if (pts[0]) boxAt(pts[0], [90, 210, 255, 240]);
      if (pts[1]) {
        boxAt(pts[1], [124, 235, 120, 240]);
        L.seg([pts[0].x + 0.5, pts[0].y * (1 + ex) + 0.5, pts[0].z + 0.5], [pts[1].x + 0.5, pts[1].y * (1 + ex) + 0.5, pts[1].z + 0.5], [255, 225, 95, 245]);
      }
      this.measureLines.set(L);
    }
    setView(name) {
      const v = VIEWS[name];
      if (!v) return;
      if (this.fly) this.setFly(false);
      this.yaw = v[0]; this.pitch = v[1];
      this.request();
    }
    frame(b) {
      const m = this.model; if (!m) return;
      b = b || [0, 0, 0, m.W, m.H, m.D];
      this.target = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
      const r = Math.max(1, 0.5 * Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]));
      const asp = Math.max(1, this.canvas.clientWidth) / Math.max(1, this.canvas.clientHeight);
      this.dist = r / Math.sin(this.fov / 2) * (asp < 1 ? 1 / asp : 1) * 1.08;
      if (this.fly) {
        const cp = Math.cos(this.pitch);
        this.eye = [this.target[0] + this.dist * cp * Math.sin(this.yaw), this.target[1] + this.dist * Math.sin(this.pitch), this.target[2] + this.dist * cp * Math.cos(this.yaw)];
        const dx = this.target[0] - this.eye[0], dy = this.target[1] - this.eye[1], dz = this.target[2] - this.eye[2];
        const l = Math.max(1e-5, Math.hypot(dx, dy, dz));
        this.flyYaw = Math.atan2(dx, dz); this.flyPitch = Math.max(-1.55, Math.min(1.55, Math.asin(dy / l)));
      }
      this.request();
    }

    _overlay() {
      const m = this.model; if (!m) return;
      const L = new LineList(), y = 0.001;
      L.seg([0, y, 0], [m.W + 1.5, y, 0], [235, 90, 90, 220]);
      L.seg([0, y, 0], [0, m.H + 1.5, 0], [100, 205, 110, 220]);
      L.seg([0, y, 0], [0, y, m.D + 1.5], [90, 150, 245, 220]);
      if (this.region) { const r = this.region, e = 0.01; L.box([r[0] - e, r[1] - e, r[2] - e, r[3] + e, r[4] + e, r[5] + e], [124, 196, 107, 210]); }
      this.overlay.set(L);
    }

    _faceInfo(t, fi) {
      if (!this.hasAtlas || !this.atlasFaces) return null;
      const arr = this.atlasFaces[t.display];
      if (!arr) return null;
      const f = arr[fi];
      return (f && f.length >= 8) ? f : null;
    }

    _isOpaqueFull(t) {
      if (this.hasAtlas && this.atlasElems && this.atlasElems[t.display]) return false;
      if (!t.full) return false;
      if (this.hasAtlas && this.atlasFaces && this.atlasFaces[t.display]) {
        const f0 = this.atlasFaces[t.display][0];
        if (f0 && f0.length >= 8 && f0[7] !== 0) return false;
      }
      return t.alpha >= 1;
    }

    _occludes(x, y, z) {
      const m = this.model;
      if (x < 0 || y < 0 || z < 0 || x >= m.W || y >= m.H || z >= m.D) return 0;
      const i = x + m.W * (z + m.D * y);
      if (this.vis[i] !== 1) return 0;
      return this._isOpaqueFull(m.types[m.grid[i] - 1]) ? 1 : 0;
    }

    _calcAO(x, y, z, n, s) {
      const a = (n + 1) % 3, c = (n + 2) % 3;
      const p = [x, y, z]; p[n] += s;
      const q = (da, dc) => { const t = [p[0], p[1], p[2]]; t[a] += da; t[c] += dc; return this._occludes(t[0], t[1], t[2]); };
      const corner = (da, dc) => {
        const s1 = q(da, 0), s2 = q(0, dc);
        return AO_LUT[(s1 && s2) ? 0 : 3 - (s1 + s2 + q(da, dc))];
      };
      return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    }

    _rebuild() {
      const m = this.model, vis = this.vis; if (!m || !vis) return;
      const { W, H, D, grid, types, filled } = m, WD = W * D, ex = this.explode;
      const S = new Builder(), T = new Builder(), G = new Builder();
      const base = [0, 0, 0];
      for (let k = 0; k < filled.length; k++) {
        const i = filled[k], v = vis[i];
        if (!v) continue;
        const x = i % W, z = ((i / W) | 0) % D, y = (i / WD) | 0;
        base[0] = x; base[1] = y * (1 + ex); base[2] = z;
        if (v === 2) {
          for (let fi = 0; fi < 6; fi++) {
            const [n, s] = FACES[fi];
            if (!(ex > 0 && n === 1)) {
              const nx = x + (n === 0 ? s : 0), ny = y + (n === 1 ? s : 0), nz = z + (n === 2 ? s : 0);
              if (nx >= 0 && ny >= 0 && nz >= 0 && nx < W && ny < H && nz < D && vis[nx + W * (nz + D * ny)]) continue;
            }
            G.face(base, FULL[0], n, s, 0, 0, 0, 255, NO_TILE, FULL_AO);
          }
          continue;
        }
        const t = this.doors.get(i) || types[grid[i] - 1];
        const elems = this.hasAtlas && this.atlasElems ? this.atlasElems[t.display] : null;
        if (elems && elems.length) {
          for (const el of elems) {
            for (let fi = 0; fi < 6; fi++) {
              const ef = el.Faces ? el.Faces[fi] : el.faces[fi];
              if (!ef || ef.length < 13) continue;
              const out = ef[11] === 2 ? T : S;
              out.elemFace(base, el.From || el.from, el.To || el.to, fi, ef, el.Rot || el.rot);
            }
          }
          continue;
        }
        if (t.cross) {
          const tf = this._faceInfo(t, 0);
          if (tf) S.cross(base, Math.round(tf[4] * 255), Math.round(tf[5] * 255), Math.round(tf[6] * 255), 255, tf);
          else S.cross(base, t.rgb[0], t.rgb[1], t.rgb[2], 255, NO_TILE);
          continue;
        }
        const boxes = t.full ? FULL : t.boxes || this._connect(t, x, y, z);
        for (const bx of boxes) for (let fi = 0; fi < 6; fi++) {
          const [n, s] = FACES[fi];
          if (!(ex > 0 && n === 1) && (s > 0 ? bx[n + 3] === 1 : bx[n] === 0)) {
            const nx = x + (n === 0 ? s : 0), ny = y + (n === 1 ? s : 0), nz = z + (n === 2 ? s : 0);
            if (nx >= 0 && ny >= 0 && nz >= 0 && nx < W && ny < H && nz < D) {
              const ni = nx + W * (nz + D * ny);
              if (vis[ni] === 1) {
                const nt = types[grid[ni] - 1];
                if (this._isOpaqueFull(nt) || (nt.full && nt.id === t.id)) continue;
              }
            }
          }
          const ao = t.full ? this._calcAO(x, y, z, n, s) : FULL_AO;
          const tf = this._faceInfo(t, fi);
          if (tf) {
            const am = tf[7];
            const out = am === 2 ? T : S;
            const r = Math.round(tf[4] * 255), g = Math.round(tf[5] * 255), b = Math.round(tf[6] * 255);
            const al = am === 2 ? Math.round(t.alpha * 255) : 255;
            out.face(base, bx, n, s, r, g, b, al, tf, ao);
          } else {
            const out = t.alpha < 1 ? T : S;
            out.face(base, bx, n, s, t.rgb[0], t.rgb[1], t.rgb[2], Math.round(t.alpha * 255), NO_TILE, ao);
          }
        }
      }
      this.solid.upload(S); this.trans.upload(T); this.ghost.upload(G);
      this.shadowDirty = true;
    }

    _renderShadow() {
      const m = this.model, gl = this.gl;
      if (!m || !this.shadowDirty) return;
      const cx = m.W * 0.5, cy = m.H * 0.5, cz = m.D * 0.5;
      const r = Math.max(2, this.radius * 1.15);
      const eye = [cx + SUN_DIR[0] * r * 2, cy + SUN_DIR[1] * r * 2, cz + SUN_DIR[2] * r * 2];
      const lv = lookAt(eye, [cx, cy, cz], [0, 1, 0]);
      const lp = ortho(-r, r, -r, r, 0.1, r * 4.5);
      this.lightVP = mul(lp, lv);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);

      gl.useProgram(this.sprog);
      gl.uniformMatrix4fv(this.u.sLightVP, false, this.lightVP);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.uniform1i(this.u.sAtlas, 0);
      gl.uniform1i(this.u.sHasAtlas, this.hasAtlas ? 1 : 0);
      this.solid.draw();

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.shadowDirty = false;
    }

    _connect(t, x, y, z) {
      const m = this.model, c = t.connect, p = t.props || {};
      const at = (nx, nz) => {
        if (nx < 0 || nz < 0 || nx >= m.W || nz >= m.D) return null;
        const idx = nx + m.W * (nz + m.D * y);
        return m.grid[idx] ? m.types[m.grid[idx] - 1] : null;
      };
      const ok = nt => {
        if (!nt) return false;
        if (nt.full) return true;
        if (nt.connect && nt.connect.connect === c.connect) return true;
        if (c.connect === 'fence' && nt.name.endsWith('_fence_gate')) return true;
        if (c.connect === 'wall' && (nt.name.endsWith('_fence_gate') || nt.name.endsWith('_stairs') || nt.name.endsWith('_slab'))) return true;
        if (c.connect === 'pane' && (nt.name.endsWith('_stairs') || nt.name.endsWith('_slab') || nt.name === 'glass' || nt.name.endsWith('_stained_glass'))) return true;
        return false;
      };
      const hasExplicit = p.north !== undefined || p.south !== undefined || p.east !== undefined || p.west !== undefined;
      const dirVal = (dir, nx, nz) => {
        if (hasExplicit) {
          const v = p[dir];
          if (!v || v === 'false' || v === 'none') return 0;
          return v === 'tall' ? 2 : 1;
        }
        return ok(at(nx, nz)) ? 1 : 0;
      };
      const cn = dirVal('north', x, z - 1), cs = dirVal('south', x, z + 1);
      const cw = dirVal('west', x - 1, z), ce = dirVal('east', x + 1, z);
      const out = [];
      // 墙体在 up=false 且呈直线连接时不显示高柱，避免穿帮
      const needPost = c.connect !== 'wall' || p.up !== 'false' || (!cn && !cs && !cw && !ce);
      if (needPost) out.push(c.post);
      const armList = v => (v === 2 && c.tallArms) ? c.tallArms : c.arms;
      const addArm = (v, fn) => { if (!v) return; for (const a of armList(v)) out.push(fn(a)); };
      const p0 = needPost ? c.pmin : 0.5, p1 = needPost ? c.pmax : 0.5;
      addArm(cn, ([a0, a1, y0, y1]) => [a0, y0, 0, a1, y1, p0]);
      addArm(cs, ([a0, a1, y0, y1]) => [a0, y0, p1, a1, y1, 1]);
      addArm(cw, ([a0, a1, y0, y1]) => [0, y0, a0, p0, y1, a1]);
      addArm(ce, ([a0, a1, y0, y1]) => [p1, y0, a0, 1, y1, a1]);
      return out;
    }

    _matrices() {
      const c = this.canvas, asp = Math.max(1, c.width) / Math.max(1, c.height);
      if (this.fly) {
        const cp = Math.cos(this.flyPitch);
        const ctr = [this.eye[0] + cp * Math.sin(this.flyYaw), this.eye[1] + Math.sin(this.flyPitch), this.eye[2] + cp * Math.cos(this.flyYaw)];
        this.view = lookAt(this.eye, ctr, [0, 1, 0]);
        const far = this.radius * 6 + 300;
        const proj = persp(this.flyFov, asp, 0.08, far);
        this.vp = mul(proj, this.view);
        return this.vp;
      }
      const cp = Math.cos(this.pitch);
      const eye = [this.target[0] + this.dist * cp * Math.sin(this.yaw), this.target[1] + this.dist * Math.sin(this.pitch), this.target[2] + this.dist * cp * Math.cos(this.yaw)];
      this.view = lookAt(eye, this.target, [0, 1, 0]);
      const far = this.dist + this.radius * 4 + 100;
      let proj;
      if (this.ortho) { const h = this.dist * Math.tan(this.fov / 2); proj = ortho(-h * asp, h * asp, -h, h, -far, far); }
      else proj = persp(this.fov, asp, Math.max(0.05, this.dist * 0.01), far);
      this.vp = mul(proj, this.view);
      return this.vp;
    }

    _stepMove(now) {
      if (!this.model || !this.fly || (!this.walker && !this._keys.size)) { this._lastT = 0; return false; }
      const dt = this._lastT ? Math.min(0.05, (now - this._lastT) / 1000) : 0.016;
      this._lastT = now;
      const k = this._keys;
      const fwd = (k.has('w') ? 1 : 0) - (k.has('s') ? 1 : 0);
      const str = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0);
      const up = (k.has(' ') ? 1 : 0) - (k.has('shift') ? 1 : 0);
      if (this.walker) {
        const moving = this.walker.advance(dt, fwd, str, k.has(' '), k.has('shift'));
        if (!moving) this._lastT = 0;
        return moving;
      }
      if (!fwd && !str && !up) return false;
      const spd = this.flySpeed * dt;
      // Minecraft 创造模式任意飞行：WASD 沿水平朝向，空格升高，Shift 降低
      const fx = Math.sin(this.flyYaw), fz = Math.cos(this.flyYaw);
      const rx = -Math.cos(this.flyYaw), rz = Math.sin(this.flyYaw);
      this.eye[0] += (fx * fwd + rx * str) * spd;
      this.eye[1] += up * spd;
      this.eye[2] += (fz * fwd + rz * str) * spd;
      return true;
    }

    _render() {
      const moving = this._stepMove(performance.now());
      const gl = this.gl, c = this.canvas, dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      if (this.model && this.shaderOn && this.shadowDirty) this._renderShadow();

      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!this.model) return;
      const vp = this._matrices();
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);

      gl.useProgram(this.prog);
      gl.uniformMatrix4fv(this.u.vp, false, vp);
      gl.uniformMatrix4fv(this.u.lightVP, false, this.lightVP);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.uniform1i(this.u.atlas, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.uniform1i(this.u.shadow, 1);
      gl.uniform1i(this.u.hasAtlas, this.hasAtlas ? 1 : 0);
      gl.uniform1i(this.u.shader, this.shaderOn ? 1 : 0);
      gl.uniform3fv(this.u.sunDir, SUN_DIR);

      gl.disable(gl.BLEND); gl.depthMask(true);
      gl.uniform1i(this.u.mode, 0); gl.uniform1i(this.u.cutout, 1);
      this.solid.draw();

      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(this.lprog); gl.uniformMatrix4fv(this.u.lvp, false, vp);
      if (this.showGrid) this.gridLines.draw();
      this.overlay.draw();

      gl.useProgram(this.prog);
      gl.uniform1i(this.u.mode, 0); gl.uniform1i(this.u.cutout, 0);
      this.trans.draw();
      gl.uniform1i(this.u.mode, 1); gl.uniform4f(this.u.ghost, 0.82, 0.88, 1.0, 0.05);
      this.ghost.draw();

      gl.useProgram(this.lprog);
      this.hoverLines.draw();
      this.measureLines.draw();
      gl.depthMask(true);
      if (moving) this.request();
    }

    toggleDoor(hit) {
      if (!hit || !this.fly || this.explode) return;
      const { x, y, z } = hit;
      const { W, D, grid, types } = this.model;
      const idx = x + W * (z + D * y);
      const original = i => types[grid[i] - 1];
      const at = i => this.doors.get(i) || original(i);
      const t = at(idx);
      if (!Blocks.canToggle(t)) return;
      if (Math.hypot(x+.5-this.eye[0], y+.5-this.eye[1], z+.5-this.eye[2]) > 5) {
        this.onNotice?.('请靠近门再操作');
        return;
      }
      const indices = [idx];
      if (t.name.endsWith('_door')) {
        const other = idx + (t.props.half === 'upper' ? -1 : 1) * W * D;
        const mate = at(other);
        if (mate?.name === t.name && mate.props.half !== t.props.half) indices.push(other);
      }
      const before = new Map(this.doors);
      const opening = t.props.open !== 'true';
      for (const i of indices) {
        if ((original(i).props.open === 'true') === opening) this.doors.delete(i);
        else this.doors.set(i, Blocks.toggle(original(i)));
      }
      if (this.walker?.blocked(this.walker.pos)) {
        this.doors = before;
        this.onNotice?.('门被身体挡住了，请退后一步');
        return;
      }
      this._rebuild();
      this.onHover?.(hit);
      this.request();
    }

    _pick(cx, cy) {
      const m = this.model, vis = this.vis; if (!m || !vis || !this.vp) return null;
      const rect = this.canvas.getBoundingClientRect();
      const nx = (cx - rect.left) / rect.width * 2 - 1, ny = 1 - (cy - rect.top) / rect.height * 2;
      const inv = invert(this.vp); if (!inv) return null;
      const o = tx(inv, nx, ny, -1), p1 = tx(inv, nx, ny, 1);
      let d = [p1[0] - o[0], p1[1] - o[1], p1[2] - o[2]]; const l = Math.hypot(...d); d = d.map(v => v / l);
      const hi = [m.W, m.H, m.D];
      let t0 = 0, t1 = 1e9;
      for (let a = 0; a < 3; a++) {
        if (Math.abs(d[a]) < 1e-12) { if (o[a] < 0 || o[a] > hi[a]) return null; continue; }
        let ta = -o[a] / d[a], tb = (hi[a] - o[a]) / d[a]; if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      }
      if (t0 > t1) return null;
      const t = t0 + 1e-5, p = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
      const cell = [0, 1, 2].map(a => Math.min(hi[a] - 1, Math.max(0, Math.floor(p[a]))));
      const step = d.map(v => v > 0 ? 1 : -1), tMax = [], tD = [];
      for (let a = 0; a < 3; a++) {
        if (d[a] === 0) { tMax[a] = Infinity; tD[a] = Infinity; continue; }
        tMax[a] = t + (cell[a] + (step[a] > 0 ? 1 : 0) - p[a]) / d[a]; tD[a] = Math.abs(1 / d[a]);
      }
      for (let n = 0, lim = m.W + m.H + m.D + 3; n < lim; n++) {
        if (vis[cell[0] + m.W * (cell[2] + m.D * cell[1])] === 1) return { x: cell[0], y: cell[1], z: cell[2] };
        const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2);
        cell[a] += step[a]; if (cell[a] < 0 || cell[a] >= hi[a]) return null; tMax[a] += tD[a];
      }
      return null;
    }

    _setHover(h) {
      const same = (a, b) => a === b || (a && b && a.x === b.x && a.y === b.y && a.z === b.z);
      if (same(h, this.hover)) return;
      this.hover = h;
      const L = new LineList();
      if (h) { const e = 0.006; L.box([h.x - e, h.y - e, h.z - e, h.x + 1 + e, h.y + 1 + e, h.z + 1 + e], [255, 255, 255, 235]); }
      this.hoverLines.set(L);
      this.request();
      if (this.onHover) this.onHover(h);
    }

    _input() {
      const c = this.canvas;
      let drag = null;
      c.addEventListener('contextmenu', e => e.preventDefault());
      c.addEventListener('pointerdown', e => {
        c.setPointerCapture(e.pointerId);
        drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan: e.button === 1 || e.button === 2 || e.shiftKey, btn: e.button };
        c.classList.add('dragging');
      });
      c.addEventListener('pointermove', e => {
        if (!drag) { this._setHover(this._pick(e.clientX, e.clientY)); return; }
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
        if (this.fly) {
          this.flyYaw -= dx * 0.0055;
          this.flyPitch = Math.max(-1.55, Math.min(1.55, this.flyPitch - dy * 0.0055));
        } else if (drag.pan) {
          const v = this.view; if (!v) return;
          const wpp = 2 * this.dist * Math.tan(this.fov / 2) / Math.max(1, c.clientHeight);
          for (let a = 0; a < 3; a++) this.target[a] += (-dx * v[a * 4] + dy * v[a * 4 + 1]) * wpp;
        } else {
          this.yaw -= dx * 0.008;
          this.pitch = Math.max(-1.5697, Math.min(1.5697, this.pitch + dy * 0.008));
        }
        this.request();
      });
      const end = e => {
        const click = e.type === 'pointerup' && drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5;
        const wasClick = click && drag.btn === 0;
        if (click && drag.btn === 2 && this.fly) this.toggleDoor(this._pick(e.clientX, e.clientY));
        drag = null; c.classList.remove('dragging');
        try { c.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        if (wasClick && this.measureMode) {
          const hit = this._pick(e.clientX, e.clientY);
          if (hit) {
            if (this.measurePts.length >= 2) this.measurePts = [hit];
            else this.measurePts.push(hit);
            this._updateMeasureLines();
            this.request();
            if (this.onMeasure) this.onMeasure(this.measurePts[0] || null, this.measurePts[1] || null);
          }
        }
      };
      c.addEventListener('pointerup', end);
      c.addEventListener('pointercancel', end);
      c.addEventListener('pointerleave', () => { if (!drag) this._setHover(null); });
      c.addEventListener('wheel', e => {
        e.preventDefault();
        if (this.fly) {
          if (this.walker) return;
          this.flySpeed = Math.max(2, Math.min(60, this.flySpeed * Math.exp(-e.deltaY * 0.001)));
        } else {
          this.dist = Math.max(1, Math.min(4000, this.dist * Math.exp(e.deltaY * 0.0012)));
        }
        this.request();
      }, { passive: false });
      c.addEventListener('dblclick', () => this.frame());
      const MOVE_KEYS = new Set(['w', 'a', 's', 'd', ' ', 'shift', 'control']);
      window.addEventListener('keydown', e => {
        if ((!this.walker && e.ctrlKey) || e.altKey || e.metaKey || !this.fly) return;
        if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
        const k = e.key === ' ' ? ' ' : e.key.toLowerCase();
        if (!MOVE_KEYS.has(k)) return;
        if (k === ' ' || e.ctrlKey) e.preventDefault();
        if (!this._keys.has(k)) { this._keys.add(k); this.request(); }
      });
      window.addEventListener('keyup', e => {
        const k = e.key === ' ' ? ' ' : e.key.toLowerCase();
        if (this._keys.delete(k)) this.request();
      });
      window.addEventListener('blur', () => { this._keys.clear(); this.request(); });
    }
  }

  return V;
})();
