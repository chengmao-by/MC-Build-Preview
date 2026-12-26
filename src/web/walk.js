// 世界坐标以脚底为准，模型底面充当室外地面。
class Walker {
  constructor(view, fromFlight) {
    this.view = view;
    const { W, D } = view.model;
    this.vy = 0;
    this.grounded = false;
    const [x, y, z] = view.eye;
    this.pos = [x, Math.max(0, y - 1.62), z];
    // 飞行时视点可能低于正常眼高，优先在原地寻找脚下的地板。
    if (fromFlight && this.blocked(this.pos)) {
      for (let i = 0; i < 24 && this.blocked(this.pos); i++) this.pos[1] += 1 / 16;
    }
    if (!fromFlight || this.blocked(this.pos)) {
      this.pos = [Math.floor(W / 2) + .5, 0, D + 2.5];
      view.flyYaw = Math.PI;
      view.flyPitch = 0;
    }
    this.sync();
  }

  sync() {
    const [x, y, z] = this.pos;
    this.view.eye = [x, y + (this.crouched ? 1.27 : 1.62), z];
  }

  // 仅查询玩家包围盒覆盖的格子。围墙碰撞可延伸到上一格。
  blocked([x, y, z], climbing = false) {
    if (!climbing && y < 0) return true;
    const top = y + (this.crouched ? 1.5 : 1.8) - 1e-5;
    const { W, H, D, grid, types } = this.view.model;
    for (let j = Math.max(0, Math.floor(y) - 1); j < H && j < top; j++)
      for (let k = Math.max(0, Math.floor(z - .3)); k < D && k < z + .3; k++)
        for (let i = Math.max(0, Math.floor(x - .3)); i < W && i < x + .3; i++) {
          const idx = i + W * (k + D * j);
          const t = this.view.doors?.get(idx) || types[grid[idx] - 1];
          if (!t) continue;
          const n = t.name;
          if (/^(ladder|vine|scaffolding|(?:twisting|weeping|cave)_vines(?:_plant)?)$/.test(n)) {
            if (climbing && j + 1 > y && j <= y + .5) return true;
            continue;
          }
          if (climbing || t.cross || /^(water|lava|bubble_column|redstone_wire|glow_lichen|light|structure_void)$|(?:torch|rail|_sign|_banner|_button|_pressure_plate)$/.test(n)) continue;
          if (n.endsWith('_fence_gate') && t.props.open === 'true') continue;
          if (t.full) {
            if (j + 1 > y) return true;
            continue;
          }
          const fence = /_(wall|fence|fence_gate)$/.test(n);
          for (const [a,b,c,d,e,f] of t.boxes || this.view._connect(t,i,j,k)) {
            if (x + .3 > i+a && x - .3 < i+d && z + .3 > k+c && z - .3 < k+f &&
                top > j+b && y < j+(fence ? 1.5 : e)) return true;
          }
        }
    return false;
  }

  move(axis, delta) {
    if (!delta) return false;
    const p = this.pos, start = p[axis];
    p[axis] += delta;
    if (!this.blocked(p)) return false;
    // 二分贴近接触面，避免每帧积累位置误差。
    let lo = 0, hi = 1;
    for (let i = 0; i < 15; i++) {
      const mid = (lo + hi) / 2;
      p[axis] = start + delta * mid;
      if (this.blocked(p)) hi = mid;
      else lo = mid;
    }
    p[axis] = start + delta * lo;
    return true;
  }

  horizontal(axis, delta) {
    const p = this.pos, dest = p[axis] + delta;
    if (this.crouched && this.grounded && delta) {
      const below = p.slice();
      below[axis] = dest;
      below[1] -= .6;
      if (!this.blocked(below)) return;
    }
    if (!this.move(axis, delta) || !this.grounded) return;
    // 先检测头顶净空，再尝试跨上半砖或楼梯。
    const base = p[1], edge = p[axis];
    this.move(1, .6);
    p[axis] = dest;
    if (this.blocked(p)) p[axis] = edge;
    this.move(1, base - p[1] - .001);
  }

  advance(dt, forward, side, jump, down) {
    const yaw = this.view.flyYaw, s = Math.sin(yaw), c = Math.cos(yaw);
    const count = Math.max(1, Math.ceil(dt * 120)), h = dt / count;
    this.crouched = down;
    if (!down && this.blocked(this.pos)) this.crouched = true;
    const sprint = forward > 0 && this.view._keys.has('control');
    const speed = this.crouched ? 1.3 : sprint ? 5.61 : 4.32;
    const dist = speed * h / Math.max(1, Math.hypot(forward, side));
    for (let i = 0; i < count; i++) {
      const climb = this.blocked(this.pos, true);
      if (climb) this.vy = down ? -2.5 : jump || forward > 0 ? 3 : 0;
      else if (jump && this.grounded) this.vy = 8.95;
      this.vy = Math.max(-35, this.vy - (climb ? 0 : 32 * h));
      const hit = this.move(1, this.vy * h);
      this.grounded = hit && this.vy < 0;
      if (hit) this.vy = 0;
      this.horizontal(0, (s * forward - c * side) * dist);
      this.horizontal(2, (c * forward + s * side) * dist);
    }
    if (!down && this.crouched) {
      this.crouched = false;
      this.crouched = this.blocked(this.pos);
    }
    this.sync();
    return this.view._keys.size > 0 || (!this.grounded && (this.vy !== 0 || !this.blocked(this.pos, true)));
  }
}
