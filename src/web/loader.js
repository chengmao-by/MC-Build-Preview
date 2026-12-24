/* MCBP 图纸读取器：严格按 docs/FORMAT.md 校验，错误带 JSON 路径，便于把报错直接交还给 AI 修正。 */
const MCBP = (() => {
  'use strict';

  const LIMITS = Object.freeze({
    maxChars: 32 * 1024 * 1024, // 约 32 MB
    maxAxis: 256,               // 每个方向最多 256 格
    maxBlocks: 2000000,         // 非空气方块上限
    maxCoord: 4096,             // 坐标绝对值上限
    maxTypes: 4000,             // 不同方块（含状态）种类上限
    maxParts: 256,
    maxMessages: 60,
  });
  const TOP_KEYS = new Set(['$schema', 'format', 'version', 'name', 'description', 'author', 'palette', 'layers', 'fills', 'blocks', 'parts', 'meta']);
  const AIR = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']);
  const ID_RE = /^(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)(?:\[(.*)\])?$/;
  const PROP_RE = /^([a-z0-9_]+)=([a-z0-9_]+)$/;
  const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  const PART_COLORS = ['#7cc46b', '#5aa9e6', '#f0b45a', '#e86f6f', '#b48ce8', '#4fd1c5', '#e8a0c8', '#c8c86a'];
  const OFF = 4096, SPAN = 8193; // 坐标打包
  const AIR_REF = 0;

  const kind = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
  const isObj = v => kind(v) === 'object';
  const q = s => JSON.stringify(s);

  class Report {
    constructor() { this.errors = []; this.warnings = []; }
    get full() { return this.errors.length >= LIMITS.maxMessages; }
    error(path, msg) { if (!this.full) this.errors.push({ path, msg }); }
    warn(path, msg) { if (this.warnings.length < LIMITS.maxMessages) this.warnings.push({ path, msg }); }
  }

  function parseId(raw) {
    if (typeof raw !== 'string') return '方块必须是字符串，例如 "minecraft:oak_planks"';
    const s = raw.trim();
    const m = ID_RE.exec(s);
    if (!m) return `无效的方块 ID ${q(raw)}（应为小写，形如 minecraft:oak_planks 或 oak_stairs[facing=north]）`;
    const props = {};
    if (m[3] !== undefined && m[3].trim() !== '') {
      for (const part of m[3].split(',')) {
        const pm = PROP_RE.exec(part.trim());
        if (!pm) return `方块状态 ${q(part.trim())} 格式错误（应为 key=value，小写）`;
        props[pm[1]] = pm[2];
      }
    }
    const ns = m[1] || 'minecraft';
    const propStr = Object.keys(props).sort().map(k => k + '=' + props[k]).join(',');
    return { ns, name: m[2], id: ns + ':' + m[2], props, propStr };
  }

  function describeJsonError(e, text) {
    const msg = String(e && e.message || e);
    const m = /position (\d+)/.exec(msg);
    if (!m) return msg;
    const pos = Math.min(+m[1], text.length);
    const before = text.slice(0, pos);
    const line = before.split('\n').length;
    const col = pos - before.lastIndexOf('\n');
    const src = (text.split('\n')[line - 1] || '').trim().slice(0, 80);
    return `第 ${line} 行第 ${col} 列附近：${msg.replace(/\s*\(line \d+ column \d+\)/, '')}${src ? `　→ ${src}` : ''}`;
  }

  function parse(text, fileName) {
    const rep = new Report();
    const fail = () => ({ ok: false, errors: rep.errors, warnings: rep.warnings, model: null });

    // ---------- 1. 文本与 JSON ----------
    if (typeof text !== 'string') { rep.error('', '无法读取文件内容'); return fail(); }
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    if (text.length > LIMITS.maxChars) { rep.error('', '文件过大，上限为 32 MB'); return fail(); }
    if (!text.trim()) { rep.error('', '文件为空'); return fail(); }
    let root;
    try { root = JSON.parse(text); } catch (e) { rep.error('', 'JSON 语法错误：' + describeJsonError(e, text)); return fail(); }
    if (!isObj(root)) { rep.error('', '根节点必须是 JSON 对象 { ... }'); return fail(); }

    // ---------- 2. 头部 ----------
    if (root.format === undefined) rep.error('format', '缺少必填字段 format，应为 "mcbp"');
    else if (root.format !== 'mcbp') rep.error('format', `format 应为 "mcbp"，实际为 ${q(root.format)}`);
    if (root.version === undefined) rep.error('version', '缺少必填字段 version，当前版本为 1');
    else if (root.version !== 1) rep.error('version', Number.isInteger(root.version) && root.version > 1 ? `不支持的版本 ${root.version}，本程序支持版本 1` : 'version 必须是整数 1');
    for (const k of Object.keys(root)) if (!TOP_KEYS.has(k)) rep.warn(k, `未知字段 ${q(k)}，已忽略（检查是否拼写错误）`);
    for (const k of ['name', 'description', 'author']) if (root[k] !== undefined && typeof root[k] !== 'string') rep.error(k, `${k} 必须是字符串`);
    if (root.layers === undefined && root.fills === undefined && root.blocks === undefined) rep.error('', '至少需要 layers、fills、blocks 三者之一');
    if (rep.errors.length) return fail();

    // ---------- 3. 方块类型 ----------
    const types = [], typeMap = new Map(), unknown = new Set();
    let typeOverflow = false;
    function typeIndex(spec) {
      const key = spec.p.id + '[' + spec.p.propStr + ']|' + (spec.color || '') + '|' + (spec.label || '');
      let i = typeMap.get(key);
      if (i !== undefined) return i;
      if (types.length >= LIMITS.maxTypes) { typeOverflow = true; return null; }
      const t = Blocks.makeType(spec.p, spec.color, spec.label);
      if (!t.known) unknown.add(t.id);
      types.push(t); i = types.length; typeMap.set(key, i);
      return i;
    }
    function unknownKeys(obj, allowed, path) {
      for (const k of Object.keys(obj)) if (!allowed.includes(k)) rep.warn(path, `未知字段 ${q(k)}，已忽略`);
    }
    /** 解析方块描述（字符串或 {block,color,name}），返回类型下标；0=空气；null=出错 */
    function blockSpec(v, path) {
      let raw = v, color, label;
      if (isObj(v)) {
        unknownKeys(v, ['block', 'color', 'name'], path);
        raw = v.block;
        if (raw === undefined) { rep.error(path, '缺少 block 字段'); return null; }
        if (v.color !== undefined) { if (typeof v.color !== 'string' || !COLOR_RE.test(v.color)) { rep.error(path + '.color', 'color 必须形如 "#a0b1c2"'); return null; } color = v.color; }
        if (v.name !== undefined) { if (typeof v.name !== 'string') { rep.error(path + '.name', 'name 必须是字符串'); return null; } label = v.name.trim() || undefined; }
      } else if (typeof v !== 'string') { rep.error(path, '方块必须是字符串或 {"block": "...", "name": "...", "color": "#rrggbb"}'); return null; }
      const p = parseId(raw);
      if (typeof p === 'string') { rep.error(path, p); return null; }
      if (AIR.has(p.id)) return AIR_REF;
      const i = typeIndex({ p, color, label });
      if (i === null) { rep.error(path, `方块种类超过上限 ${LIMITS.maxTypes}`); return null; }
      return i;
    }

    // ---------- 4. 调色板 ----------
    const palette = new Map();
    if (root.palette !== undefined) {
      if (!isObj(root.palette)) rep.error('palette', 'palette 必须是对象，例如 {"P": "minecraft:oak_planks"}');
      else for (const [k, v] of Object.entries(root.palette)) {
        const path = `palette[${q(k)}]`;
        if ([...k].length !== 1) { rep.error(path, '调色板的键必须是单个字符'); continue; }
        if (k === '.' || k === ' ') { rep.error(path, '"." 和空格已保留为"留空"，不能重新定义'); continue; }
        const t = blockSpec(v, path);
        if (t !== null) palette.set(k, t);
      }
    }
    function ref(v, path) {
      if (typeof v === 'string' && [...v].length === 1) {
        if (palette.has(v)) return palette.get(v);
        rep.error(path, `调色板中未定义字符 ${q(v)}`); return null;
      }
      return blockSpec(v, path);
    }

    // ---------- 5. 方块收集 ----------
    const vox = new Map();
    let overflow = false;
    function put(x, y, z, t) {
      const key = (x + OFF) + SPAN * ((y + OFF) + SPAN * (z + OFF));
      if (t === AIR_REF) { vox.delete(key); return; }
      vox.set(key, t);
      if (vox.size > LIMITS.maxBlocks && !overflow) { overflow = true; rep.error('', `方块数量超过上限 ${LIMITS.maxBlocks.toLocaleString()}`); }
    }
    function vec3(v, path) {
      if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isInteger)) { rep.error(path, '必须是 3 个整数组成的数组 [x, y, z]'); return null; }
      if (v.some(n => Math.abs(n) > LIMITS.maxCoord)) { rep.error(path, `坐标超出范围 ±${LIMITS.maxCoord}`); return null; }
      return v;
    }

    // 5a. fills
    if (root.fills !== undefined) {
      if (!Array.isArray(root.fills)) rep.error('fills', 'fills 必须是数组');
      else root.fills.forEach((f, i) => {
        if (rep.full || overflow) return;
        const p = `fills[${i}]`;
        if (!isObj(f)) { rep.error(p, '必须是对象 {"from": [x,y,z], "to": [x,y,z], "block": "..."}'); return; }
        unknownKeys(f, ['from', 'to', 'block', 'hollow'], p);
        const a = vec3(f.from, p + '.from'), b = vec3(f.to, p + '.to');
        let t = null;
        if (f.block === undefined) rep.error(p + '.block', '缺少 block'); else t = ref(f.block, p + '.block');
        if (f.hollow !== undefined && typeof f.hollow !== 'boolean') { rep.error(p + '.hollow', 'hollow 必须是 true 或 false'); return; }
        if (!a || !b || t === null) return;
        const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]), z0 = Math.min(a[2], b[2]), z1 = Math.max(a[2], b[2]);
        const vol = (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1);
        if (vol > LIMITS.maxBlocks) { rep.error(p, `填充体积 ${vol.toLocaleString()} 超过上限`); return; }
        for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
          if (f.hollow && x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1) continue;
          put(x, y, z, t);
        }
      });
    }

    // 5b. layers：layers[y][z] 是一行字符串，第 x 个字符
    if (root.layers !== undefined) {
      const missing = new Set();
      if (!Array.isArray(root.layers)) rep.error('layers', 'layers 必须是数组（从下到上，每个元素是一层）');
      else root.layers.forEach((layer, y) => {
        if (rep.full || overflow) return;
        const p = `layers[${y}]`;
        if (!Array.isArray(layer)) { rep.error(p, '每一层必须是字符串数组（每个字符串是一行，沿 X 方向）'); return; }
        let width = -1, warned = false;
        layer.forEach((row, z) => {
          const rp = `${p}[${z}]`;
          if (typeof row !== 'string') { rep.error(rp, '每一行必须是字符串'); return; }
          const chars = [...row];
          if (width < 0) width = chars.length;
          else if (chars.length !== width && !warned) { warned = true; rep.warn(rp, `行长度 ${chars.length} 与本层第一行 ${width} 不一致，可能导致错位`); }
          chars.forEach((ch, x) => {
            if (ch === '.' || ch === ' ') return;
            const t = palette.get(ch);
            if (t === undefined) {
              if (!missing.has(ch)) { missing.add(ch); rep.error(rp, `第 ${x + 1} 个字符 ${q(ch)} 未在 palette 中定义`); }
              return;
            }
            put(x, y, z, t);
          });
        });
      });
    }

    // 5c. blocks：{"pos":[x,y,z],"block":"..."} 或 [x,y,z,"..."]
    if (root.blocks !== undefined) {
      if (!Array.isArray(root.blocks)) rep.error('blocks', 'blocks 必须是数组');
      else root.blocks.forEach((b, i) => {
        if (rep.full || overflow) return;
        const p = `blocks[${i}]`;
        let pos = null, t = null;
        if (Array.isArray(b)) {
          if (b.length !== 4) { rep.error(p, '数组形式必须是 [x, y, z, "方块"]'); return; }
          pos = vec3(b.slice(0, 3), p); t = ref(b[3], p + '[3]');
        } else if (isObj(b)) {
          unknownKeys(b, ['pos', 'block'], p);
          pos = vec3(b.pos, p + '.pos');
          if (b.block === undefined) rep.error(p + '.block', '缺少 block'); else t = ref(b.block, p + '.block');
        } else { rep.error(p, '必须是 {"pos": [x,y,z], "block": "..."} 或 [x, y, z, "..."]'); return; }
        if (pos && t !== null) put(pos[0], pos[1], pos[2], t);
      });
    }
    if (typeOverflow) rep.error('', `方块种类超过上限 ${LIMITS.maxTypes}`);
    if (rep.errors.length) return fail();
    if (vox.size === 0) { rep.error('', '图纸中没有任何方块'); return fail(); }

    // ---------- 6. 网格 ----------
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const key of vox.keys()) {
      const x = key % SPAN - OFF, r = Math.floor(key / SPAN), y = r % SPAN - OFF, z = Math.floor(r / SPAN) - OFF;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const W = maxX - minX + 1, H = maxY - minY + 1, D = maxZ - minZ + 1;
    if (W > LIMITS.maxAxis || H > LIMITS.maxAxis || D > LIMITS.maxAxis) {
      rep.error('', `建筑尺寸 X${W} × Y${H} × Z${D} 超出上限，每个方向最多 ${LIMITS.maxAxis} 格`);
      return fail();
    }
    const grid = new Uint16Array(W * H * D);
    const filled = new Uint32Array(vox.size);
    let n = 0;
    for (const [key, t] of vox) {
      const x = key % SPAN - OFF, r = Math.floor(key / SPAN), y = r % SPAN - OFF, z = Math.floor(r / SPAN) - OFF;
      const i = (x - minX) + W * ((z - minZ) + D * (y - minY));
      grid[i] = t; filled[n++] = i;
    }
    filled.sort();

    // ---------- 7. 部分（parts） ----------
    const parts = [];
    if (root.parts !== undefined) {
      const ids = new Set();
      if (!Array.isArray(root.parts)) rep.error('parts', 'parts 必须是数组');
      else if (root.parts.length > LIMITS.maxParts) rep.error('parts', `parts 最多 ${LIMITS.maxParts} 个`);
      else root.parts.forEach((pt, i) => {
        const p = `parts[${i}]`;
        if (!isObj(pt)) { rep.error(p, '必须是对象 {"name": "...", "boxes": [...]}'); return; }
        unknownKeys(pt, ['id', 'name', 'boxes', 'color', 'note'], p);
        let bad = false;
        if (typeof pt.name !== 'string' || !pt.name.trim()) { rep.error(p + '.name', '缺少名称 name'); bad = true; }
        if (pt.id !== undefined) {
          if (typeof pt.id !== 'string' || !pt.id) { rep.error(p + '.id', 'id 必须是非空字符串'); bad = true; }
          else if (ids.has(pt.id)) rep.warn(p + '.id', `id ${q(pt.id)} 重复`);
          else ids.add(pt.id);
        }
        if (pt.color !== undefined && (typeof pt.color !== 'string' || !COLOR_RE.test(pt.color))) { rep.error(p + '.color', 'color 必须形如 "#a0b1c2"'); bad = true; }
        if (pt.note !== undefined && typeof pt.note !== 'string') { rep.error(p + '.note', 'note 必须是字符串'); bad = true; }
        if (!Array.isArray(pt.boxes) || pt.boxes.length === 0) { rep.error(p + '.boxes', 'boxes 必须是非空数组，例如 [{"from": [0,0,0], "to": [4,3,4]}]'); return; }
        const boxes = [];
        pt.boxes.forEach((bx, j) => {
          const bp = `${p}.boxes[${j}]`;
          if (!isObj(bx)) { rep.error(bp, '必须是对象 {"from": [x,y,z], "to": [x,y,z]}'); bad = true; return; }
          unknownKeys(bx, ['from', 'to'], bp);
          const a = vec3(bx.from, bp + '.from'), b = vec3(bx.to, bp + '.to');
          if (!a || !b) { bad = true; return; }
          const lo = [Math.max(0, Math.min(a[0], b[0]) - minX), Math.max(0, Math.min(a[1], b[1]) - minY), Math.max(0, Math.min(a[2], b[2]) - minZ)];
          const hi = [Math.min(W - 1, Math.max(a[0], b[0]) - minX), Math.min(H - 1, Math.max(a[1], b[1]) - minY), Math.min(D - 1, Math.max(a[2], b[2]) - minZ)];
          if (lo[0] > hi[0] || lo[1] > hi[1] || lo[2] > hi[2]) { rep.warn(bp, '该区域完全在建筑范围之外'); return; }
          boxes.push([lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]]);
        });
        if (bad) return;
        if (!boxes.length) { rep.warn(p, `部分 ${q(pt.name)} 没有落在建筑范围内的区域，已跳过`); return; }
        const bounds = boxes.reduce((u, b) => [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.min(u[2], b[2]), Math.max(u[3], b[3]), Math.max(u[4], b[4]), Math.max(u[5], b[5])], boxes[0].slice());
        parts.push({ id: pt.id || '', name: pt.name.trim(), note: pt.note || '', color: pt.color || PART_COLORS[parts.length % PART_COLORS.length], boxes, bounds, count: 0 });
      });
    }
    if (rep.errors.length) return fail();
    const WD = W * D;
    for (const part of parts) {
      let c = 0;
      for (let k = 0; k < filled.length; k++) { const i = filled[k]; if (inBoxes(part.boxes, i % W, (i / WD) | 0, ((i / W) | 0) % D)) c++; }
      part.count = c;
      if (!c) rep.warn('parts', `部分 ${q(part.name)} 区域内没有方块`);
    }

    if (unknown.size) {
      const list = [...unknown];
      rep.warn('', `${list.length} 种方块未能识别，使用近似颜色显示（检查是否拼写错误）：${list.slice(0, 8).join('、')}${list.length > 8 ? ' …' : ''}`);
    }

    const base = String(fileName || '').replace(/\.mcbp\.json$|\.json$|\.mcbp$/i, '');
    return {
      ok: true, errors: [], warnings: rep.warnings,
      model: {
        name: (root.name || '').trim() || base || '未命名建筑',
        description: root.description || '', author: root.author || '',
        W, H, D, offset: [minX, minY, minZ], grid, filled, types, parts, count: vox.size,
      },
    };
  }

  function inBoxes(boxes, x, y, z) {
    for (const b of boxes) if (x >= b[0] && x <= b[3] && y >= b[1] && y <= b[4] && z >= b[2] && z <= b[5]) return true;
    return false;
  }

  function fromBinary(meta, buf) {
    const grid = new Uint16Array(buf);
    const types = (meta.palette || []).map(raw => {
      const p = parseId(raw);
      return Blocks.makeType(typeof p === 'string' ? { ns: 'minecraft', name: String(raw), id: 'minecraft:' + raw, props: {}, propStr: '' } : p);
    });
    const filled = new Uint32Array(meta.count || 0);
    let n = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i]) filled[n++] = i;
    const model = {
      name: meta.name || '未命名建筑',
      description: meta.description || '',
      author: meta.author || '',
      W: meta.W, H: meta.H, D: meta.D,
      offset: meta.offset || [0, 0, 0],
      grid,
      filled: n === filled.length ? filled : filled.subarray(0, n),
      types,
      parts: meta.parts || [],
      count: n,
    };
    return { ok: true, errors: [], warnings: [], model };
  }

  return { parse, fromBinary, inBoxes, LIMITS };
})();
