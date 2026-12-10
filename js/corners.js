// Corner deep-dive: inferred braking and throttle, phases and line offsets.
//
// The Alfano 6 has no brake-pressure or throttle-position sensor, so both are
// inferred: braking from longitudinal deceleration (accelerometer + change in
// GPS speed), throttle from how hard the kart is accelerating compared with the
// hardest acceleration seen at that speed anywhere in the session.

const G = 9.81;
const BRAKE_G = 0.3; // deceleration above this counts as braking (rolling drag alone is ~0.1-0.15 g)
const ACC_G = 0.04; // acceleration above this counts as being back on the power

function smooth(a, w) {
  const h = Math.floor(w / 2);
  const out = new Array(a.length);
  for (let i = 0; i < a.length; i++) {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - h); j <= Math.min(a.length - 1, i + h); j++) {
      if (Number.isFinite(a[j])) {
        s += a[j];
        n++;
      }
    }
    out[i] = n ? s / n : 0;
  }
  return out;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Longitudinal acceleration in g on the 1 m grid (+ = accelerating).
function longAccel(d) {
  const n = d.spd.length;
  const k = 3;
  const fromSpeed = new Array(n);
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - k);
    const i1 = Math.min(n - 1, i + k);
    const dt = d.t[i1] - d.t[i0];
    fromSpeed[i] = dt > 0 ? (d.spd[i1] - d.spd[i0]) / 3.6 / dt / G : 0;
  }
  const fromAcc = d.gy.map((v) => (Number.isFinite(v) ? -v : NaN));
  const hasAcc = fromAcc.some((v) => Number.isFinite(v) && v !== 0);
  const comb = fromSpeed.map((v, i) => (hasAcc && Number.isFinite(fromAcc[i]) ? 0.5 * v + 0.5 * fromAcc[i] : v));
  return smooth(comb, 5);
}

// Hardest acceleration seen per 4 km/h speed bin: our stand-in for "full throttle".
function accelEnvelope(N, laps) {
  const bins = {};
  for (const n of laps) {
    const d = N[n];
    for (let i = 0; i < d.acc.length; i++) {
      if (d.acc[i] <= 0 || Math.abs(d.gx[i]) > 0.8) continue;
      const b = Math.floor(d.spd[i] / 4);
      (bins[b] ||= []).push(d.acc[i]);
    }
  }
  const env = {};
  for (const [b, v] of Object.entries(bins)) {
    v.sort((x, y) => x - y);
    env[b] = v[Math.floor(v.length * 0.95)] || v[v.length - 1];
  }
  // Fill and make sure the envelope never increases with speed (power-limited karts accelerate less as they go faster).
  const keys = Object.keys(env).map(Number).sort((a, b) => a - b);
  const maxB = keys[keys.length - 1] || 0;
  const out = new Array(maxB + 2);
  let last = keys.length ? env[keys[0]] : 0.3;
  for (let b = 0; b <= maxB + 1; b++) {
    if (env[b] != null) last = env[b];
    out[b] = last;
  }
  for (let b = out.length - 2; b >= 0; b--) out[b] = Math.max(out[b], out[b + 1] * 0.98);
  return (spd) => Math.max(0.05, out[clamp(Math.floor(spd / 4), 0, out.length - 1)]);
}

export function addCornerDetail(r) {
  const laps = r.valid;
  for (const n of laps) r.N[n].acc = longAccel(r.N[n]);
  const env = accelEnvelope(r.N, laps);
  let peakDecel = 0.5;
  for (const n of laps) for (const a of r.N[n].acc) peakDecel = Math.max(peakDecel, -a);
  for (const n of laps) {
    const d = r.N[n];
    d.brk = d.acc.map((a) => clamp((-a - 0.12) / (peakDecel - 0.12), 0, 1) * 100);
    // Hard cornering leaves less grip and power for acceleration, so the full-throttle reference is lowered with lateral load.
    const lat = (i) => (Number.isFinite(d.gx[i]) ? Math.abs(d.gx[i]) : 0);
    d.thr = d.acc.map((a, i) => (a > 0 ? clamp(a / (env(d.spd[i]) * (1 - 0.3 * clamp(lat(i) - 0.8, 0, 1.2))), 0, 1) * 100 : 0));
    // Mid-corner, cornering load eats into acceleration: anything clearly accelerating while turning counts as power on.
    d.thr = smooth(d.thr, 3);
  }
  r.inference = { peakDecel, brakeG: BRAKE_G, accG: ACC_G };

  const L = r.L;
  for (const s of r.segs) {
    if (!s.isCorner) continue;
    s.phases = {};
    const winA = Math.max(0, s.a - 30);
    const winB = Math.min(L, s.b + 30);
    s.window = [winA, winB];
    const ref = r.N[r.best.lap];
    // Turn direction from lateral g at the apex of the best lap: + = right-hander in Alfano's convention.
    s.turn = ref.gx[s.apex] > 0 ? 'right' : 'left';
    for (const n of laps) s.phases[n] = phases(r.N[n], s, L);
    // Line offset of every lap relative to the best lap, positive = towards the inside of the turn.
    for (const n of laps) {
      const p = s.phases[n];
      p.offApex = lineOffset(ref, r.N[n], p.apexAt, s.turn);
      p.offEntry = lineOffset(ref, r.N[n], p.brakeStart ?? Math.max(s.a, s.apex - 30), s.turn);
      p.offExit = lineOffset(ref, r.N[n], Math.min(L, p.apexAt + 30), s.turn);
    }
    buildIdeal(r, s, laps, ref);
  }
}

// "Ideal" pass of a corner, stitched from the driver's own laps: the quickest
// entry (braking zone start to the slowest point) joined to the quickest exit
// (slowest point to the next braking zone). Not a physics optimum: it is the
// best the driver has already done in each half of the corner.
const CH = ['spd', 'rpm', 'gx', 'gy', 'x', 'y', 'acc', 'brk', 'thr'];
function buildIdeal(r, s, laps, ref) {
  const L = r.L;
  const j = s.apex;
  const tSeg = (n, a, b) => r.N[n].t[b] - r.N[n].t[a];
  const pick = (a, b) => laps.reduce((x, y) => (tSeg(y, a, b) < tSeg(x, a, b) ? y : x));
  const entryLap = pick(s.a, j);
  const exitLap = pick(j, s.b);
  const E = r.N[entryLap];
  const X = r.N[exitLap];
  const d = { t: new Array(L + 1) };
  for (const c of CH) d[c] = new Array(L + 1);
  const blend = 6; // metres either side of the join
  for (let i = 0; i <= L; i++) {
    const w = clamp((i - (j - blend)) / (2 * blend), 0, 1); // 0 = entry lap, 1 = exit lap
    for (const c of CH) d[c][i] = E[c][i] * (1 - w) + X[c][i] * w;
  }
  // time: entry lap up to the apex, then the exit lap's time offset to continue from there
  const off = E.t[j] - X.t[j];
  for (let i = 0; i <= L; i++) d.t[i] = i <= j ? E.t[i] : X.t[i] + off;
  const p = phases(d, s, L);
  p.time = tSeg(entryLap, s.a, j) + tSeg(exitLap, j, s.b);
  p.offApex = lineOffset(ref, d, p.apexAt, s.turn);
  p.offEntry = lineOffset(ref, d, p.brakeStart ?? Math.max(s.a, s.apex - 30), s.turn);
  p.offExit = lineOffset(ref, d, Math.min(L, p.apexAt + 30), s.turn);
  s.phases.ideal = p;
  s.ideal = { d, entryLap, exitLap, time: p.time };
}

function phases(d, s, L) {
  const lo = Math.max(0, s.a - 25);
  const apexLo = Math.max(s.a, s.apex - 40);
  const apexHi = Math.min(s.b, s.apex + 40);
  let apexAt = apexLo;
  for (let i = apexLo; i <= apexHi; i++) if (d.spd[i] < d.spd[apexAt]) apexAt = i;
  // Braking: first stretch of >= 4 m above the threshold between the braking-zone start and the apex.
  let brakeStart = null;
  for (let i = lo; i <= apexAt; i++) {
    let ok = true;
    for (let j = i; j < Math.min(i + 4, d.acc.length); j++) if (-d.acc[j] < BRAKE_G) ok = false;
    if (ok) {
      brakeStart = i;
      break;
    }
  }
  let brakeEnd = null;
  let peakDecel = 0;
  if (brakeStart != null) {
    for (let i = brakeStart; i <= Math.min(apexAt + 10, L); i++) {
      if (-d.acc[i] >= BRAKE_G) brakeEnd = i;
      peakDecel = Math.max(peakDecel, -d.acc[i]);
    }
  }
  // Back on the power: first point after the braking (or the apex) with sustained acceleration.
  const from = brakeEnd != null ? Math.max(brakeEnd, apexAt - 8) : apexAt - 8;
  let accStart = null;
  for (let i = Math.max(lo, from); i <= Math.min(L - 4, s.b + 20); i++) {
    let ok = true;
    for (let j = i; j < i + 4; j++) if (d.acc[j] < ACC_G) ok = false;
    if (ok) {
      accStart = i;
      break;
    }
  }
  // Full power: inferred throttle above 80 %.
  let fullAt = null;
  if (accStart != null) {
    for (let i = accStart; i <= Math.min(L, s.b + 40); i++) {
      if (d.thr[i] >= 80) {
        fullAt = i;
        break;
      }
    }
  }
  // Hesitations: drops of 15 points or more in inferred throttle between power-on and full power.
  let hesitations = 0;
  if (accStart != null) {
    const end = fullAt ?? Math.min(L, s.b);
    let peak = d.thr[accStart];
    let inDip = false;
    for (let i = accStart; i <= end; i++) {
      peak = Math.max(peak, d.thr[i]);
      if (!inDip && peak - d.thr[i] >= 15) {
        hesitations++;
        inDip = true;
      }
      if (inDip && d.thr[i] >= peak - 3) inDip = false;
    }
  }
  const t = (i) => (i == null ? null : d.t[i]);
  return {
    apexAt,
    minSpeed: d.spd[apexAt],
    brakeStart,
    brakeEnd,
    brakeDist: brakeStart != null ? brakeEnd - brakeStart : 0,
    brakeTime: brakeStart != null ? t(brakeEnd) - t(brakeStart) : 0,
    brakeBeforeApex: brakeStart != null ? apexAt - brakeStart : null,
    peakDecel,
    speedAtBrake: brakeStart != null ? d.spd[brakeStart] : null,
    coastTime: brakeEnd != null && accStart != null ? Math.max(0, t(accStart) - t(brakeEnd)) : null,
    accStart,
    fullAt,
    toFullTime: accStart != null && fullAt != null ? t(fullAt) - t(accStart) : null,
    hesitations,
    exitSpeed: d.spd[Math.min(L, apexAt + 40)],
    time: d.t[s.b] - d.t[s.a],
  };
}

function lineOffset(ref, d, i, turn) {
  const k = 3;
  const i0 = Math.max(0, i - k);
  const i1 = Math.min(ref.x.length - 1, i + k);
  const tx = ref.x[i1] - ref.x[i0];
  const ty = ref.y[i1] - ref.y[i0];
  const len = Math.hypot(tx, ty) || 1;
  // Nearest point of lap d to the reference point (search a few metres either side).
  let best = Infinity;
  let bx = 0;
  let by = 0;
  for (let j = Math.max(0, i - 15); j <= Math.min(d.x.length - 1, i + 15); j++) {
    const dd = Math.hypot(d.x[j] - ref.x[i], d.y[j] - ref.y[i]);
    if (dd < best) {
      best = dd;
      bx = d.x[j] - ref.x[i];
      by = d.y[j] - ref.y[i];
    }
  }
  const cross = (tx * by - ty * bx) / len; // + = left of the reference direction
  return turn === 'right' ? -cross : cross;
}

// Smooth throttle target: a single eased ramp from the reference lap's power-on point to full power.
export function smoothThrottle(refPhase, length, grid0, refThr) {
  const out = new Array(length).fill(null);
  if (refPhase.accStart == null) return out;
  const a = refPhase.accStart;
  const b = refPhase.fullAt ?? Math.min(a + 40, grid0 + length - 1);
  const start = clamp(refThr[a] ?? 20, 10, 60);
  for (let i = 0; i < length; i++) {
    const g = grid0 + i;
    if (g < a) out[i] = null;
    else if (g >= b) out[i] = 100;
    else {
      const f = (g - a) / Math.max(1, b - a);
      out[i] = start + (100 - start) * (0.5 - 0.5 * Math.cos(Math.PI * f));
    }
  }
  return out;
}

const f0 = (v) => Math.round(v);
const f1 = (v) => v.toFixed(1);
const f2 = (v) => v.toFixed(2);

// Plain-language comparison of lap A (yours) against lap B (reference) in one corner.
export function cornerInsights(s, A, B, lapA, lapB) {
  const out = [];
  const a = s.phases[A];
  const b = s.phases[B];
  const dt = a.time - b.time;
  out.push({
    kind: dt > 0.02 ? 'loss' : dt < -0.02 ? 'gain' : 'even',
    text: dt > 0.02 ? `${lapA} is ${f2(dt)} s slower than ${lapB} through ${s.name}.` : dt < -0.02 ? `${lapA} is ${f2(-dt)} s quicker than ${lapB} through ${s.name}.` : `${lapA} and ${lapB} are within 0.02 s through ${s.name}.`,
  });
  if (a.brakeStart != null && b.brakeStart != null) {
    const d = b.brakeStart - a.brakeStart; // + = A braked earlier
    if (d >= 4) {
      out.push({ kind: 'brake', text: `Braking too early: ${lapA} started braking ${f0(d)} m before ${lapB} (at ${a.brakeStart} m vs ${b.brakeStart} m from the timing line, ${f0(a.brakeBeforeApex)} m vs ${f0(b.brakeBeforeApex)} m before the slowest point).` });
    } else if (d <= -4) {
      const over = b.minSpeed - a.minSpeed;
      out.push({
        kind: 'brake',
        text: over >= 1 ? `Braking too late: ${lapA} braked ${f0(-d)} m later than ${lapB} but then over-slowed, reaching ${f1(a.minSpeed)} km/h at the apex against ${f1(b.minSpeed)} km/h.` : `${lapA} braked ${f0(-d)} m later than ${lapB} and still carried similar apex speed: that later marker works.`,
      });
    } else {
      out.push({ kind: 'brake', text: `Both laps started braking at about the same place (${a.brakeStart} m vs ${b.brakeStart} m).` });
    }
    const dd = a.brakeTime - b.brakeTime;
    if (Math.abs(dd) >= 0.1) {
      out.push({
        kind: 'brake',
        text: `${lapA} held the brakes for ${f2(a.brakeTime)} s over ${f0(a.brakeDist)} m; ${lapB} for ${f2(b.brakeTime)} s over ${f0(b.brakeDist)} m.${dd > 0 && b.peakDecel > a.peakDecel + 0.05 ? ` ${lapB} braked harder (${f2(b.peakDecel)} g vs ${f2(a.peakDecel)} g) for a shorter time: a firmer, shorter brake.` : dd > 0 ? ' Release the brake earlier and let the kart roll into the apex.' : ''}`,
      });
    }
  } else if (a.brakeStart == null && b.brakeStart != null) {
    out.push({ kind: 'brake', text: `${lapA} shows no clear braking here (only a lift), while ${lapB} braked from ${b.brakeStart} m.` });
  } else if (a.brakeStart != null && b.brakeStart == null) {
    out.push({ kind: 'brake', text: `${lapA} braked here (from ${a.brakeStart} m, ${f2(a.brakeTime)} s) but ${lapB} only lifted. Try a lift instead of the brake.` });
  }
  const dMin = b.minSpeed - a.minSpeed;
  if (Math.abs(dMin) >= 1) out.push({ kind: 'speed', text: `Minimum speed: ${f1(a.minSpeed)} km/h on ${lapA} vs ${f1(b.minSpeed)} km/h on ${lapB}.` });
  if (a.coastTime != null && b.coastTime != null && a.coastTime - b.coastTime >= 0.15)
    out.push({ kind: 'throttle', text: `${lapA} spent ${f2(a.coastTime)} s between releasing the brake and accelerating again, against ${f2(b.coastTime)} s on ${lapB}. Shorten that coasting phase by getting back to the power sooner.` });
  if (a.accStart != null && b.accStart != null) {
    const d = a.accStart - b.accStart;
    if (d >= 3) out.push({ kind: 'throttle', text: `${lapA} started accelerating ${f0(d)} m later than ${lapB} (${a.accStart} m vs ${b.accStart} m).` });
    else if (d <= -3) out.push({ kind: 'throttle', text: `${lapA} started accelerating ${f0(-d)} m earlier than ${lapB}.` });
  }
  if (a.hesitations > b.hesitations)
    out.push({ kind: 'throttle', text: `Throttle hesitation: acceleration dipped ${a.hesitations} time${a.hesitations > 1 ? 's' : ''} on the way to full power on ${lapA} (${b.hesitations} on ${lapB}). Aim for one smooth squeeze, like the dashed target.` });
  if (a.toFullTime != null && b.toFullTime != null && a.toFullTime - b.toFullTime >= 0.2)
    out.push({ kind: 'throttle', text: `${lapA} took ${f2(a.toFullTime)} s from power-on to full power, ${lapB} took ${f2(b.toFullTime)} s.` });
  const off = a.offApex - b.offApex;
  if (Math.abs(off) >= 1)
    out.push({ kind: 'line', text: `Line: at the apex ${lapA} was about ${f1(Math.abs(off))} m ${off > 0 ? 'tighter (further inside)' : 'wider (further outside)'} than ${lapB}${a.offExit - b.offExit <= -1 ? `, and ${f1(b.offExit - a.offExit)} m wider 30 m after it` : ''}. GPS is accurate to roughly a metre, so treat small differences with care.` });
  const dExit = b.exitSpeed - a.exitSpeed;
  if (dExit >= 1.5) out.push({ kind: 'speed', text: `Exit: ${lapB} was ${f1(dExit)} km/h faster 40 m after the apex, which carries down the next straight.` });
  return out;
}
