import { addCornerDetail } from './corners.js';

// Session analysis: lap times, corners found from the speed trace,
// best-of-corners theoretical lap, per-corner comparisons, consistency
// and plain-language recommendations.

const R_EARTH_LAT = 110574; // m per degree latitude
const R_EARTH_LON = 111320; // m per degree longitude at the equator

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const std = (a) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
const argMin = (a, lo = 0, hi = a.length - 1) => {
  let k = lo;
  for (let i = lo; i <= hi; i++) if (a[i] < a[k]) k = i;
  return k;
};
const argMax = (a, lo = 0, hi = a.length - 1) => {
  let k = lo;
  for (let i = lo; i <= hi; i++) if (a[i] > a[k]) k = i;
  return k;
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function smooth(a, w) {
  const out = new Array(a.length);
  const h = Math.floor(w / 2);
  for (let i = 0; i < a.length; i++) {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - h); j <= Math.min(a.length - 1, i + h); j++) {
      if (Number.isFinite(a[j])) {
        s += a[j];
        n++;
      }
    }
    out[i] = n ? s / n : NaN;
  }
  return out;
}

// Linear interpolation of ys at points xq, given increasing xs.
function interp(xq, xs, ys) {
  const out = new Array(xq.length);
  let j = 0;
  for (let i = 0; i < xq.length; i++) {
    const x = xq[i];
    while (j < xs.length - 2 && xs[j + 1] < x) j++;
    const x0 = xs[j];
    const x1 = xs[j + 1];
    const f = x1 > x0 ? clamp((x - x0) / (x1 - x0), 0, 1) : 0;
    out[i] = ys[j] + (ys[j + 1] - ys[j]) * f;
  }
  return out;
}

// Turn one lap's samples into x/y metres, distance and time.
function prepareLap(lap, lapTime, ref) {
  const s = lap.samples;
  const n = lap.n;
  const lat0 = ref.lat;
  const lon0 = ref.lon;
  const cosLat = Math.cos((lat0 * Math.PI) / 180);
  const x = s.lon.map((v) => (v - lon0) * cosLat * R_EARTH_LON);
  const y = s.lat.map((v) => (v - lat0) * R_EARTH_LAT);
  const dist = [0];
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
    // Guard against GPS jumps: a kart cannot cover more than speed*dt*1.5.
    const maxD = (Math.max(s.spd[i], s.spd[i - 1], 10) / 3.6) * 0.15;
    dist.push(dist[i - 1] + (Number.isFinite(d) ? Math.min(d, maxD) : 0));
  }
  const dt = lapTime ? lapTime / n : 0.1;
  const t = dist.map((_, i) => i * dt);
  return { ...s, x, y, dist, t, lapTime: lapTime || n * 0.1, n };
}

// Resample a prepared lap onto a common 1 m grid of length L.
function normalise(p, L, grid) {
  const end = p.dist[p.n - 1];
  const sd = p.dist.map((d) => (d / end) * L);
  // Make strictly increasing for interpolation.
  for (let i = 1; i < sd.length; i++) if (sd[i] <= sd[i - 1]) sd[i] = sd[i - 1] + 1e-6;
  const tExt = p.t.map((v) => v);
  // extend time to the full lap time at the finish line
  sd.push(L + 1e-3);
  tExt.push(p.lapTime);
  const ext = (a) => [...a, a[a.length - 1]];
  return {
    t: interp(grid, sd, tExt),
    spd: interp(grid, sd, ext(p.spd)),
    rpm: interp(grid, sd, ext(p.rpm)),
    gx: interp(grid, sd, ext(p.gx)),
    gy: interp(grid, sd, ext(p.gy)),
    x: interp(grid, sd, ext(p.x)),
    y: interp(grid, sd, ext(p.y)),
    sector: interp(grid, sd, ext(p.sector)),
    lapTime: p.lapTime,
    gpsLength: end,
  };
}

// Corners = clear local minima of the (smoothed) reference speed trace.
function findCorners(spd, { window = 12, prominence = 3 } = {}) {
  const sm = smooth(spd, 7);
  const n = sm.length;
  const cand = [];
  for (let i = window; i < n - window; i++) {
    let isMin = true;
    for (let j = i - window; j <= i + window; j++) {
      if (sm[j] < sm[i]) {
        isMin = false;
        break;
      }
    }
    if (!isMin) continue;
    // Prominence: how far speed rises on each side before dropping below this minimum again.
    let left = sm[i];
    for (let j = i - 1; j >= 0 && sm[j] >= sm[i]; j--) left = Math.max(left, sm[j]);
    let right = sm[i];
    for (let j = i + 1; j < n && sm[j] >= sm[i]; j++) right = Math.max(right, sm[j]);
    // The lap wraps round, so open-ended sides count as rising.
    const prom = Math.min(left, right) - sm[i];
    if (prom >= prominence) {
      if (cand.length && i - cand[cand.length - 1] < window) continue;
      cand.push(i);
    }
  }
  return cand;
}

// Segment bounds: speed peaks between consecutive corners (start of each braking zone).
function cornerBounds(spd, mins) {
  const sm = smooth(spd, 5);
  const L = sm.length - 1;
  const b = [0];
  b.push(argMax(sm, 0, mins[0]));
  for (let i = 0; i < mins.length - 1; i++) b.push(argMax(sm, mins[i], mins[i + 1]));
  b.push(L);
  // If the run from the line to the first braking zone is tiny, merge it.
  if (b[1] < 10) b.splice(1, 1);
  return b;
}

export function analyseSession(raw, opts = {}) {
  const warnings = [];
  const lapNums = Object.keys(raw.laps).map(Number).sort((a, b) => a - b);
  if (!lapNums.length) throw new Error('No LAP_n_*.csv files were found in the zip.');

  // Lap times: from the summary if present, else from sample counts.
  const summaryByLap = {};
  if (raw.summary) for (const l of raw.summary.laps) summaryByLap[l.lap] = l;
  const lapTimes = lapNums.map((n) => ({
    lap: n,
    time: summaryByLap[n]?.time || raw.laps[n].n * 0.1,
    fromSummary: !!summaryByLap[n],
    partials: summaryByLap[n]?.partials || [],
    maxRpm: summaryByLap[n]?.maxRpm,
    minRpm: summaryByLap[n]?.minRpm,
    maxSpeed: summaryByLap[n]?.maxSpeed,
    minSpeed: summaryByLap[n]?.minSpeed,
  }));
  if (raw.summary) {
    for (const l of lapTimes) if (!l.fromSummary) l.partial = true;
  } else {
    warnings.push('No session summary file was found, so lap times are estimated from the 10 Hz sample count.');
  }

  // Valid racing laps: complete, and within 107% of the best.
  const complete = lapTimes.filter((l) => !l.partial);
  const best0 = Math.min(...complete.map((l) => l.time));
  const cutoff = best0 * (opts.validPct || 1.07);
  for (const l of lapTimes) {
    l.valid = !l.partial && l.time <= cutoff;
    if (l.partial) l.reason = 'incomplete lap (not in the session summary)';
    else if (!l.valid) l.reason = `more than ${Math.round(((opts.validPct || 1.07) - 1) * 100)}% off the best lap (in/out lap, traffic or a spin)`;
  }
  const valid = lapTimes.filter((l) => l.valid);
  if (valid.length < 2) throw new Error('Need at least two complete laps within 7% of the best lap to compare.');
  const best = valid.reduce((a, b) => (b.time < a.time ? b : a));

  // Reference point for x/y: the timing line from the projection file, else the first sample of the best lap.
  const ref = raw.ref || { lat: raw.laps[best.lap].samples.lat[0], lon: raw.laps[best.lap].samples.lon[0] };

  const prepared = {};
  for (const l of valid) prepared[l.lap] = prepareLap(raw.laps[l.lap], l.time, ref);
  const gpsLengths = valid.map((l) => prepared[l.lap].dist[prepared[l.lap].n - 1]);
  const L = Math.round(median(gpsLengths));
  const grid = Array.from({ length: L + 1 }, (_, i) => i);
  const N = {};
  for (const l of valid) N[l.lap] = normalise(prepared[l.lap], L, grid);
  const refLap = N[best.lap];

  // Corners and segments from the best lap.
  const mins = findCorners(refLap.spd, opts.corner);
  if (!mins.length) throw new Error('Could not find any corners in the speed trace.');
  const bounds = cornerBounds(refLap.spd, mins);
  const segs = [];
  for (let i = 0; i < bounds.length - 1; i++) segs.push([bounds[i], bounds[i + 1]]);
  // Name segments: one that contains a corner minimum is that corner; otherwise a straight.
  let c = 0;
  const segInfo = segs.map(([a, b]) => {
    const inside = mins.filter((m) => m > a && m <= b);
    if (inside.length) {
      c++;
      return { name: `C${c}`, a, b, apex: inside[0], isCorner: true };
    }
    return { name: a === 0 ? 'Start straight' : 'Straight', a, b, apex: null, isCorner: false };
  });

  const segTime = (lapN, s) => N[lapN].t[s.b] - N[lapN].t[s.a];
  const lapsV = valid.map((l) => l.lap);
  const segTable = segInfo.map((s) => {
    const times = {};
    for (const n of lapsV) times[n] = segTime(n, s);
    const bestLapForSeg = lapsV.reduce((a, b) => (times[b] < times[a] ? b : a));
    return { ...s, times, bestTime: times[bestLapForSeg], bestLap: bestLapForSeg, std: std(lapsV.map((n) => times[n])) };
  });
  const theoreticalBest = segTable.reduce((s, r) => s + r.bestTime, 0);

  // Per-corner, per-lap detail.
  for (const s of segTable) {
    s.loss = s.times[best.lap] - s.bestTime;
    if (!s.isCorner) continue;
    s.perLap = {};
    for (const n of lapsV) {
      const d = N[n];
      const lo = Math.max(s.a, s.apex - 40);
      const hi = Math.min(s.b, s.apex + 40);
      const apexIdx = argMin(d.spd, lo, hi);
      const brakeIdx = argMax(d.spd, Math.max(0, s.a - 25), apexIdx);
      const exitIdx = Math.min(L, apexIdx + 40);
      let maxBrakeG = 0;
      let maxLatG = 0;
      for (let i = brakeIdx; i <= exitIdx; i++) {
        if (d.gy[i] > maxBrakeG) maxBrakeG = d.gy[i];
        if (Math.abs(d.gx[i]) > maxLatG) maxLatG = Math.abs(d.gx[i]);
      }
      s.perLap[n] = {
        minSpeed: d.spd[apexIdx],
        apexAt: apexIdx,
        brakeAt: brakeIdx,
        entrySpeed: d.spd[brakeIdx],
        exitSpeed: d.spd[exitIdx],
        minRpm: d.rpm[apexIdx],
        maxBrakeG,
        maxLatG,
        time: s.times[n],
      };
    }
    const ml = lapsV.map((n) => s.perLap[n].minSpeed);
    s.bestMinSpeed = Math.max(...ml);
    s.minSpeedStd = std(ml);
    s.brakeStd = std(lapsV.map((n) => s.perLap[n].brakeAt));
  }

  // Composite "best of every corner" trace (speed and time), stitched from the best segments.
  const composite = { spd: new Array(L + 1), t: new Array(L + 1) };
  let tOff = 0;
  for (const s of segTable) {
    const d = N[s.bestLap];
    for (let i = s.a; i <= s.b; i++) {
      composite.spd[i] = d.spd[i];
      composite.t[i] = tOff + (d.t[i] - d.t[s.a]);
    }
    tOff += s.bestTime;
  }

  // Alfano's own theoretical lap (best sector 1 + best sector 2), if exported.
  let alfanoTheoretical = null;
  if (raw.theoretical) {
    alfanoTheoretical = raw.theoretical.headerLapMs ? raw.theoretical.headerLapMs / 1000 : raw.theoretical.n * 0.1;
  }
  // Best partials
  const nPart = Math.max(0, ...valid.map((l) => l.partials.length));
  const sectors = [];
  for (let p = 0; p < nPart; p++) {
    const vals = valid.filter((l) => l.partials[p] > 0).map((l) => ({ lap: l.lap, t: l.partials[p] }));
    if (!vals.length) continue;
    const b = vals.reduce((a, c2) => (c2.t < a.t ? c2 : a));
    sectors.push({ name: `S${p + 1}`, best: b.t, bestLap: b.lap, onBestLap: best.partials[p], std: std(vals.map((v) => v.t)) });
  }
  // Where Alfano's sector 2 starts on the distance grid (first sample flagged 2 on the best lap).
  const s2At = refLap.sector.findIndex((v) => v >= 1.5);

  const times = valid.map((l) => l.time);
  const consistency = {
    mean: mean(times),
    std: std(times),
    spread: Math.max(...times) - Math.min(...times),
    within: valid.filter((l) => l.time <= best.time + 0.3).length,
  };

  // RPM summary across valid laps.
  let rpmMax = 0;
  let rpmMaxLap = null;
  let rpmMaxAt = 0;
  for (const n of lapsV) {
    const k = argMax(N[n].rpm);
    if (N[n].rpm[k] > rpmMax) {
      rpmMax = N[n].rpm[k];
      rpmMaxLap = n;
      rpmMaxAt = k;
    }
  }
  const rpmMinCorner = segTable
    .filter((s) => s.isCorner)
    .map((s) => ({ name: s.name, rpm: s.perLap[best.lap].minRpm }))
    .reduce((a, b) => (b.rpm < a.rpm ? b : a), { name: '', rpm: Infinity });

  const result = {
    meta: raw.summary?.meta || {},
    meteo: raw.meteo,
    raw,
    software: raw.software,
    fileNames: raw.fileNames,
    warnings,
    lapTimes,
    valid: lapsV,
    best,
    L,
    grid,
    N,
    segs: segTable,
    theoreticalBest,
    alfanoTheoretical,
    composite,
    sectors,
    s2At: s2At > 0 ? s2At : null,
    consistency,
    rpm: { max: rpmMax, maxLap: rpmMaxLap, maxAt: rpmMaxAt, minCorner: rpmMinCorner },
  };
  addCornerDetail(result);
  result.recommendations = recommend(result, opts);
  return result;
}

const f2 = (v) => v.toFixed(2);
const f1 = (v) => v.toFixed(1);
const f0 = (v) => Math.round(v).toString();

export function recommend(r, opts = {}) {
  const recs = [];
  const bl = r.best.lap;
  const gain = r.best.time - r.theoreticalBest;

  recs.push({
    kind: 'headline',
    title: `About ${f2(gain)} s is available by putting your best corners together`,
    body: `Your best lap was ${f2(r.best.time)} s (lap ${bl}). Taking your best time through every corner from different laps adds up to ${f2(r.theoreticalBest)} s. That time has already been driven, one corner at a time, so it is realistic, not a guess.`,
  });

  // Corners ranked by time lost on the best lap.
  const corners = r.segs.filter((s) => s.isCorner && s.loss >= 0.03).sort((a, b) => b.loss - a.loss);
  for (const s of corners.slice(0, 4)) {
    const me = s.perLap[bl];
    const ref = s.perLap[s.bestLap];
    const tips = [];
    const dBrake = ref.brakeAt - me.brakeAt; // + = reference brakes later
    const dMin = ref.minSpeed - me.minSpeed;
    const dExit = ref.exitSpeed - me.exitSpeed;
    const dEntry = ref.entrySpeed - me.entrySpeed;
    if (dBrake >= 3) tips.push(`brake about ${f0(dBrake)} m later (lap ${s.bestLap} started braking at ${f0(ref.brakeAt)} m, lap ${bl} at ${f0(me.brakeAt)} m)`);
    else if (dBrake <= -3 && dMin > 0.5) tips.push(`brake about ${f0(-dBrake)} m earlier and release the brake sooner, so the kart rolls more speed to the apex`);
    if (dMin >= 1) tips.push(`carry ${f1(dMin)} km/h more minimum speed (${f1(ref.minSpeed)} vs ${f1(me.minSpeed)} km/h)`);
    if (dExit >= 1.5) tips.push(`get back on the throttle earlier and straighten the exit: lap ${s.bestLap} was ${f1(dExit)} km/h faster 40 m after the apex`);
    if (dEntry >= 1.5 && dBrake < 3) tips.push(`arrive faster: lap ${s.bestLap} was ${f1(dEntry)} km/h quicker at the braking point, so the previous corner's exit matters here`);
    if (!tips.length) tips.push(`the difference is spread through the corner rather than in one spot; compare the speed traces for laps ${bl} and ${s.bestLap} below`);
    recs.push({
      kind: 'corner',
      corner: s.name,
      title: `${s.name}: ${f2(s.loss)} s lost on your best lap`,
      body: `Your fastest pass through ${s.name} was on lap ${s.bestLap}. To match it: ${tips.join('; ')}.`,
    });
  }

  // Consistency.
  const inc = r.segs.filter((s) => s.isCorner).sort((a, b) => b.std - a.std).slice(0, 2);
  if (inc.length) {
    recs.push({
      kind: 'consistency',
      title: `Most inconsistent corners: ${inc.map((s) => s.name).join(' and ')}`,
      body: inc
        .map((s) => `${s.name} varies by ±${f2(s.std)} s per lap, with minimum speed varying by ±${f1(s.minSpeedStd)} km/h and braking point by ±${f0(s.brakeStd)} m`)
        .join('. ') + '. Pick a fixed braking marker and turn-in point for these and repeat them every lap.',
    });
  }
  const c = r.consistency;
  recs.push({
    kind: 'consistency',
    title: `Lap-to-lap consistency: ±${f2(c.std)} s`,
    body: `Across ${r.valid.length} representative laps the average was ${f2(c.mean)} s with a ${f2(c.spread)} s spread, and ${c.within} laps were within 0.3 s of your best. ${c.std < 0.2 ? 'That is tight; the gains now are in specific corners.' : 'Bringing the slower laps closer to the best is worth as much as finding new pace.'}`,
  });

  // Warm-up.
  const first = r.lapTimes.find((l) => l.valid);
  if (first && first.lap === r.valid[0] && first.time - c.mean > 0.8) {
    recs.push({
      kind: 'setup',
      title: 'Slow first flying lap',
      body: `Lap ${first.lap} was ${f2(first.time - c.mean)} s slower than your average. If that is tyres coming up to temperature, use the out-lap to weave and brake hard to build heat, or check cold pressures.`,
    });
  }

  // Gearing, only if the engine's usable rev limit is known.
  const lim = parseFloat(opts.revLimit);
  if (lim > 0 && r.rpm.max > 0) {
    const pct = r.rpm.max / lim;
    if (pct >= 0.98) recs.push({ kind: 'setup', title: 'Revs are hitting the limit', body: `Peak ${f0(r.rpm.max)} rpm is ${f0(pct * 100)}% of your ${f0(lim)} rpm limit. If the engine runs out of revs before the braking point, try one tooth smaller on the rear sprocket.` });
    else if (pct < 0.93) recs.push({ kind: 'setup', title: 'Revs well short of the limit', body: `Peak ${f0(r.rpm.max)} rpm is only ${f0(pct * 100)}% of your ${f0(lim)} rpm limit. A tooth or two bigger on the rear sprocket may help acceleration out of the slow corners.` });
  }

  // Weather context.
  const w = r.meteo;
  if (w) {
    const wind = parseFloat(w['Average Wind Speed']);
    if (wind >= 20) recs.push({ kind: 'context', title: 'Windy session', body: `Average wind was ${w['Average Wind Speed']} with gusts of ${w['Wind Gusts'] || 'unknown'}. Straights into the wind lose top speed, so compare corner-by-corner rather than against sessions on calmer days.` });
  }
  return recs;
}
