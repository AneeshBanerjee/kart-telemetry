// Small SVG chart helpers. No dependencies.

const NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function scale(d0, d1, r0, r1) {
  const f = (v) => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
  f.domain = [d0, d1];
  return f;
}

function niceTicks(lo, hi, count = 5) {
  const span = hi - lo;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || mag * 10;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

let tipEl;
function tip() {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'chart-tip';
    document.body.appendChild(tipEl);
  }
  return tipEl;
}
function showTip(html, evt) {
  const t = tip();
  t.innerHTML = html;
  t.style.display = 'block';
  const pad = 14;
  let x = evt.clientX + pad;
  let y = evt.clientY + pad;
  const r = t.getBoundingClientRect();
  if (x + r.width > window.innerWidth - 8) x = evt.clientX - r.width - pad;
  if (y + r.height > window.innerHeight - 8) y = evt.clientY - r.height - pad;
  t.style.left = x + 'px';
  t.style.top = y + 'px';
}
function hideTip() {
  if (tipEl) tipEl.style.display = 'none';
}

function frame(container, w, h, m) {
  container.innerHTML = '';
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, class: 'chart', role: 'img' }, container);
  return { svg, iw: w - m.l - m.r, ih: h - m.t - m.b, g: el('g', { transform: `translate(${m.l},${m.t})` }, svg) };
}

function axes(g, x, y, iw, ih, { xTicks, yTicks, xLabel, yLabel, xFmt = (v) => v, yFmt = (v) => v, grid = 'y' }) {
  const ag = el('g', { class: 'axis' }, g);
  for (const v of yTicks) {
    const yy = y(v);
    if (grid.includes('y')) el('line', { x1: 0, x2: iw, y1: yy, y2: yy, class: 'grid' }, ag);
    el('text', { x: -8, y: yy, 'text-anchor': 'end', 'dominant-baseline': 'middle' }, ag).textContent = yFmt(v);
  }
  for (const v of xTicks) {
    const xx = x(v);
    if (grid.includes('x')) el('line', { x1: xx, x2: xx, y1: 0, y2: ih, class: 'grid' }, ag);
    el('text', { x: xx, y: ih + 16, 'text-anchor': 'middle' }, ag).textContent = xFmt(v);
  }
  el('line', { x1: 0, x2: iw, y1: ih, y2: ih, class: 'baseline' }, ag);
  if (xLabel) el('text', { x: iw / 2, y: ih + 34, 'text-anchor': 'middle', class: 'axis-label' }, ag).textContent = xLabel;
  if (yLabel) el('text', { x: -ih / 2, y: -44, transform: 'rotate(-90)', 'text-anchor': 'middle', class: 'axis-label' }, ag).textContent = yLabel;
}

const pathD = (xs, ys) => xs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join('');

// 1. Lap times
export function lapTimesChart(container, r) {
  const m = { l: 56, r: 175, t: 16, b: 44 };
  const { svg, g, iw, ih } = frame(container, 760, 300, m);
  const laps = r.lapTimes.filter((l) => l.valid);
  const vals = laps.map((l) => l.time).concat([r.theoreticalBest]);
  if (r.alfanoTheoretical) vals.push(r.alfanoTheoretical);
  const lo = Math.min(...vals) - 0.25;
  const hi = Math.max(...vals) + 0.25;
  const x = scale(laps[0].lap - 0.5, laps[laps.length - 1].lap + 0.5, 0, iw);
  const y = scale(lo, hi, ih, 0);
  axes(g, x, y, iw, ih, { xTicks: laps.map((l) => l.lap), yTicks: niceTicks(lo, hi, 5), xLabel: 'Lap', yLabel: 'Lap time (s)', yFmt: (v) => v.toFixed(1) });
  const refs = [{ v: r.theoreticalBest, label: `Best of each corner ${r.theoreticalBest.toFixed(2)}`, cls: 'ref-accent' }];
  if (r.alfanoTheoretical) refs.push({ v: r.alfanoTheoretical, label: `Alfano theoretical ${r.alfanoTheoretical.toFixed(2)}`, cls: 'ref-muted' });
  refs.sort((a, b) => a.v - b.v);
  let lastY = -100;
  for (const ref of refs.reverse()) {
    const yy = y(ref.v);
    el('line', { x1: 0, x2: iw, y1: yy, y2: yy, class: ref.cls }, g);
    const ly = Math.max(yy, lastY + 14);
    el('text', { x: iw + 6, y: ly, 'dominant-baseline': 'middle', class: 'label' }, g).textContent = ref.label;
    lastY = ly;
  }
  el('path', { d: pathD(laps.map((l) => x(l.lap)), laps.map((l) => y(l.time))), class: 'line s1 soft' }, g);
  for (const l of laps) {
    const isBest = l.lap === r.best.lap;
    const c = el('circle', { cx: x(l.lap), cy: y(l.time), r: isBest ? 7 : 5, class: isBest ? 'dot s1' : 'dot s1 soft-dot' }, g);
    el('text', { x: x(l.lap), y: y(l.time) - 12, 'text-anchor': 'middle', class: 'label' }, g).textContent = l.time.toFixed(2);
    const hit = el('circle', { cx: x(l.lap), cy: y(l.time), r: 16, class: 'hit' }, g);
    hit.addEventListener('mousemove', (e) =>
      showTip(`<b>Lap ${l.lap}${isBest ? ' (best)' : ''}</b><br>${l.time.toFixed(2)} s<br>+${(l.time - r.best.time).toFixed(2)} s to best${l.partials.length ? '<br>' + l.partials.map((p, i) => `S${i + 1} ${p.toFixed(2)}`).join(' · ') : ''}`, e)
    );
    hit.addEventListener('mouseleave', hideTip);
    void c;
  }
  svg.setAttribute('aria-label', 'Lap times for each representative lap');
}

// Sequential orange ramp for time lost.
function lossColor(f) {
  const a = [253, 227, 211];
  const b = [184, 71, 15];
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * Math.max(0, Math.min(1, f))));
  return `rgb(${c.join(',')})`;
}

// 2. Track map coloured by time lost on the best lap.
export function trackMap(container, r) {
  const d = r.N[r.best.lap];
  const xs = d.x;
  const ys = d.y;
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const W = 620;
  const pad = 64;
  const s = (W - 2 * pad) / Math.max(maxX - minX, maxY - minY);
  const H = Math.round((maxY - minY) * s + 2 * pad);
  const w = Math.round((maxX - minX) * s + 2 * pad);
  container.innerHTML = '';
  const svg = el('svg', { viewBox: `0 0 ${w} ${H}`, class: 'chart map', role: 'img', 'aria-label': 'Track map coloured by time lost per corner' }, container);
  const px = (v) => pad + (v - minX) * s;
  const py = (v) => H - pad - (v - minY) * s;
  const maxLoss = Math.max(0.1, ...r.segs.map((q) => q.loss));
  el('path', { d: pathD(xs.map(px), ys.map(py)), class: 'map-outline' }, svg);
  for (const seg of r.segs) {
    const idx = [];
    for (let i = seg.a; i <= seg.b; i++) idx.push(i);
    const p = el('path', { d: pathD(idx.map((i) => px(xs[i])), idx.map((i) => py(ys[i]))), stroke: lossColor(seg.loss / maxLoss), class: 'map-seg' }, svg);
    p.addEventListener('mousemove', (e) =>
      showTip(`<b>${seg.name}</b><br>${seg.loss.toFixed(2)} s lost on lap ${r.best.lap}<br>Best: lap ${seg.bestLap}, ${seg.bestTime.toFixed(2)} s<br>${seg.a}–${seg.b} m`, e)
    );
    p.addEventListener('mouseleave', hideTip);
  }
  // corner labels on the outside of the turn
  for (const seg of r.segs.filter((q) => q.isCorner)) {
    const i = seg.apex;
    const j0 = Math.max(0, i - 4);
    const j1 = Math.min(xs.length - 1, i + 4);
    const dx = px(xs[j1]) - px(xs[j0]);
    const dy = py(ys[j1]) - py(ys[j0]);
    const len = Math.hypot(dx, dy) || 1;
    // normal pointing to the outside: sign of lateral g (positive = right turn in Alfano's convention)
    const sign = d.gx[i] > 0 ? -1 : 1;
    const nx = (-dy / len) * sign;
    const ny = (dx / len) * sign;
    const off = 22;
    const lx = px(xs[i]) + nx * off;
    const ly = py(ys[i]) + ny * off;
    const t = el('text', { x: lx, y: ly, 'text-anchor': 'middle', 'dominant-baseline': 'middle', class: seg.loss >= 0.05 ? 'label strong' : 'label' }, svg);
    t.textContent = seg.loss >= 0.03 ? `${seg.name} −${seg.loss.toFixed(2)}` : seg.name;
  }
  el('rect', { x: px(xs[0]) - 5, y: py(ys[0]) - 5, width: 10, height: 10, class: 'start-mark' }, svg);
  el('text', { x: px(xs[0]) + 10, y: py(ys[0]) - 10, class: 'label' }, svg).textContent = 'Timing line';
  // direction arrow
  const k = Math.min(15, xs.length - 1);
  el('path', { d: `M${px(xs[2])},${py(ys[2])}L${px(xs[k])},${py(ys[k])}`, class: 'arrow', 'marker-end': 'url(#arrowhead)' }, svg);
  const defs = el('defs', {}, svg);
  const mk = el('marker', { id: 'arrowhead', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' }, defs);
  el('path', { d: 'M0,0L10,5L0,10z', class: 'arrowhead' }, mk);
}

// 3. Speed trace + running gap, with crosshair.
export function speedTrace(container, r, compareLap) {
  const m = { l: 56, r: 20, t: 26, b: 20 };
  const W = 900;
  const { svg, g, iw } = frame(container, W, 470, m);
  const h1 = 280;
  const h2 = 120;
  const gap2 = 40;
  const best = r.N[r.best.lap];
  const cmp = compareLap === 'composite' ? null : r.N[compareLap];
  const series = [
    { name: 'Best of each corner', spd: r.composite.spd, t: r.composite.t, cls: 's-muted dashed' },
    cmp ? { name: `Lap ${compareLap}`, spd: cmp.spd, t: cmp.t, cls: 's2' } : null,
    { name: `Lap ${r.best.lap} (best)`, spd: best.spd, t: best.t, cls: 's1' },
  ].filter(Boolean);
  const x = scale(0, r.L, 0, iw);
  const all = series.flatMap((s) => s.spd);
  const lo = Math.floor(Math.min(...all) / 10) * 10 - 5;
  const hi = Math.ceil(Math.max(...all) / 10) * 10 + 5;
  const y = scale(lo, hi, h1, 0);
  const xt = niceTicks(0, r.L, 9);
  axes(g, x, y, iw, h1, { xTicks: xt, yTicks: niceTicks(lo, hi, 5), yLabel: 'Speed (km/h)', xFmt: () => '' });
  // sector 2 marker
  if (r.s2At) {
    el('line', { x1: x(r.s2At), x2: x(r.s2At), y1: 0, y2: h1 + gap2 + h2, class: 'sector-line' }, g);
    el('text', { x: x(r.s2At) + 4, y: 10, class: 'label muted' }, g).textContent = 'Sector 2';
  }
  for (const s of series) el('path', { d: pathD(r.grid.map(x), s.spd.map(y)), class: `line ${s.cls}` }, g);
  for (const seg of r.segs.filter((q) => q.isCorner)) {
    const v = Math.min(...series.map((s) => s.spd[seg.apex]));
    el('text', { x: x(seg.apex), y: y(v) + 16, 'text-anchor': 'middle', class: 'label' }, g).textContent = seg.name;
  }
  // gap chart: each lap minus composite
  const g2 = el('g', { transform: `translate(0,${h1 + gap2})` }, g);
  const gaps = series.slice(1).map((s) => ({ ...s, gap: s.t.map((t, i) => t - r.composite.t[i]) }));
  const gAll = gaps.flatMap((s) => s.gap).concat([0]);
  const glo = Math.min(...gAll);
  const ghi = Math.max(...gAll) * 1.1 + 0.02;
  const y2 = scale(glo, ghi, h2, 0);
  axes(g2, x, y2, iw, h2, { xTicks: xt, yTicks: niceTicks(glo, ghi, 3), xLabel: 'Distance from timing line (m)', yLabel: 'Gap (s)', yFmt: (v) => v.toFixed(2) });
  el('line', { x1: 0, x2: iw, y1: y2(0), y2: y2(0), class: 'zero' }, g2);
  for (const s of gaps) el('path', { d: pathD(r.grid.map(x), s.gap.map(y2)), class: `line ${s.cls}` }, g2);
  el('text', { x: 0, y: -8, class: 'label muted' }, g2).textContent = 'Time behind the best-of-each-corner lap (higher = slower)';

  // crosshair
  const cross = el('line', { y1: 0, y2: h1 + gap2 + h2, class: 'crosshair', visibility: 'hidden' }, g);
  const dots = series.map((s) => el('circle', { r: 4, class: `dot ${s.cls.split(' ')[0]}`, visibility: 'hidden' }, g));
  const overlay = el('rect', { x: 0, y: 0, width: iw, height: h1 + gap2 + h2, class: 'hit' }, g);
  overlay.addEventListener('mousemove', (e) => {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const loc = pt.matrixTransform(g.getScreenCTM().inverse());
    const i = Math.max(0, Math.min(r.L, Math.round(x.domain[0] + (loc.x / iw) * r.L)));
    cross.setAttribute('x1', x(i));
    cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', 'visible');
    series.forEach((s, k) => {
      dots[k].setAttribute('cx', x(i));
      dots[k].setAttribute('cy', y(s.spd[i]));
      dots[k].setAttribute('visibility', 'visible');
    });
    const seg = r.segs.find((q) => i >= q.a && i <= q.b);
    const rows = series
      .slice()
      .reverse()
      .map((s) => `<span class="sw ${s.cls.split(' ')[0]}"></span>${s.name}: ${s.spd[i].toFixed(1)} km/h${s.t !== r.composite.t ? `, ${(s.t[i] - r.composite.t[i] >= 0 ? '+' : '')}${(s.t[i] - r.composite.t[i]).toFixed(2)} s` : ''}`)
      .join('<br>');
    showTip(`<b>${i} m</b>${seg ? ' · ' + seg.name : ''}<br>${rows}`, e);
  });
  overlay.addEventListener('mouseleave', () => {
    cross.setAttribute('visibility', 'hidden');
    dots.forEach((d2) => d2.setAttribute('visibility', 'hidden'));
    hideTip();
  });
  return series.map((s) => ({ name: s.name, cls: s.cls }));
}

// 4. Minimum speed per corner, every lap.
export function minSpeedChart(container, r) {
  const corners = r.segs.filter((s) => s.isCorner);
  const m = { l: 56, r: 16, t: 16, b: 40 };
  const { svg, g, iw, ih } = frame(container, 760, 300, m);
  const vals = corners.flatMap((c) => r.valid.map((n) => c.perLap[n].minSpeed));
  const lo = Math.floor(Math.min(...vals) / 5) * 5 - 2;
  const hi = Math.ceil(Math.max(...vals) / 5) * 5 + 2;
  const band = iw / corners.length;
  const x = (i) => band * (i + 0.5);
  const y = scale(lo, hi, ih, 0);
  axes(g, (v) => v, y, iw, ih, { xTicks: [], yTicks: niceTicks(lo, hi, 5), yLabel: 'Minimum speed (km/h)', xFmt: () => '' });
  corners.forEach((c, i) => {
    el('text', { x: x(i), y: ih + 18, 'text-anchor': 'middle', class: 'axis-tick' }, g).textContent = c.name;
    el('line', { x1: x(i) - band * 0.3, x2: x(i) + band * 0.3, y1: y(c.bestMinSpeed), y2: y(c.bestMinSpeed), class: 'ref-accent solid' }, g);
    const others = r.valid.filter((n) => n !== r.best.lap);
    others.forEach((n, k) => {
      const jitter = others.length > 1 ? (k / (others.length - 1) - 0.5) * band * 0.36 : 0;
      const p = c.perLap[n];
      const dot = el('circle', { cx: x(i) + jitter, cy: y(p.minSpeed), r: 4.5, class: 'dot s1 soft-dot' }, g);
      dot.addEventListener('mousemove', (e) => showTip(`<b>${c.name}, lap ${n}</b><br>${p.minSpeed.toFixed(1)} km/h minimum`, e));
      dot.addEventListener('mouseleave', hideTip);
    });
    const p = c.perLap[r.best.lap];
    const bd = el('circle', { cx: x(i), cy: y(p.minSpeed), r: 6.5, class: 'dot s1' }, g);
    bd.addEventListener('mousemove', (e) => showTip(`<b>${c.name}, lap ${r.best.lap} (best)</b><br>${p.minSpeed.toFixed(1)} km/h minimum<br>Best of session ${c.bestMinSpeed.toFixed(1)} km/h`, e));
    bd.addEventListener('mouseleave', hideTip);
  });
  svg.setAttribute('aria-label', 'Minimum speed in each corner for every lap');
}

// ---------- Corner deep-dive ----------

function marker(parent, shape, cx, cy, cls) {
  if (shape === 'brake') return el('circle', { cx, cy, r: 5.5, class: `mk ${cls}` }, parent);
  if (shape === 'apex') return el('rect', { x: cx - 4.5, y: cy - 4.5, width: 9, height: 9, transform: `rotate(45 ${cx} ${cy})`, class: `mk ${cls}` }, parent);
  return el('path', { d: `M${cx},${cy - 6.5}L${cx + 6},${cy + 4.5}L${cx - 6},${cy + 4.5}Z`, class: `mk ${cls}` }, parent);
}

// Zoomed GPS line of one corner: every lap faint, two laps highlighted, with phase markers.
export function cornerLineMap(container, r, s, laps) {
  const D = (n) => (n === 'ideal' ? s.ideal.d : r.N[n]);
  const [w0, w1] = s.window;
  const idx = [];
  for (let i = w0; i <= w1; i++) idx.push(i);
  const all = r.valid.flatMap((n) => idx.map((i) => [r.N[n].x[i], r.N[n].y[i]]));
  const minX = Math.min(...all.map((p) => p[0]));
  const maxX = Math.max(...all.map((p) => p[0]));
  const minY = Math.min(...all.map((p) => p[1]));
  const maxY = Math.max(...all.map((p) => p[1]));
  const W = 520;
  const H = 440;
  const pad = 34;
  const sc = Math.min((W - 2 * pad) / (maxX - minX || 1), (H - 2 * pad) / (maxY - minY || 1));
  const ox = (W - (maxX - minX) * sc) / 2;
  const oy = (H - (maxY - minY) * sc) / 2;
  const px = (v) => ox + (v - minX) * sc;
  const py = (v) => H - oy - (v - minY) * sc;
  container.innerHTML = '';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart cmap', role: 'img', 'aria-label': `GPS line through ${s.name}` }, container);
  // driven band: all laps, faint and wide
  for (const n of r.valid) el('path', { d: pathD(idx.map((i) => px(r.N[n].x[i])), idx.map((i) => py(r.N[n].y[i]))), class: 'band' }, svg);
  for (const n of r.valid) el('path', { d: pathD(idx.map((i) => px(r.N[n].x[i])), idx.map((i) => py(r.N[n].y[i]))), class: 'faint' }, svg);
  const lineCls = ['s1', 's2'];
  laps.forEach((n, k) => {
    el('path', { d: pathD(idx.map((i) => px(D(n).x[i])), idx.map((i) => py(D(n).y[i]))), class: `line ${lineCls[k]}${n === 'ideal' ? ' ideal' : ''}` }, svg);
  });
  laps.forEach((n, k) => {
    const p = s.phases[n];
    const d = D(n);
    for (const [shape, i] of [['brake', p.brakeStart], ['apex', p.apexAt], ['power', p.accStart]]) {
      if (i == null) continue;
      marker(svg, shape, px(d.x[i]), py(d.y[i]), lineCls[k]);
    }
  });
  // direction arrow at the window start
  const d0 = r.N[r.best.lap];
  el('text', { x: px(d0.x[w0]), y: py(d0.y[w0]) - 10, 'text-anchor': 'middle', class: 'label muted' }, svg).textContent = 'in';
  el('text', { x: px(d0.x[w1]), y: py(d0.y[w1]) - 10, 'text-anchor': 'middle', class: 'label muted' }, svg).textContent = 'out';
  // scale bar: 10 m
  const sb = 10 * sc;
  el('line', { x1: W - pad - sb, x2: W - pad, y1: H - 14, y2: H - 14, class: 'scalebar' }, svg);
  el('text', { x: W - pad - sb / 2, y: H - 20, 'text-anchor': 'middle', class: 'label muted' }, svg).textContent = '10 m';
  const cursors = laps.map((_, k) => el('circle', { r: 5, class: `dot ${lineCls[k]}`, visibility: 'hidden' }, svg));
  return {
    cursor(i) {
      laps.forEach((n, k) => {
        if (i == null || i < w0 || i > w1) return cursors[k].setAttribute('visibility', 'hidden');
        cursors[k].setAttribute('cx', px(D(n).x[i]));
        cursors[k].setAttribute('cy', py(D(n).y[i]));
        cursors[k].setAttribute('visibility', 'visible');
      });
    },
  };
}

// Stacked speed / braking / throttle traces across one corner, shared crosshair.
export function cornerTraces(container, r, s, laps, target, onHover, name = (n) => `Lap ${n}`) {
  const D = (n) => (n === 'ideal' ? s.ideal.d : r.N[n]);
  const [w0, w1] = s.window;
  const grid = [];
  for (let i = w0; i <= w1; i++) grid.push(i);
  const m = { l: 56, r: 16, t: 14, b: 22 };
  const W = 640;
  const panels = [
    { key: 'spd', label: 'Speed (km/h)', h: 150 },
    { key: 'brk', label: 'Braking (inferred %)', h: 100 },
    { key: 'thr', label: 'Throttle (inferred %)', h: 100 },
  ];
  const gap = 30;
  const H = m.t + m.b + panels.reduce((a, p) => a + p.h, 0) + gap * (panels.length - 1) + 16;
  container.innerHTML = '';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `Speed, braking and throttle through ${s.name}` }, container);
  const g = el('g', { transform: `translate(${m.l},${m.t})` }, svg);
  const iw = W - m.l - m.r;
  const x = scale(w0, w1, 0, iw);
  const lineCls = ['s1', 's2'];
  const ys = [];
  let top = 0;
  panels.forEach((p, pi) => {
    const pg = el('g', { transform: `translate(0,${top})` }, g);
    let lo = 0;
    let hi = 100;
    if (p.key === 'spd') {
      const v = laps.flatMap((n) => grid.map((i) => D(n).spd[i]));
      lo = Math.floor(Math.min(...v) / 5) * 5 - 3;
      hi = Math.ceil(Math.max(...v) / 5) * 5 + 3;
    }
    const y = scale(lo, hi, p.h, 0);
    ys.push({ y, top });
    const last = pi === panels.length - 1;
    axes(pg, x, y, iw, p.h, {
      xTicks: niceTicks(w0, w1, 7),
      yTicks: p.key === 'spd' ? niceTicks(lo, hi, 4) : [0, 50, 100],
      xFmt: last ? (v) => v + ' m' : () => '',
      yFmt: (v) => (p.key === 'spd' ? v : v + '%'),
    });
    el('text', { x: 0, y: -4, class: 'label muted' }, pg).textContent = p.label;
    // phase shading for the selected lap: braking zone
    const pA = s.phases[laps[0]];
    if (p.key === 'brk' && pA.brakeStart != null) el('rect', { x: x(pA.brakeStart), y: 0, width: Math.max(1, x(pA.brakeEnd) - x(pA.brakeStart)), height: p.h, class: 'phase-brake' }, pg);
    if (p.key === 'thr' && target) {
      const pts = grid.map((i, k) => [x(i), target[k]]).filter((q) => q[1] != null);
      if (pts.length) el('path', { d: pathD(pts.map((q) => q[0]), pts.map((q) => y(q[1]))), class: 'line s-muted dashed' }, pg);
    }
    laps
      .slice()
      .reverse()
      .forEach((n) => {
        const k = laps.indexOf(n);
        el('path', { d: pathD(grid.map(x), grid.map((i) => y(D(n)[p.key][i]))), class: `line ${lineCls[k]}${n === 'ideal' ? ' ideal' : ''}` }, pg);
      });
    // markers
    laps.forEach((n, k) => {
      const ph = s.phases[n];
      const at = p.key === 'spd' ? [['brake', ph.brakeStart], ['apex', ph.apexAt], ['power', ph.accStart]] : p.key === 'brk' ? [['brake', ph.brakeStart]] : [['power', ph.accStart]];
      for (const [shape, i] of at) if (i != null && i >= w0 && i <= w1) marker(pg, shape, x(i), y(D(n)[p.key][i]), lineCls[k]);
    });
    top += p.h + gap;
  });
  const totalH = top - gap;
  const cross = el('line', { y1: 0, y2: totalH, class: 'crosshair', visibility: 'hidden' }, g);
  const overlay = el('rect', { x: 0, y: 0, width: iw, height: totalH, class: 'hit' }, g);
  overlay.addEventListener('mousemove', (e) => {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const loc = pt.matrixTransform(g.getScreenCTM().inverse());
    const i = Math.round(w0 + (loc.x / iw) * (w1 - w0));
    if (i < w0 || i > w1) return;
    cross.setAttribute('x1', x(i));
    cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', 'visible');
    onHover && onHover(i);
    const rows = laps
      .map((n, k) => `<span class="sw ${lineCls[k]}"></span>${name(n)}: ${D(n).spd[i].toFixed(1)} km/h · brake ${Math.round(D(n).brk[i])}% · throttle ${Math.round(D(n).thr[i])}% · ${(D(n).acc[i] >= 0 ? '+' : '') + D(n).acc[i].toFixed(2)} g`)
      .join('<br>');
    showTip(`<b>${i} m</b><br>${rows}`, e);
  });
  overlay.addEventListener('mouseleave', () => {
    cross.setAttribute('visibility', 'hidden');
    onHover && onHover(null);
    hideTip();
  });
}

// ---------- Generic helpers for the extra analyses ----------

// Line chart over a numeric x. series: [{ name, xs, ys, cls }]
export function lineChart(container, { series, xLabel, yLabel, xFmt = (v) => v, yFmt = (v) => v, hLines = [], vMarks = [], height = 260, width = 760, tip, xTicks, dots = false }) {
  const m = { l: 60, r: 40, t: 18, b: 44 };
  const { svg, g, iw, ih } = frame(container, width, height, m);
  const allX = series.flatMap((s) => s.xs);
  const allY = series.flatMap((s) => s.ys).concat(hLines.map((h) => h.v)).filter(Number.isFinite);
  let x0 = Math.min(...allX);
  let x1 = Math.max(...allX);
  if (x0 === x1) {
    x0 -= 0.5;
    x1 += 0.5;
  }
  let y0 = Math.min(...allY);
  let y1 = Math.max(...allY);
  const pad = (y1 - y0) * 0.08 || 1;
  y0 -= pad;
  y1 += pad;
  const x = scale(x0, x1, 0, iw);
  const y = scale(y0, y1, ih, 0);
  axes(g, x, y, iw, ih, { xTicks: xTicks || niceTicks(x0, x1, 8), yTicks: niceTicks(y0, y1, 5), xLabel, yLabel, xFmt, yFmt });
  const placed = [];
  for (const h of [...hLines].sort((p, q) => q.v - p.v)) {
    el('line', { x1: 0, x2: iw, y1: y(h.v), y2: y(h.v), class: h.cls || 'ref-muted' }, g);
    if (!h.label) continue;
    let ly = y(h.v) - 5;
    if (placed.some((py) => Math.abs(py - ly) < 13)) ly = y(h.v) + 14;
    placed.push(ly);
    el('text', { x: iw - 4, y: ly, 'text-anchor': 'end', class: 'label muted' }, g).textContent = h.label;
  }
  for (const v of vMarks) el('text', { x: x(v.x), y: ih - 6, 'text-anchor': 'middle', class: 'label' }, g).textContent = v.label;
  for (const s of series) {
    const pts = s.xs.map((xv, i) => [xv, s.ys[i]]).filter((p) => Number.isFinite(p[1]));
    el('path', { d: pathD(pts.map((p) => x(p[0])), pts.map((p) => y(p[1]))), class: `line ${s.cls}` }, g);
    if (dots) for (const p of pts) el('circle', { cx: x(p[0]), cy: y(p[1]), r: 4.5, class: `dot ${s.cls.split(' ')[0]}` }, g);
  }
  if (tip) {
    const cross = el('line', { y1: 0, y2: ih, class: 'crosshair', visibility: 'hidden' }, g);
    const overlay = el('rect', { x: 0, y: 0, width: iw, height: ih, class: 'hit' }, g);
    overlay.addEventListener('mousemove', (e) => {
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const loc = pt.matrixTransform(g.getScreenCTM().inverse());
      const xv = x0 + (loc.x / iw) * (x1 - x0);
      const s0 = series[0];
      let k = 0;
      for (let i = 0; i < s0.xs.length; i++) if (Math.abs(s0.xs[i] - xv) < Math.abs(s0.xs[k] - xv)) k = i;
      cross.setAttribute('x1', x(s0.xs[k]));
      cross.setAttribute('x2', x(s0.xs[k]));
      cross.setAttribute('visibility', 'visible');
      showTip(tip(k), e);
    });
    overlay.addEventListener('mouseleave', () => {
      cross.setAttribute('visibility', 'hidden');
      hideTip();
    });
  }
  return svg;
}

// Rows of dots: one row per item, x = value (e.g. deviation from that corner's median).
export function spreadChart(container, rows, { unit, xLabel, highlight }) {
  const rowH = 30;
  const m = { l: 60, r: 70, t: 10, b: 44 };
  const H = m.t + m.b + rows.length * rowH;
  const { g, iw } = frame(container, 760, H, m);
  const vals = rows.flatMap((r) => r.points.map((p) => p.v));
  const ext = Math.max(1, ...vals.map(Math.abs)) * 1.1;
  const x = scale(-ext, ext, 0, iw);
  const ih = rows.length * rowH;
  for (const t of niceTicks(-ext, ext, 8)) {
    el('line', { x1: x(t), x2: x(t), y1: 0, y2: ih, class: t === 0 ? 'zero' : 'grid' }, g);
    el('text', { x: x(t), y: ih + 16, 'text-anchor': 'middle' }, g).textContent = (t > 0 ? '+' : '') + t;
  }
  el('text', { x: iw / 2, y: ih + 34, 'text-anchor': 'middle', class: 'axis-label' }, g).textContent = xLabel;
  rows.forEach((r, k) => {
    const cy = k * rowH + rowH / 2;
    el('text', { x: -10, y: cy, 'text-anchor': 'end', 'dominant-baseline': 'middle', class: 'axis-tick' }, g).textContent = r.name;
    el('text', { x: iw + 8, y: cy, 'dominant-baseline': 'middle', class: 'label' }, g).textContent = r.sd != null ? `±${r.sd.toFixed(1)} ${unit}` : 'n/a';
    if (r.points.length > 1) {
      const lo = Math.min(...r.points.map((p) => p.v));
      const hi = Math.max(...r.points.map((p) => p.v));
      el('line', { x1: x(lo), x2: x(hi), y1: cy, y2: cy, class: 'range' }, g);
    }
    for (const p of [...r.points].sort((p1, p2) => (p1.lap === highlight) - (p2.lap === highlight))) {
      const isH = p.lap === highlight;
      const c = el('circle', { cx: x(p.v), cy, r: isH ? 6.5 : 4.5, class: isH ? 'dot s1' : 'dot s1 soft-dot' }, g);
      c.addEventListener('mousemove', (e) => showTip(`<b>${r.name}, lap ${p.lap}</b><br>${p.label}`, e));
      c.addEventListener('mouseleave', hideTip);
    }
  });
}

// Friction circle: lateral g (x) against longitudinal g (y, braking up).
export function frictionCircle(container, f, highlightLap, maxG = 2) {
  const S = 440;
  const pad = 40;
  container.innerHTML = '';
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'chart fc', role: 'img', 'aria-label': 'Friction circle: lateral against longitudinal g' }, container);
  const c = S / 2;
  const k = (S / 2 - pad) / maxG;
  for (let r = 0.5; r <= maxG + 1e-9; r += 0.5) {
    el('circle', { cx: c, cy: c, r: r * k, class: 'grid-circle' }, svg);
    el('text', { x: c + 4, y: c - r * k - 3, class: 'label muted' }, svg).textContent = `${r} g`;
  }
  el('line', { x1: pad, x2: S - pad, y1: c, y2: c, class: 'grid' }, svg);
  el('line', { y1: pad, y2: S - pad, x1: c, x2: c, class: 'grid' }, svg);
  el('text', { x: c, y: 16, 'text-anchor': 'middle', class: 'label' }, svg).textContent = 'Braking';
  el('text', { x: c, y: S - 8, 'text-anchor': 'middle', class: 'label' }, svg).textContent = 'Accelerating';
  el('text', { x: pad - 6, y: c - 8, 'text-anchor': 'start', class: 'label' }, svg).textContent = 'Left';
  el('text', { x: S - pad + 6, y: c - 8, 'text-anchor': 'end', class: 'label' }, svg).textContent = 'Right';
  const P = (lat, lon) => [c + lat * k, c - lon * k];
  for (const p of f.pts) if (p.lap !== highlightLap) {
    const [x, y] = P(p.lat, p.lon);
    el('circle', { cx: x, cy: y, r: 1.6, class: 'fc-pt' }, svg);
  }
  for (const p of f.pts) if (p.lap === highlightLap) {
    const [x, y] = P(p.lat, p.lon);
    el('circle', { cx: x, cy: y, r: 2.2, class: 'fc-pt hi' }, svg);
  }
  const env = f.envelope.filter((e) => e.r > 0);
  if (env.length > 3) {
    const pts = env.map((e) => P(Math.cos(e.angle) * e.r, Math.sin(e.angle) * e.r));
    el('path', { d: pathD(pts.map((p) => p[0]), pts.map((p) => p[1])) + 'Z', class: 'fc-env' }, svg);
  }
}
