/* 界面逻辑：加载、逐层切片、部分隔离、材料清单、宿主通信。 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const host = (window.chrome && window.chrome.webview) || null;
  const AX = ['x', 'y', 'z'];
  const S = { model: null, axis: 'y', mode: 'all', layer: 0, part: -1, ghost: true, highlightMat: '', matQuery: '', lastMatList: [], localText: null, localName: '', packs: [], library: [], currentPath: '' };
  let viewer = null, vis = null;

  try { viewer = new Viewer($('gl')); }
  catch (e) { showMessages('无法初始化 3D 视图', [{ path: '', msg: String(e && e.message || e) }], [], true); }

  // ---------- 加载 ----------
  function applyModel(res, name, keepView) {
    if (!res.ok) {
      showMessages((S.model ? '重新加载失败，仍显示上一版本 · ' : '无法加载 · ') + name, res.errors, res.warnings, true);
      return false;
    }
    const m = res.model, prev = S.model, keep = !!(keepView && prev);
    let partKey = null;
    if (keep && S.part >= 0) { const p = prev.parts[S.part]; partKey = p.id || p.name; }
    S.model = m;
    vis = new Uint8Array(m.W * m.H * m.D);
    if (!keep) { S.axis = 'y'; S.mode = 'all'; S.part = -1; S.layer = 0; S.highlightMat = ''; }
    else S.part = partKey ? m.parts.findIndex(p => (p.id || p.name) === partKey) : -1;

    if (!keep && viewer?.walker) cameraMode('orbit');
    if (viewer) viewer.setModel(m, !keep);
    $('title').textContent = m.name;
    $('title').title = m.description || '';
    $('meta').textContent = `X ${m.W} · Y ${m.H} · Z ${m.D} · ${m.count.toLocaleString()} 块`;
    document.title = m.name + ' - MC 建筑预览器';
    for (const id of ['left', 'right', 'hint', 'btnFrame', 'btnReload']) $(id).classList.remove('hidden');
    $('empty').classList.add('hidden');
    renderParts();
    update();
    requestTextures();
    if (res.warnings.length) showMessages(`已加载 · ${res.warnings.length} 条提示`, [], res.warnings, false);
    else hideMessages();
    return true;
  }

  function load(text, name, keepView) {
    let res;
    try { res = MCBP.parse(text, name); }
    catch (e) { res = { ok: false, errors: [{ path: '', msg: '读取时发生内部错误：' + (e && e.message || e) }], warnings: [] }; }
    return applyModel(res, name, keepView);
  }

  function loadBin(msg) {
    fetch(msg.url)
      .then(r => r.arrayBuffer())
      .then(buf => {
        const res = MCBP.fromBinary(msg.meta, buf);
        if (applyModel(res, msg.name, msg.keepView) && msg.keepView) toast(msg.auto ? '文件已变更，已自动刷新' : '已重新加载');
      })
      .catch(e => showMessages('无法加载 · ' + msg.name, [{ path: '', msg: String(e && e.message || e) }], [], true));
  }

  // ---------- 建筑库 ----------
  function renderLibrary() {
    $('libCount').textContent = S.library.length ? `${S.library.length} 份` : '';
    const ul = $('libList'); ul.textContent = '';
    if (!S.library.length) {
      ul.append(el('li', 'empty-item', '建筑库为空，可点击下方导入 .litematic'));
      return;
    }
    for (const item of S.library) {
      const li = el('li'); li.title = item.path;
      if (S.currentPath && item.path.toLowerCase() === S.currentPath.toLowerCase()) li.classList.add('on');
      li.append(
        el('span', 'pk-tag' + (item.ext === 'litematic' ? ' jar' : ''), item.ext === 'litematic' ? 'LITEMATIC' : 'JSON'),
        el('span', 'pk-name', item.name.replace(/\.litematic$|\.mcbp\.json$|\.json$/i, '')),
        el('span', 'muted', `${item.kb} KB`)
      );
      li.onclick = () => {
        $('libPop').classList.add('hidden');
        if (host) host.postMessage({ type: 'library_open', path: item.path });
      };
      ul.append(li);
    }
  }

  // ---------- 材质包 ----------
  function requestTextures() {
    if (!host || !S.model) return;
    if (!S.packs.length) {
      if (viewer) viewer.setAtlas(null, null);
      $('packStat').textContent = '';
      return;
    }
    const variants = S.model.types.filter(Blocks.canToggle).map(Blocks.toggle);
    const blocks = S.model.types.concat(variants).map(t => ({ id: t.id, name: t.name, props: t.props }));
    host.postMessage({ type: 'resolve_textures', blocks });
  }

  function applyAtlas(msg) {
    if (!viewer) return;
    if (!msg.url || (!msg.faces && !msg.elements)) {
      viewer.setAtlas(null, null, null);
      $('packStat').textContent = S.packs.length ? '未匹配到贴图' : '';
      return;
    }
    const img = new Image();
    img.onload = () => {
      viewer.setAtlas(img, msg.faces, msg.elements);
      $('packStat').textContent = `已匹配 ${msg.matched}/${msg.total} · ${msg.tileSize}px`;
    };
    img.onerror = () => { viewer.setAtlas(null, null, null); };
    img.src = msg.url;
  }

  function renderPacks() {
    $('btnPack').classList.toggle('active', S.packs.length > 0);
    const ul = $('packList'); ul.textContent = '';
    if (!S.packs.length) {
      ul.append(el('li', 'empty-item', '未加载材质包（当前为纯色模式）'));
      $('packStat').textContent = '';
      return;
    }
    S.packs.forEach((p, idx) => {
      const li = el('li'); li.title = p.path;
      const tag = el('span', 'pk-tag' + (p.kind === 'jar' ? ' jar' : ''), p.kind === 'jar' ? '原版' : p.kind === 'dir' ? '目录' : 'ZIP');
      const nm = el('span', 'pk-name', p.name);
      li.append(tag, nm);
      if (S.packs.length > 1) {
        const up = el('button', 'pk-act', '↑'); up.title = '提高优先级'; up.disabled = idx === 0;
        up.onclick = () => host && host.postMessage({ type: 'packs_move', path: p.path, delta: -1 });
        const dn = el('button', 'pk-act', '↓'); dn.title = '降低优先级'; dn.disabled = idx === S.packs.length - 1;
        dn.onclick = () => host && host.postMessage({ type: 'packs_move', path: p.path, delta: 1 });
        li.append(up, dn);
      }
      const rm = el('button', 'pk-act', '×'); rm.title = '移除';
      rm.onclick = () => host && host.postMessage({ type: 'packs_remove', path: p.path });
      li.append(rm);
      ul.append(li);
    });
  }

  function renderScanned(items) {
    $('scanBox').classList.remove('hidden');
    const ul = $('scanList'); ul.textContent = '';
    if (!items || !items.length) {
      ul.append(el('li', 'empty-item', '未在常见路径发现 Minecraft 原版 .jar，请手动导入'));
      return;
    }
    for (const p of items) {
      const li = el('li'); li.title = p.path;
      li.append(el('span', 'pk-tag jar', '原版'), el('span', 'pk-name', p.name), el('span', 'muted', '添加'));
      li.onclick = () => host && host.postMessage({ type: 'packs_add_path', path: p.path });
      ul.append(li);
    }
  }

  // ---------- 可见性 ----------
  function range() {
    const m = S.model, a = AX.indexOf(S.axis);
    if (S.part >= 0) { const b = m.parts[S.part].bounds; return [b[a], b[a + 3]]; }
    return [0, [m.W, m.H, m.D][a] - 1];
  }

  function update() {
    const m = S.model; if (!m) return;
    if (viewer?.walker && (S.mode !== 'all' || S.part >= 0)) cameraMode('orbit');
    const a = AX.indexOf(S.axis), [lo, hi] = range();
    S.layer = Math.min(hi, Math.max(lo, S.layer));
    let s0 = lo, s1 = hi;
    if (S.mode === 'upto') s1 = S.layer; else if (S.mode === 'single') s0 = s1 = S.layer;
    const part = S.part >= 0 ? m.parts[S.part] : null;
    const { W, D, filled, grid } = m, WD = W * D;
    const counts = new Map(); let total = 0;
    vis.fill(0);
    for (let k = 0; k < filled.length; k++) {
      const i = filled[k], x = i % W, z = ((i / W) | 0) % D, y = (i / WD) | 0;
      const c = a === 0 ? x : a === 1 ? y : z;
      let on = c >= s0 && c <= s1;
      if (on && part) on = MCBP.inBoxes(part.boxes, x, y, z);
      if (on) {
        total++; counts.set(grid[i], (counts.get(grid[i]) || 0) + 1);
        if (S.highlightMat && m.types[grid[i] - 1].id !== S.highlightMat) vis[i] = 2;
        else vis[i] = 1;
      }
      else if (S.ghost) vis[i] = 2;
    }
    if (viewer) {
      viewer.setVisibility(vis);
      let reg = null;
      if (S.mode !== 'all' || part) {
        const b = part ? part.bounds.slice() : [0, 0, 0, m.W - 1, m.H - 1, m.D - 1];
        b[a] = s0; b[a + 3] = s1;
        reg = [b[0], b[1], b[2], b[3] + 1, b[4] + 1, b[5] + 1];
      }
      viewer.setRegion(reg);
    }
    renderControls(lo, hi);
    renderMaterials(counts, total);
  }

  // ---------- 界面渲染 ----------
  function setSeg(id, v) { for (const b of $(id).children) b.classList.toggle('on', b.dataset.v === v); }

  function renderControls(lo, hi) {
    const m = S.model, a = AX.indexOf(S.axis);
    setSeg('segMode', S.mode); setSeg('segAxis', S.axis);
    const r = $('layer'), all = S.mode === 'all';
    r.min = lo; r.max = hi; r.value = S.layer; r.disabled = all;
    $('layerDown').disabled = all; $('layerUp').disabled = all;
    if (all) { $('layerLabel').textContent = '全部'; $('layerIdx').textContent = `${S.axis.toUpperCase()} 共 ${hi - lo + 1} 层`; }
    else {
      $('layerLabel').textContent = `${S.axis.toUpperCase()} = ${S.layer + m.offset[a]}`;
      $('layerIdx').textContent = `第 ${S.layer - lo + 1} / ${hi - lo + 1} 层`;
    }
    for (const li of $('parts').children) li.classList.toggle('on', +li.dataset.i === S.part);
    const p = S.part >= 0 ? m.parts[S.part] : null;
    $('partNote').textContent = p ? p.note : (m.description || '');
  }

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

  function renderParts() {
    const m = S.model, ul = $('parts');
    ul.textContent = '';
    $('partsSec').classList.toggle('hidden', !m.parts.length);
    const add = (i, name, color, count) => {
      const li = el('li'); li.dataset.i = i;
      const dot = el('span', 'dot'); dot.style.background = color;
      li.append(dot, el('span', 'n', name), el('span', 'c', count.toLocaleString()));
      li.title = name;
      li.onclick = () => selectPart(i);
      ul.append(li);
    };
    add(-1, '整体', 'rgba(255,255,255,.35)', m.count);
    m.parts.forEach((p, i) => add(i, p.name, p.color, p.count));
  }

  function selectPart(i) {
    const m = S.model; if (!m) return;
    S.part = (i === S.part) ? -1 : i;
    const [lo] = range();
    if (S.mode !== 'all') S.layer = lo;
    update();
    if (viewer) {
      if (S.part >= 0) { const b = m.parts[S.part].bounds; viewer.frame([b[0], b[1], b[2], b[3] + 1, b[4] + 1, b[5] + 1]); }
      else viewer.frame();
    }
  }

  function stacks(n) { if (n < 64) return ''; const s = Math.floor(n / 64), r = n % 64; return r ? `${s} 组 + ${r}` : `${s} 组`; }

  function renderMaterials(counts, total) {
    const m = S.model, groups = new Map();
    for (const [ti, n] of counts) {
      const t = m.types[ti - 1], key = t.id;
      const g = groups.get(key); if (g) g.n += n; else groups.set(key, { t, n });
    }
    const list = [...groups.values()].sort((a, b) => b.n - a.n);
    S.lastMatList = list;
    $('matTotal').textContent = `${total.toLocaleString()} 块`;
    paintMatList();
  }

  function paintMatList() {
    const ul = $('mats'); ul.textContent = '';
    const q = S.matQuery.trim().toLowerCase();
    for (const { t, n } of S.lastMatList) {
      if (q && !t.label.toLowerCase().includes(q) && !t.name.toLowerCase().includes(q) && !t.id.toLowerCase().includes(q)) continue;
      const li = el('li'); li.title = `${t.label} (${t.id}) — 点击高亮此类方块`;
      if (S.highlightMat === t.id) li.classList.add('on');
      li.onclick = () => {
        S.highlightMat = S.highlightMat === t.id ? '' : t.id;
        update();
      };
      const sw = el('span', 'sw'); sw.style.background = `rgb(${t.rgb.join(',')})`; if (t.alpha < 1) sw.style.opacity = 0.75;
      const nm = el('div', 'n'); nm.append(el('div', '', t.label));
      if (t.label !== t.name) nm.append(el('small', '', t.name));
      const c = el('div', 'c', n.toLocaleString()); const st = stacks(n); if (st) c.append(el('small', '', st));
      li.append(sw, nm, c); ul.append(li);
    }
  }

  function exportCsv() {
    if (!S.model || !S.lastMatList.length) return;
    const rows = [['中文名', '方块ID', '数量', '组数']];
    for (const { t, n } of S.lastMatList) rows.push([t.label, t.id, String(n), stacks(n) || `${n} 个`]);
    const csv = '\uFEFF' + rows.map(r => r.map(v => `"${v.replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `${S.model.name}-材料清单.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('已导出材料清单 CSV');
  }

  // ---------- 悬停信息 ----------
  if (viewer) viewer.onNotice = toast;
  if (viewer) viewer.onHover = h => {
    const box = $('hover'), m = S.model;
    if (!h || !m) { box.classList.add('hidden'); return; }
    const idx = h.x + m.W * (h.z + m.D * h.y);
    const t = viewer.doors.get(idx) || m.types[m.grid[idx] - 1];
    if (!t) { box.classList.add('hidden'); return; }
    const [ox, oy, oz] = m.offset;
    const propZh = typeof ZhBlocks !== 'undefined' ? ZhBlocks.formatProps(t.props) : '';
    box.textContent = '';
    box.append(el('b', '', t.label));
    if (propZh) box.append(el('span', '', propZh));
    else if (t.label !== t.name) box.append(el('span', '', t.name));
    box.append(el('span', '', `X ${h.x + ox}  Y ${h.y + oy}  Z ${h.z + oz}`));
    box.classList.remove('hidden');
  };

  if (viewer) viewer.onMeasure = (a, b) => {
    const bar = $('measureBar'), m = S.model;
    if (!a || !m) { bar.classList.add('hidden'); return; }
    const [ox, oy, oz] = m.offset;
    if (!b) {
      bar.textContent = `测距起点 A：X ${a.x + ox} · Y ${a.y + oy} · Z ${a.z + oz}（请点击终点 B）`;
      bar.classList.remove('hidden');
      return;
    }
    const dx = Math.abs(b.x - a.x) + 1, dy = Math.abs(b.y - a.y) + 1, dz = Math.abs(b.z - a.z) + 1;
    const gx = Math.max(0, dx - 2), gy = Math.max(0, dy - 2), gz = Math.max(0, dz - 2);
    const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z).toFixed(1);
    bar.textContent = `测距：跨度 X ${dx} · Y ${dy} · Z ${dz}（空隙 ${gx} · ${gy} · ${gz}）| 直线 ${dist} 格`;
    bar.classList.remove('hidden');
  };

  // ---------- 消息 ----------
  let lastMsgs = [];
  function showMessages(title, errors, warnings, isError) {
    $('msgTitle').textContent = title;
    $('msgTitle').style.color = isError ? 'var(--err)' : 'var(--warn)';
    const ul = $('msgList'); ul.textContent = '';
    lastMsgs = [title];
    for (const [arr, cls, tag] of [[errors, 'err', '错误'], [warnings, 'warn', '提示']]) for (const e of arr) {
      const li = el('li', cls);
      if (e.path) li.append(el('code', '', e.path));
      li.append(document.createTextNode(e.msg));
      ul.append(li);
      lastMsgs.push(`[${tag}] ${e.path ? e.path + ': ' : ''}${e.msg}`);
    }
    $('msgs').classList.remove('hidden');
  }
  function hideMessages() { $('msgs').classList.add('hidden'); }
  $('msgClose').onclick = hideMessages;
  $('msgCopy').onclick = () => {
    const text = lastMsgs.join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('已复制，可直接发给 AI 修正'), () => toast('复制失败'));
  };

  let toastTimer = 0;
  function toast(text) {
    const t = $('toast'); t.textContent = text; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 1800);
  }

  // ---------- 控件事件 ----------
  function setMode(v) {
    if (!S.model || S.mode === v) return;
    const wasAll = S.mode === 'all';
    S.mode = v;
    if (wasAll && v !== 'all') S.layer = range()[0];
    update();
  }
  function setAxis(v) {
    if (!S.model || S.axis === v) return;
    S.axis = v; S.layer = range()[0];
    if (S.mode === 'all') S.mode = 'single';
    update();
  }
  function step(d) {
    if (!S.model) return;
    if (S.mode === 'all') { S.mode = 'upto'; S.layer = range()[0]; update(); return; }
    const [lo, hi] = range();
    const nl = Math.min(hi, Math.max(lo, S.layer + d));
    if (nl !== S.layer) { S.layer = nl; update(); }
  }

  for (const b of $('segMode').children) b.onclick = () => setMode(b.dataset.v);
  for (const b of $('segAxis').children) b.onclick = () => setAxis(b.dataset.v);
  for (const b of $('segView').children) b.onclick = () => {
    cameraMode('orbit');
    viewer && viewer.setView(b.dataset.v);
  };
  $('layer').oninput = e => { S.layer = +e.target.value; update(); };
  $('layerDown').onclick = () => step(-1);
  $('layerUp').onclick = () => step(1);
  $('explode').oninput = e => {
    const v = +e.target.value;
    $('explodeVal').textContent = v.toFixed(1) + '×';
    if (v && viewer?.walker) cameraMode('orbit');
    if (viewer) viewer.setExplode(v);
  };
  $('matSearch').oninput = e => { S.matQuery = e.target.value; paintMatList(); };
  $('btnCsv').onclick = exportCsv;
  $('optGhost').onchange = e => { S.ghost = e.target.checked; update(); };
  $('optGrid').onchange = e => viewer && viewer.setGrid(e.target.checked);
  $('optOrtho').onchange = e => viewer && viewer.setOrtho(e.target.checked);
  $('optShader').onchange = e => viewer && viewer.setShader(e.target.checked);
  $('optMeasure').onchange = e => {
    const on = e.target.checked;
    if (viewer) viewer.setMeasureMode(on);
    if (on) toast('测距模式：点击画布上任意两个方块');
  };
  function cameraMode(mode) {
    if (!viewer || !S.model) return;
    const walk = mode === 'walk', on = mode === 'fly', fromFlight = viewer.fly;
    if (walk) {
      $('explode').value = 0;
      $('explode').oninput({ target: $('explode') });
      S.mode = 'all'; S.part = -1; update();
    }
    viewer.setFly(on || walk);
    if (walk) viewer.walker = new Walker(viewer, fromFlight);
    $('optWalk').checked = walk;
    $('optFly').checked = on;
    $('hint').textContent = walk
      ? '步行 · WASD 移动 · Ctrl 奔跑 · Shift 蹲下 / 下爬 · 空格跳跃 / 攀爬 · 右键开关门 · V 退出'
      : on
      ? '飞行模式：WASD 移动 · 空格升高 · Shift 降低 · 右键开关门 · 滚轮调速 · F 退出'
      : '左键旋转 · 右键平移 · 滚轮缩放 · F 切换飞行 · ↑↓ 切层';
  };
  $('optFly').onchange = e => cameraMode(e.target.checked ? 'fly' : 'orbit');
  $('optWalk').onchange = e => cameraMode(e.target.checked ? 'walk' : 'orbit');
  const fov = $('fov');
  try { fov.value = localStorage.getItem('firstPersonFov') || 75; } catch {}
  fov.oninput = () => {
    $('fovVal').textContent = fov.value + '°';
    if (viewer) { viewer.flyFov = Number(fov.value) * Math.PI / 180; viewer.request(); }
  };
  fov.onchange = () => {
    try { localStorage.setItem('firstPersonFov', fov.value); } catch {}
    fov.blur();
  };
  fov.oninput();
  function frameView() {
    if (viewer?.walker) cameraMode('orbit');
    viewer?.frame();
  }
  $('btnOpen').onclick = $('btnOpen2').onclick = openFile;
  $('btnReload').onclick = reload;
  $('btnFrame').onclick = frameView;
  $('btnLib').onclick = () => { $('packPop').classList.add('hidden'); $('libPop').classList.toggle('hidden'); renderLibrary(); };
  $('libClose').onclick = () => $('libPop').classList.add('hidden');
  $('libImport').onclick = () => host ? host.postMessage({ type: 'library_import' }) : toast('请在桌面程序中使用建筑库');
  $('libSaveCur').onclick = () => host && host.postMessage({ type: 'library_save_current' });
  $('libOpenDir').onclick = () => host && host.postMessage({ type: 'library_open_dir' });
  $('btnPack').onclick = () => { $('libPop').classList.add('hidden'); $('packPop').classList.toggle('hidden'); renderPacks(); };
  $('packClose').onclick = () => $('packPop').classList.add('hidden');
  $('packAddFile').onclick = () => host ? host.postMessage({ type: 'packs_add_file' }) : toast('请在桌面程序中使用材质包功能');
  $('packAddDir').onclick = () => host ? host.postMessage({ type: 'packs_add_dir' }) : toast('请在桌面程序中使用材质包功能');
  $('packScan').onclick = () => host ? host.postMessage({ type: 'packs_scan' }) : toast('请在桌面程序中使用材质包功能');

  window.addEventListener('keydown', e => {
    const k = e.key;
    if ((e.ctrlKey && k.toLowerCase() === 'o')) { e.preventDefault(); openFile(); return; }
    if (k === 'F5' || (e.ctrlKey && k.toLowerCase() === 'r')) { e.preventDefault(); reload(); return; }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    if (!S.model) return;
    const handled = () => { e.preventDefault(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); };
    switch (k) {
      case 'ArrowUp': case 'PageUp': case '+': case '=': handled(); step(1); break;
      case 'ArrowDown': case 'PageDown': case '-': handled(); step(-1); break;
      case 'x': case 'X': case 'y': case 'Y': case 'z': case 'Z': handled(); setAxis(k.toLowerCase()); break;
      case '1': handled(); setMode('all'); break;
      case '2': handled(); setMode('upto'); break;
      case '3': handled(); setMode('single'); break;
      case 'g': case 'G': handled(); $('optGhost').click(); break;
      case 'v': case 'V': handled(); if (!e.repeat) $('optWalk').click(); break;
      case 'f': case 'F': handled(); if (!e.repeat) $('optFly').click(); break;
      case 'm': case 'M': handled(); $('optMeasure').click(); break;
      case 'r': case 'R': handled(); frameView(); break;
      case 'Escape':
        handled(); hideMessages();
        S.part = -1; S.mode = 'all'; S.highlightMat = '';
        if ($('optMeasure').checked) { $('optMeasure').checked = false; viewer && viewer.setMeasureMode(false); }
        update(); frameView(); break;
    }
  });

  // ---------- 文件来源：宿主 / 拖放 / 选择 ----------
  function openFile() { if (host) host.postMessage({ type: 'open' }); else $('file').click(); }
  function reload() {
    if (host) host.postMessage({ type: 'reload' });
    else if (S.localText !== null) { if (load(S.localText, S.localName, true)) toast('已重新加载'); }
  }
  function readLocal(file) {
    if (file.size > MCBP.LIMITS.maxChars) { showMessages('无法加载 · ' + file.name, [{ path: '', msg: '文件过大，上限为 32 MB' }], [], true); return; }
    const r = new FileReader();
    r.onload = () => { S.localText = String(r.result); S.localName = file.name; load(S.localText, file.name, false); };
    r.onerror = () => showMessages('无法读取 · ' + file.name, [{ path: '', msg: String(r.error) }], [], true);
    r.readAsText(file, 'utf-8');
  }
  $('file').onchange = e => { const f = e.target.files[0]; if (f) readLocal(f); e.target.value = ''; };

  let dragDepth = 0;
  const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  document.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; $('drop').classList.remove('hidden'); });
  document.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop').classList.add('hidden'); } });
  document.addEventListener('drop', e => {
    e.preventDefault(); dragDepth = 0; $('drop').classList.add('hidden');
    const f = e.dataTransfer && e.dataTransfer.files[0]; if (!f) return;
    if (host && host.postMessageWithAdditionalObjects) host.postMessageWithAdditionalObjects({ type: 'drop' }, [f]);
    else readLocal(f);
  });

  if (host) {
    host.addEventListener('message', e => {
      const msg = e.data || {};
      if (msg.type === 'load') {
        S.currentPath = msg.path || '';
        $('libSaveCur').classList.toggle('hidden', !!msg.inLib);
        renderLibrary();
        if (load(msg.text, msg.name, msg.keepView) && msg.keepView) toast(msg.auto ? '文件已变更，已自动刷新' : '已重新加载');
      }
      else if (msg.type === 'load_bin') {
        S.currentPath = msg.path || '';
        $('libSaveCur').classList.toggle('hidden', !!msg.inLib);
        renderLibrary();
        loadBin(msg);
      }
      else if (msg.type === 'library') {
        S.library = msg.items || [];
        if (msg.current) S.currentPath = msg.current;
        renderLibrary();
        if (msg.toast) toast(msg.toast);
      }
      else if (msg.type === 'error') showMessages('无法打开 · ' + (msg.name || ''), [{ path: '', msg: msg.message }], [], true);
      else if (msg.type === 'packs') {
        S.packs = msg.items || [];
        renderPacks();
        if (msg.toast) toast(msg.toast);
        if (msg.changed) requestTextures();
      }
      else if (msg.type === 'packs_scanned') renderScanned(msg.items || []);
      else if (msg.type === 'atlas') applyAtlas(msg);
    });
    host.postMessage({ type: 'ready' });
  }

  // 供测试使用
  window.App = {
    load: (text, name) => load(text, name || 'test.mcbp.json', false),
    loadBinData: (meta, buf, name) => applyModel(MCBP.fromBinary(meta, buf), name || 'test.litematic', false),
    setAtlas: applyAtlas,
    setShader: on => { $('optShader').checked = !!on; viewer && viewer.setShader(!!on); },
    state: S,
  };
})();
