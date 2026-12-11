// Driver's-eye lap replay drawn on a canvas.
//
// There is no track map or scenery in the logger data, so the circuit is
// reconstructed from GPS: the centre line is the average of all representative
// laps and the track is drawn a fixed width around it. Kerbs go on the inside of
// each detected corner and the braking boards mark where the reference lap
// started braking. The camera rides along the selected lap's own GPS line.

const DEFAULT_W = 6; // metres, approximate: Bayford Meadows does not publish its width
const EYE = 0.85; // metres above the track
const VIEW = 160; // metres drawn ahead

function smooth(a, w) {
  const h = Math.floor(w / 2);
  const n = a.length;
  return a.map((_, i) => {
    let s = 0;
    let k = 0;
    for (let j = i - h; j <= i + h; j++) {
      const q = ((j % n) + n) % n; // the lap is a loop
      s += a[q];
      k++;
    }
    return s / k;
  });
}

export function createReplay(root, r, opts = {}) {
  const TRACK_W = parseFloat(opts.trackWidth) >= 4 ? parseFloat(opts.trackWidth) : DEFAULT_W;
  const L = r.L;
  const laps = r.valid;
  // The average of all laps is the racing line, not the middle of the track.
  // Rebuild the track centre so that line runs out-in-out: on the inside edge at
  // each apex and towards the outside where each corner starts and ends.
  const lx = smooth(r.grid.map((i) => laps.reduce((s, n) => s + r.N[n].x[i], 0) / laps.length), 9);
  const ly = smooth(r.grid.map((i) => laps.reduce((s, n) => s + r.N[n].y[i], 0) / laps.length), 9);
  const normals = (X, Y) => {
    const ox = [];
    const oy = [];
    for (let i = 0; i <= L; i++) {
      const a = Math.max(0, i - 2);
      const b = Math.min(L, i + 2);
      const dx = X[b] - X[a];
      const dy = Y[b] - Y[a];
      const len = Math.hypot(dx, dy) || 1;
      ox.push(-dy / len); // left normal
      oy.push(dx / len);
    }
    return [ox, oy];
  };
  const [lnx, lny] = normals(lx, ly);
  const margin = Math.max(0.3, TRACK_W / 2 - 0.6); // kart centre ~0.6 m from the edge at the apex (wheels on the kerb)
  const cornersR = r.segs.filter((q) => q.isCorner);
  const target = {}; // wanted offset of the racing line from the centre at each key point
  const addT = (i0, v) => {
    const i = i0 % L;
    target[i] = target[i] != null ? (target[i] + v) / 2 : v;
  };
  // geometric apex: tightest point of the average line inside each corner
  const hd = (i) => Math.atan2(ly[Math.min(L, i + 4)] - ly[Math.max(0, i - 4)], lx[Math.min(L, i + 4)] - lx[Math.max(0, i - 4)]);
  const curv = (i) => {
    let d = hd(i + 3) - hd(i - 3);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  };
  for (const q of cornersR) {
    const side = q.turn === 'right' ? -1 : 1; // left-normal sign of the inside
    let gi = q.apex;
    for (let i = Math.max(q.a + 5, q.apex - 30); i <= Math.min(q.b - 5, q.apex + 30); i++) if (curv(i) * side > curv(gi) * side) gi = i;
    q.geoApex = gi;
    addT(q.a, -side * margin * 0.8);
    addT(gi, side * margin);
    addT(q.b, -side * margin * 0.8);
  }
  const kk = Object.keys(target).map(Number).sort((a, b) => a - b);
  const keys = new Map(kk.map((k) => [k, target[k]]));
  const build = () => {
    const off = new Array(L + 1).fill(0);
    for (let i = 0; i <= L; i++) {
      let prev = kk[kk.length - 1] - L;
      let next = kk[0] + L;
      for (const k of kk) {
        if (k <= i) prev = k;
        else {
          next = k;
          break;
        }
      }
      const vPrev = keys.get(((prev % L) + L) % L);
      const vNext = keys.get(((next % L) + L) % L);
      const t = next > prev ? (i - prev) / (next - prev) : 0;
      off[i] = vPrev + (vNext - vPrev) * (0.5 - 0.5 * Math.cos(Math.PI * t));
    }
    return [smooth(lx.map((x, i) => x - lnx[i] * off[i]), 9), smooth(ly.map((y, i) => y - lny[i] * off[i]), 9)];
  };
  let CX;
  let CY;
  // Smoothing softens the offsets, so correct the key points a few times until the line sits where wanted.
  for (let it = 0; it < 6; it++) {
    [CX, CY] = build();
    const [cnx, cny] = normals(CX, CY);
    for (const k of kk) {
      const actual = (lx[k] - CX[k]) * cnx[k] + (ly[k] - CY[k]) * cny[k];
      keys.set(k, keys.get(k) + (target[k] - actual) * 0.9);
    }
  }
  const [nx, ny] = normals(CX, CY);
  const edge = (i, side) => [CX[i] + nx[i] * side * (TRACK_W / 2), CY[i] + ny[i] * side * (TRACK_W / 2)];
  const corners = r.segs.filter((s) => s.isCorner);
  const kerbAt = new Map(); // index -> side (+1 left, -1 right)
  for (const s of corners) {
    const side = s.turn === 'right' ? -1 : 1;
    const ga = s.geoApex ?? s.apex;
    for (let i = Math.max(0, ga - 14); i <= Math.min(L, ga + 14); i++) kerbAt.set(i, side);
  }
  // smoothed lap lines for the camera
  const lines = {};
  for (const n of laps) lines[n] = { x: smooth(r.N[n].x, 5), y: smooth(r.N[n].y, 5) };

  root.innerHTML = `
    <div class="replay-wrap">
      <canvas class="replay-canvas" width="1280" height="720"></canvas>
      <canvas class="replay-mini" width="240" height="240"></canvas>
    </div>
    <div class="replay-controls no-print">
      <button class="btn" data-a="play">▶ Play</button>
      <input type="range" class="replay-scrub" min="0" max="1000" value="0">
      <span class="replay-time">0.00 s</span>
    </div>
    <div class="replay-controls no-print">
      <label>Drive <select data-a="lap"></select></label>
      <label>Ghost <select data-a="ghost"></select></label>
      <label>Speed <select data-a="speed"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select></label>
      <label><input type="checkbox" data-a="boards" checked> Braking boards</label>
      <label><input type="checkbox" data-a="loop"> Loop</label>
    </div>`;
  const cv = root.querySelector('.replay-canvas');
  const ctx = cv.getContext('2d');
  const mini = root.querySelector('.replay-mini');
  const mctx = mini.getContext('2d');
  const q = (a) => root.querySelector(`[data-a="${a}"]`);
  const lapSel = q('lap');
  const ghostSel = q('ghost');
  const lapLabel = (n) => `Lap ${n} (${r.lapTimes.find((l) => l.lap === n).time.toFixed(2)} s)${n === r.best.lap ? ' best' : ''}`;
  lapSel.innerHTML = laps.map((n) => `<option value="${n}">${lapLabel(n)}</option>`).join('');
  ghostSel.innerHTML = '<option value="">No ghost</option>' + laps.map((n) => `<option value="${n}">${lapLabel(n)}</option>`).join('');
  // default: drive the second-best lap against the best lap
  const others = laps.filter((n) => n !== r.best.lap).sort((a, b) => r.N[a].lapTime - r.N[b].lapTime);
  lapSel.value = others[0] ?? r.best.lap;
  ghostSel.value = r.best.lap;

  let T = 0;
  let playing = false;
  let last = null;

  const lap = () => +lapSel.value;
  const ghost = () => (ghostSel.value ? +ghostSel.value : null);

  // position along the grid at time t on lap n (fractional index)
  function idxAt(n, t) {
    const tt = r.N[n].t;
    if (t <= 0) return 0;
    if (t >= tt[L]) return L;
    let lo = 0;
    let hi = L;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (tt[m] <= t) lo = m;
      else hi = m;
    }
    return lo + (t - tt[lo]) / (tt[hi] - tt[lo] || 1);
  }
  const at = (arr, f) => {
    const i = Math.floor(f);
    const j = Math.min(arr.length - 1, i + 1);
    return arr[i] + (arr[j] - arr[i]) * (f - i);
  };
  const timeAtIdx = (n, f) => at(r.N[n].t, f);

  function camera(n, f) {
    const ln = lines[n];
    const x = at(ln.x, f);
    const y = at(ln.y, f);
    const a = Math.max(0, f - 3);
    const b = Math.min(L, f + 6);
    const h = Math.atan2(at(ln.y, b) - at(ln.y, a), at(ln.x, b) - at(ln.x, a));
    return { x, y, h };
  }

  function draw() {
    const W = cv.width;
    const H = cv.height;
    const n = lap();
    const f = idxAt(n, T);
    const d = r.N[n];
    const cam = camera(n, f);
    const fx = Math.cos(cam.h);
    const fy = Math.sin(cam.h);
    const focal = W * 0.62;
    const horizon = H * 0.42;
    const lat = at(d.gx, f) || 0;
    // world -> screen
    const proj = (wx, wy, wz = 0) => {
      const dx = wx - cam.x;
      const dy = wy - cam.y;
      const z = dx * fx + dy * fy;
      const xr = dx * fy - dy * fx; // + = right
      return { z, xr, sx: W / 2 + (focal * xr) / Math.max(z, 0.01), sy: horizon + (focal * (EYE - wz)) / Math.max(z, 0.01) };
    };
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    // roll with lateral load
    ctx.translate(W / 2, H / 2);
    ctx.rotate(Math.max(-0.08, Math.min(0.08, -lat * 0.035)));
    ctx.translate(-W / 2, -H / 2);
    const sky = ctx.createLinearGradient(0, -H, 0, horizon);
    sky.addColorStop(0, '#6fa8dc');
    sky.addColorStop(1, '#d4e6f5');
    ctx.fillStyle = sky;
    ctx.fillRect(-W, -H, W * 3, horizon + H);
    const grass = ctx.createLinearGradient(0, horizon, 0, H);
    grass.addColorStop(0, '#8fb27a');
    grass.addColorStop(1, '#4f8a3c');
    ctx.fillStyle = grass;
    ctx.fillRect(-W, horizon, W * 3, H * 2);

    // collect segments ahead, nearest index around the kart on the centre line
    let ci = Math.round(f);
    let best = Infinity;
    for (let k = Math.max(0, ci - 25); k <= Math.min(L, ci + 25); k++) {
      const dd = Math.hypot(CX[k] - cam.x, CY[k] - cam.y);
      if (dd < best) (best = dd), (ci = k);
    }
    const quads = [];
    for (let s = -4; s < VIEW; s += 1) {
      const i = (((ci + s) % L) + L) % L;
      const j = (i + 1) % L;
      quads.push([i, j]);
    }
    // draw far to near
    const near = 0.4;
    const clipQuad = (pts) => {
      // pts: world [x,y,z] polygon; clip against z >= near in camera space
      const cam3 = pts.map(([x, y, z = 0]) => {
        const p = proj(x, y, z);
        return { ...p, wx: x, wy: y, wz: z };
      });
      const out = [];
      for (let k = 0; k < cam3.length; k++) {
        const a = cam3[k];
        const b = cam3[(k + 1) % cam3.length];
        if (a.z >= near) out.push(a);
        if ((a.z >= near) !== (b.z >= near)) {
          const t = (near - a.z) / (b.z - a.z);
          out.push(proj(a.wx + (b.wx - a.wx) * t, a.wy + (b.wy - a.wy) * t, a.wz + (b.wz - a.wz) * t));
        }
      }
      return out;
    };
    const fillPoly = (pts, color) => {
      const p = clipQuad(pts);
      if (p.length < 3) return;
      ctx.beginPath();
      ctx.moveTo(p[0].sx, p[0].sy);
      for (const q2 of p.slice(1)) ctx.lineTo(q2.sx, q2.sy);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    for (let k = quads.length - 1; k >= 0; k--) {
      const [i, j] = quads[k];
      const [lx1, ly1] = edge(i, 1);
      const [lx2, ly2] = edge(j, 1);
      const [rx1, ry1] = edge(i, -1);
      const [rx2, ry2] = edge(j, -1);
      // tarmac with subtle banding so motion reads
      const band = Math.floor((i % 20) / 10);
      fillPoly([[lx1, ly1], [lx2, ly2], [rx2, ry2], [rx1, ry1]], band ? '#5d6066' : '#62656b');
      // white edge lines / kerbs
      for (const side of [1, -1]) {
        const [ax, ay] = edge(i, side);
        const [bx, by] = edge(j, side);
        const ox = nx[i] * side * 0.35;
        const oy = ny[i] * side * 0.35;
        const isKerb = kerbAt.get(i) === side;
        const col = isKerb ? (Math.floor(i / 2) % 2 ? '#d8261c' : '#f4f4f4') : '#e9e9e9';
        const wdt = isKerb ? 1.6 : 0.35;
        const kx = nx[i] * side * wdt;
        const ky = ny[i] * side * wdt;
        if (isKerb) fillPoly([[ax, ay], [bx, by], [bx + kx, by + ky], [ax + kx, ay + ky]], col);
        else fillPoly([[ax - ox, ay - oy], [bx - ox, by - oy], [bx, by], [ax, ay]], col);
      }
      // braking boards from the reference lap (ghost if set, otherwise best lap)
      if (q('boards').checked) {
        const refLap = ghost() ?? r.best.lap;
        for (const s of corners) {
          const bs = s.phases[refLap]?.brakeStart;
          if (bs == null || bs !== i) continue;
          const side = s.turn === 'right' ? 1 : -1; // outside of the turn
          const [bx, by] = edge(i, side);
          const px = bx + nx[i] * side * 2.5;
          const py = by + ny[i] * side * 2.5;
          const base = proj(px, py, 0);
          if (base.z < 1) continue;
          const top = proj(px, py, 1.6);
          const w = (focal * 0.9) / base.z;
          ctx.fillStyle = '#f2f2f2';
          ctx.fillRect(base.sx - w / 2, top.sy, w, base.sy - top.sy);
          ctx.fillStyle = '#e35b16';
          ctx.fillRect(base.sx - w / 2, top.sy, w, (base.sy - top.sy) * 0.55);
          if (w > 10) {
            ctx.fillStyle = '#fff';
            ctx.font = `bold ${Math.max(9, w * 0.32)}px system-ui`;
            ctx.textAlign = 'center';
            ctx.fillText(s.name, base.sx, top.sy + (base.sy - top.sy) * 0.38);
          }
        }
      }
    }

    // ghost kart
    const g = ghost();
    let ghostInfo = null;
    if (g != null && g !== n) {
      const gf = idxAt(g, T);
      const gc = camera(g, gf);
      const p = proj(gc.x, gc.y, 0);
      if (p.z > 1.2 && p.z < VIEW) {
        const scale = focal / p.z;
        const w = 1.4 * scale;
        const h = 0.55 * scale;
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = '#257de0';
        ctx.beginPath();
        ctx.roundRect(p.sx - w / 2, p.sy - h, w, h, h * 0.25);
        ctx.fill();
        ctx.fillStyle = '#111';
        ctx.fillRect(p.sx - w / 2 - w * 0.08, p.sy - h * 0.45, w * 0.16, h * 0.45);
        ctx.fillRect(p.sx + w / 2 - w * 0.08, p.sy - h * 0.45, w * 0.16, h * 0.45);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.max(11, Math.min(26, scale * 0.35))}px system-ui`;
        ctx.textAlign = 'center';
        ctx.fillText(`Ghost · lap ${g}`, p.sx, p.sy - h - 6);
      }
      // time gap at the same point on track: time this lap took to reach here minus ghost's
      const tg = timeAtIdx(g, f);
      ghostInfo = { gap: T - tg, ahead: gf - f };
    }

    // cockpit: steering wheel and nose
    ctx.restore();
    const steer = Math.max(-1.3, Math.min(1.3, lat * 0.55));
    ctx.save();
    ctx.translate(W / 2, H * 1.02);
    ctx.fillStyle = '#1d1f22';
    ctx.beginPath();
    ctx.moveTo(-W * 0.36, 0);
    ctx.quadraticCurveTo(0, -H * 0.2, W * 0.36, 0);
    ctx.fill();
    ctx.translate(0, -H * 0.1);
    ctx.rotate(steer);
    const R = H * 0.2;
    ctx.strokeStyle = '#26282c';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 12;
    for (const a of [Math.PI, 0, Math.PI / 2]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
      ctx.stroke();
    }
    ctx.fillStyle = '#3a3d42';
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e35b16';
    ctx.fillRect(-5, -R - 10, 10, 20); // top marker shows wheel angle
    ctx.restore();

    // HUD
    const spd = at(d.spd, f);
    const rpm = at(d.rpm, f);
    const brk = at(d.brk, f);
    const thr = at(d.thr, f);
    const seg = r.segs.find((s) => f >= s.a && f <= s.b);
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.beginPath();
    ctx.roundRect(20, 20, 300, 160, 14);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.font = 'bold 64px system-ui';
    ctx.fillText(Math.round(spd), 36, 88);
    ctx.font = '18px system-ui';
    ctx.fillText('km/h', 36 + ctx.measureText('0').width * 0 + 125, 88);
    ctx.font = '16px system-ui';
    ctx.fillText(`${Math.round(rpm).toLocaleString()} rpm`, 36, 116);
    // rpm bar
    const rpmMax = r.rpm.max || 14000;
    ctx.fillStyle = 'rgba(255,255,255,.2)';
    ctx.fillRect(36, 126, 268, 8);
    ctx.fillStyle = rpm > rpmMax * 0.97 ? '#ec4647' : '#7fd1ff';
    ctx.fillRect(36, 126, 268 * Math.min(1, rpm / rpmMax), 8);
    ctx.fillStyle = '#fff';
    ctx.fillText(`${seg ? seg.name : ''} · ${Math.round(f)} m`, 36, 162);
    // pedals (inferred)
    const bar = (x, v, col, lbl) => {
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.beginPath();
      ctx.roundRect(x, H - 210, 44, 190, 10);
      ctx.fill();
      ctx.fillStyle = col;
      const hh = 150 * Math.min(1, v / 100);
      ctx.fillRect(x + 8, H - 48 - hh, 28, hh);
      ctx.fillStyle = '#fff';
      ctx.font = '13px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, x + 22, H - 28);
    };
    bar(W - 124, brk, '#ec4647', 'Brake');
    bar(W - 70, thr, '#3bb55a', 'Gas');
    ctx.font = '11px system-ui';
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.textAlign = 'right';
    ctx.fillText('inferred', W - 26, H - 214);
    // timer + gap
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.beginPath();
    ctx.roundRect(W / 2 - 150, 20, 300, ghostInfo ? 92 : 56, 14);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px system-ui';
    ctx.fillText(`${T.toFixed(2)} s`, W / 2, 60);
    if (ghostInfo) {
      const gp = ghostInfo.gap;
      ctx.font = 'bold 26px system-ui';
      ctx.fillStyle = gp > 0.005 ? '#ff7b6b' : gp < -0.005 ? '#5fe07a' : '#fff';
      ctx.fillText(`${gp >= 0 ? '+' : '−'}${Math.abs(gp).toFixed(2)} s vs ghost`, W / 2, 96);
      if (ghostInfo.ahead < -1.5) {
        ctx.font = '15px system-ui';
        ctx.fillStyle = '#fff';
        ctx.fillText(`ghost ${Math.round(-ghostInfo.ahead)} m behind`, W / 2, 132);
      }
    }

    drawMini(f, g != null && g !== n ? idxAt(g, T) : null);
    root.querySelector('.replay-time').textContent = `${T.toFixed(2)} / ${d.lapTime.toFixed(2)} s`;
    root.querySelector('.replay-scrub').value = Math.round((T / d.lapTime) * 1000);
  }

  // mini-map
  const mx0 = Math.min(...CX);
  const mx1 = Math.max(...CX);
  const my0 = Math.min(...CY);
  const my1 = Math.max(...CY);
  const ms = 200 / Math.max(mx1 - mx0, my1 - my0);
  const mpx = (x) => 20 + (x - mx0) * ms + (200 - (mx1 - mx0) * ms) / 2;
  const mpy = (y) => 220 - (y - my0) * ms - (200 - (my1 - my0) * ms) / 2;
  function drawMini(f, gf) {
    mctx.clearRect(0, 0, 240, 240);
    mctx.fillStyle = 'rgba(0,0,0,.5)';
    mctx.beginPath();
    mctx.roundRect(0, 0, 240, 240, 14);
    mctx.fill();
    mctx.strokeStyle = '#ddd';
    mctx.lineWidth = 5;
    mctx.lineJoin = 'round';
    mctx.beginPath();
    for (let i = 0; i <= L; i += 2) (i ? mctx.lineTo : mctx.moveTo).call(mctx, mpx(CX[i]), mpy(CY[i]));
    mctx.closePath();
    mctx.stroke();
    const dot = (fi, col, rad) => {
      const i = Math.min(L, Math.round(fi));
      mctx.fillStyle = col;
      mctx.strokeStyle = '#fff';
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.arc(mpx(CX[i]), mpy(CY[i]), rad, 0, Math.PI * 2);
      mctx.fill();
      mctx.stroke();
    };
    if (gf != null) dot(gf, '#257de0', 6);
    dot(f, '#f47230', 7);
  }

  function tick(ts) {
    if (!playing) return;
    if (last != null) T += ((ts - last) / 1000) * +q('speed').value;
    last = ts;
    const end = r.N[lap()].lapTime;
    if (T >= end) {
      if (q('loop').checked) T = 0;
      else {
        T = end;
        setPlaying(false);
      }
    }
    draw();
    if (playing) requestAnimationFrame(tick);
  }
  function setPlaying(p) {
    playing = p;
    last = null;
    q('play').textContent = p ? '❚❚ Pause' : '▶ Play';
    if (p) {
      if (T >= r.N[lap()].lapTime) T = 0;
      requestAnimationFrame(tick);
    }
  }
  q('play').onclick = () => setPlaying(!playing);
  root.querySelector('.replay-scrub').oninput = (e) => {
    T = (e.target.value / 1000) * r.N[lap()].lapTime;
    draw();
  };
  lapSel.onchange = () => {
    T = 0;
    draw();
  };
  ghostSel.onchange = draw;
  q('boards').onchange = draw;
  cv.addEventListener('click', () => setPlaying(!playing));
  draw();
  return { draw, stop: () => setPlaying(false), seek: (t) => { T = t; draw(); } };
}
