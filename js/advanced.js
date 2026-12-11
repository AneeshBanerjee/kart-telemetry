// Further analyses: engine and gearing, temperatures, per-corner consistency,
// friction circle, theoretical-best comparison and session trends.
// All take the result of analyseSession (after addCornerDetail) and return plain data.

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const std = (a) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
const pct = (a, p) => {
  const s = a.filter(Number.isFinite).sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN;
};
// Least-squares slope of y against x.
function slope(xs, ys) {
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den ? num / den : 0;
}

// ---------- 1. Engine and gearing ----------
export function engineAnalysis(r, opts = {}) {
  const laps = r.valid;
  const hasRpm = laps.some((n) => r.N[n].rpm.some((v) => v > 0));
  if (!hasRpm) return { available: false };
  const corners = r.segs.filter((s) => s.isCorner);
  // RPM per km/h: with direct drive this is fixed by gearing and tyre size.
  const ratios = [];
  for (const n of laps) {
    const d = r.N[n];
    for (let i = 0; i < d.spd.length; i += 2) if (d.spd[i] > 30 && d.rpm[i] > 3000) ratios.push(d.rpm[i] / d.spd[i]);
  }
  const rpmPerKmh = pct(ratios, 0.5);
  const sessionMax = Math.max(...laps.map((n) => Math.max(...r.N[n].rpm.filter(Number.isFinite))));

  const cornerRpm = corners.map((s) => {
    const v = laps.map((n) => s.phases[n] && r.N[n].rpm[s.phases[n].apexAt]);
    return { name: s.name, best: r.N[r.best.lap].rpm[s.phases[r.best.lap].apexAt], min: Math.min(...v), max: Math.max(...v), mean: mean(v) };
  });

  // End of each straight = the speed peak just before each corner's braking zone.
  const straights = corners.map((s, k) => {
    const v = laps.map((n) => {
      const d = r.N[n];
      let best = 0;
      let at = s.a;
      for (let i = Math.max(0, s.a - 25); i <= s.apex; i++) if (d.rpm[i] > best) (best = d.rpm[i]), (at = i);
      return { rpm: best, at, spd: d.spd[at] };
    });
    const prev = k === 0 ? corners[corners.length - 1] : corners[k - 1];
    return { name: `Into ${s.name}`, from: prev.name, best: v[laps.indexOf(r.best.lap)], max: Math.max(...v.map((x) => x.rpm)), mean: mean(v.map((x) => x.rpm)) };
  });

  // Rev limiter: RPM held within 1.2% of the session maximum for at least 0.4 s, without rising further.
  const limit = parseFloat(opts.revLimit) > 0 ? parseFloat(opts.revLimit) : null;
  const ceiling = (limit || sessionMax) * (limit ? 0.985 : 0.988);
  const hits = [];
  for (const n of laps) {
    const d = r.N[n];
    let start = null;
    for (let i = 0; i <= d.rpm.length; i++) {
      const on = i < d.rpm.length && d.rpm[i] >= ceiling;
      if (on && start == null) start = i;
      if (!on && start != null) {
        const dur = d.t[i - 1] - d.t[start];
        if (dur >= 0.4) {
          const corner = corners.find((s) => s.a >= i - 30) || corners[0];
          hits.push({ lap: n, from: start, to: i - 1, dur, before: corner.name });
        }
        start = null;
      }
    }
  }
  const powerBand = parseFloat(opts.powerBand) > 0 ? parseFloat(opts.powerBand) : null;
  const lowest = cornerRpm.reduce((a, b) => (b.best < a.best ? b : a));
  const advice = [];
  if (hits.length) {
    const where = [...new Set(hits.map((h) => h.before))].join(', ');
    advice.push(`The engine sat on its ${limit ? 'rev limit' : 'highest revs'} for 0.4 s or more ${hits.length} time${hits.length > 1 ? 's' : ''} (before ${where}). Time spent there is wasted, so the gearing may be too short. One tooth fewer on the rear sprocket would drop peak revs by roughly ${Math.round(sessionMax / 80)} rpm on an 80-tooth rear.`);
  } else {
    advice.push(`No sign of the engine sitting on the limiter: revs never held at the top for 0.4 s or more${limit ? ` (peak ${Math.round(sessionMax)} rpm vs your ${limit} rpm limit)` : ` (peak ${Math.round(sessionMax)} rpm, ${straights.reduce((a, b) => (b.max > a.max ? b : a)).name.toLowerCase()})`}.`);
  }
  if (powerBand) {
    const below = cornerRpm.filter((c) => c.best < powerBand);
    if (below.length) advice.push(`${below.map((c) => c.name).join(', ')} drop below your ${powerBand} rpm power band on the best lap (lowest ${lowest.name} at ${Math.round(lowest.best)} rpm). The engine is slow to pull from there; one or two teeth more on the rear sprocket would help, if it doesn't put you on the limiter.`);
    else advice.push(`Every corner stays above your ${powerBand} rpm power band on the best lap.`);
  } else {
    advice.push(`The slowest corner is ${lowest.name} at about ${Math.round(lowest.best)} rpm. Add your engine's power-band start on the race details page to check whether corners drop out of the power band.`);
  }
  if (limit && !hits.length && sessionMax < limit * 0.93) advice.push(`Peak revs reach only ${Math.round((sessionMax / limit) * 100)}% of your rev limit, so there is room for shorter gearing (more rear teeth) to improve acceleration.`);
  return { available: true, rpmPerKmh, sessionMax, cornerRpm, straights, hits, advice, limit, powerBand };
}

// ---------- 2. Temperatures ----------
export function temperatureAnalysis(r) {
  const raw = r.raw;
  const lapNums = Object.keys(raw.laps).map(Number).sort((a, b) => a - b);
  const series = { t1: [], t2: [] };
  let tOff = 0;
  for (const n of lapNums) {
    const s = raw.laps[n].samples;
    const lt = r.lapTimes.find((l) => l.lap === n)?.time || raw.laps[n].n * 0.1;
    for (let i = 0; i < s.t1.length; i += 5) {
      if (s.t1[i] > 0) series.t1.push({ t: tOff + i * 0.1, v: s.t1[i], lap: n });
      if (s.t2[i] > 0) series.t2.push({ t: tOff + i * 0.1, v: s.t2[i], lap: n });
    }
    tOff += lt;
  }
  const summaryEgt = (raw.summary?.laps || []).some((l) => l.maxEgt > 0 || l.maxT1 > 0 || l.maxT2 > 0);
  const available = series.t1.length > 10 || series.t2.length > 10;
  const out = { available, series, summaryEgt, engineCounters: raw.engineCounters || [] };
  if (available) {
    // per-lap max temperature vs lap time
    const per = r.valid.map((n) => {
      const s = raw.laps[n].samples;
      return { lap: n, t1: Math.max(...s.t1.filter((v) => v > 0), NaN), t2: Math.max(...s.t2.filter((v) => v > 0), NaN), time: r.lapTimes.find((l) => l.lap === n).time };
    });
    out.perLap = per;
    for (const k of ['t1', 't2']) {
      const pts = per.filter((p) => Number.isFinite(p[k]));
      if (pts.length >= 3) out[k + 'Slope'] = slope(pts.map((p) => p[k]), pts.map((p) => p.time)); // s per degree
    }
  }
  return out;
}

// ---------- 3. Consistency per corner ----------
export function consistencyAnalysis(r) {
  const laps = r.valid;
  return r.segs
    .filter((s) => s.isCorner)
    .map((s) => {
      const ph = laps.map((n) => s.phases[n]);
      const braked = ph.filter((p) => p.brakeStart != null);
      return {
        name: s.name,
        timeSd: std(ph.map((p) => p.time)),
        brakeSd: braked.length >= 2 ? std(braked.map((p) => p.brakeStart)) : null,
        brakeRange: braked.length ? [Math.min(...braked.map((p) => p.brakeStart)), Math.max(...braked.map((p) => p.brakeStart))] : null,
        brakedLaps: braked.length,
        minSpeedSd: std(ph.map((p) => p.minSpeed)),
        lineSd: std(ph.map((p) => p.offApex)),
        apexSd: std(ph.map((p) => p.apexAt)),
        values: laps.map((n) => ({ lap: n, brake: s.phases[n].brakeStart, minSpeed: s.phases[n].minSpeed, line: s.phases[n].offApex, apex: s.phases[n].apexAt, time: s.phases[n].time })),
      };
    });
}

// ---------- 4. Friction circle ----------
export function frictionAnalysis(r) {
  const laps = r.valid;
  const has = laps.some((n) => r.N[n].gx.some((v) => Number.isFinite(v) && v !== 0));
  if (!has) return { available: false };
  const pts = [];
  for (const n of laps) {
    const d = r.N[n];
    // longitudinal: + braking (Alfano Gf. Y), lateral: Gf. X
    for (let i = 0; i < d.gx.length; i += 2) if (Number.isFinite(d.gx[i]) && Number.isFinite(d.gy[i])) pts.push({ lap: n, i, lat: d.gx[i], lon: d.gy[i] });
  }
  const comb = pts.map((p) => Math.hypot(p.lat, p.lon));
  const maxBrake = pct(pts.map((p) => p.lon), 0.995);
  const maxAccel = -pct(pts.map((p) => -p.lon), 0.995);
  const maxLat = pct(pts.map((p) => Math.abs(p.lat)), 0.995);
  const maxComb = pct(comb, 0.995);
  // Envelope: 98th percentile radius in 15° sectors.
  const sectors = 24;
  const env = new Array(sectors).fill(0).map(() => []);
  for (const p of pts) {
    const a = Math.atan2(p.lon, p.lat);
    const k = Math.floor(((a + Math.PI) / (2 * Math.PI)) * sectors) % sectors;
    env[k].push(Math.hypot(p.lat, p.lon));
  }
  const envelope = env.map((v, k) => ({ angle: -Math.PI + ((k + 0.5) / sectors) * 2 * Math.PI, r: v.length > 5 ? pct(v, 0.98) : 0 }));
  // Combined: braking or accelerating while cornering (both above 0.3 g) = trail braking / power out.
  const trail = pts.filter((p) => p.lon > 0.3 && Math.abs(p.lat) > 0.3);
  const powerOut = pts.filter((p) => p.lon < -0.15 && Math.abs(p.lat) > 0.5);
  // Grip used per corner: share of the corner where combined g is within 85% of the session envelope max.
  const corners = r.segs
    .filter((s) => s.isCorner)
    .map((s) => {
      const per = laps.map((n) => {
        const d = r.N[n];
        let peak = 0;
        let sum = 0;
        let hi = 0;
        let k = 0;
        for (let i = s.a; i <= s.b; i++) {
          const c = Math.hypot(d.gx[i] || 0, d.gy[i] || 0);
          peak = Math.max(peak, c);
          sum += c;
          if (c >= 0.85 * maxComb) hi++;
          k++;
        }
        return { lap: n, peak, avg: sum / k, nearLimit: hi / k };
      });
      const b = per.find((p) => p.lap === r.best.lap);
      return { name: s.name, peak: Math.max(...per.map((p) => p.peak)), bestLapPeak: b.peak, bestLapAvg: b.avg, bestLapNear: b.nearLimit, avgNear: mean(per.map((p) => p.nearLimit)) };
    });
  return { available: true, pts, maxBrake, maxAccel, maxLat, maxComb, envelope, trailShare: trail.length / pts.length, powerOutShare: powerOut.length / pts.length, corners, meanComb: mean(comb) };
}

// ---------- 5. Theoretical best ----------
export function theoreticalAnalysis(r) {
  const rows = [{ key: 'actual', label: `Best actual lap (lap ${r.best.lap})`, time: r.best.time, how: 'Fastest complete lap' }];
  if (r.sectors.length) {
    const sum = r.sectors.reduce((a, s) => a + s.best, 0);
    rows.push({ key: 'sectors', label: 'Best sectors summed', time: sum, how: r.sectors.map((s) => `${s.name} ${s.best.toFixed(2)} (lap ${s.bestLap})`).join(' + ') });
  }
  if (r.alfanoTheoretical) rows.push({ key: 'alfano', label: "Alfano's theoretical lap (lap_theorique.csv)", time: r.alfanoTheoretical, how: 'Calculated by the logger' });
  rows.push({ key: 'corners', label: 'Best of each corner', time: r.theoreticalBest, how: `${r.segs.length} sections, fastest pass of each` });
  const ideal = r.segs.reduce((a, s) => a + (s.isCorner && s.ideal ? s.ideal.time : s.bestTime), 0);
  rows.push({ key: 'ideal', label: 'Ideal (best entry + best exit of each corner)', time: ideal, how: 'Corners split at the slowest point' });
  for (const row of rows) row.gap = row.time - r.best.time;
  const notes = [];
  const sec = rows.find((x) => x.key === 'sectors');
  const alf = rows.find((x) => x.key === 'alfano');
  if (sec && alf) notes.push(Math.abs(sec.time - alf.time) < 0.015 ? `The Alfano theoretical lap (${alf.time.toFixed(2)} s) matches your best sectors added up, so the logger builds it the same way: best S1 + best S2.` : `Best sectors add up to ${sec.time.toFixed(2)} s while the Alfano file says ${alf.time.toFixed(2)} s; the logger may use a different split.`);
  notes.push(`Splitting the lap into ${r.segs.length} sections instead of ${r.sectors.length || 2} sectors finds ${(rows.find((x) => x.key === 'sectors')?.time - r.theoreticalBest || 0).toFixed(2)} s more, because good and bad corners within the same sector no longer cancel out.`);
  return { rows, notes };
}

// ---------- 6. Session trends ----------
export function trendAnalysis(r) {
  const laps = r.valid;
  const corners = r.segs.filter((s) => s.isCorner);
  const per = laps.map((n) => {
    const d = r.N[n];
    const lat = [];
    for (let i = 0; i < d.gx.length; i++) if (Number.isFinite(d.gx[i])) lat.push(Math.abs(d.gx[i]));
    return {
      lap: n,
      time: r.lapTimes.find((l) => l.lap === n).time,
      avgMin: mean(corners.map((s) => s.phases[n].minSpeed)),
      grip: pct(lat, 0.95),
      top: Math.max(...d.spd),
      brakeG: pct(d.gy.filter(Number.isFinite), 0.98),
    };
  });
  const xs = per.map((p) => p.lap);
  const fit = (k) => slope(xs, per.map((p) => p[k]));
  const trend = { time: fit('time'), avgMin: fit('avgMin'), grip: fit('grip'), top: fit('top') };
  // Exclude the first lap for the pace trend if it is clearly a warm-up lap.
  const notes = [];
  const later = per.slice(1);
  const lateSlope = later.length >= 3 ? slope(later.map((p) => p.lap), later.map((p) => p.time)) : trend.time;
  notes.push(
    lateSlope < -0.03 ? `Pace kept improving through the session (about ${(-lateSlope).toFixed(2)} s per lap after lap ${per[0].lap}), so the tyres or the driver were still coming in. A longer run would likely have gone quicker.` : lateSlope > 0.03 ? `Pace dropped off by about ${lateSlope.toFixed(2)} s per lap after lap ${per[0].lap}. Watch for tyre wear, overheating or tiredness.` : `After lap ${per[0].lap} the pace was flat (within ±0.03 s per lap), so the tyres had settled.`
  );
  notes.push(trend.grip > 0.01 ? `Peak cornering grip rose through the session (about +${trend.grip.toFixed(2)} g per lap), consistent with tyres warming up and the track rubbering in.` : trend.grip < -0.01 ? `Peak cornering grip fell slightly through the session (about ${trend.grip.toFixed(2)} g per lap), which can mean tyres going off or overheating.` : 'Peak cornering grip stayed about the same from lap to lap.');
  const m = r.meteo;
  const weather = m
    ? Object.entries(m)
        .filter(([k]) => !/icon/i.test(k))
        .map(([k, v]) => ({ k, v }))
    : [];
  if (m) {
    const wind = parseFloat(m['Average Wind Speed']);
    const gust = parseFloat(m['Wind Gusts']);
    if (wind >= 20) notes.push(`It was windy (${m['Average Wind Speed']}, gusts ${m['Wind Gusts'] || '?'}). Gusts that strong change top speed on the exposed straights from lap to lap, which adds noise to the lap times.`);
    else if (gust >= 35) notes.push(`Gusts reached ${m['Wind Gusts']}, which can make top speed vary from lap to lap.`);
    const temp = parseFloat(m['Temperature']);
    if (Number.isFinite(temp)) notes.push(`Air temperature was ${m['Temperature']}. Only one reading is recorded per session, so changes in conditions during the session cannot be tracked.`);
  }
  return { per, trend, notes, weather };
}

// ---------- 7. Session summary for comparisons ----------
export function sessionSummary(r, race) {
  return {
    key: `${race.date || r.meta.date}-${r.meta.time || ''}-${r.best.time}`,
    saved: new Date().toISOString(),
    date: race.date || r.meta.date,
    time: r.meta.time,
    track: race.track || '',
    layout: race.layout || '',
    driver: race.driver || r.meta.driver || '',
    session: race.sessionType || r.meta.sessionType || '',
    gearing: race.gearing || '',
    tyres: race.tyres || '',
    conditions: [race.weather, race.trackCondition].filter(Boolean).join(', '),
    airTemp: race.airTemp || (r.meteo && parseFloat(r.meteo['Temperature'])) || '',
    best: r.best.time,
    theoretical: r.theoreticalBest,
    alfano: r.alfanoTheoretical,
    mean: r.consistency.mean,
    sd: r.consistency.std,
    laps: r.valid.length,
    lapTimes: r.lapTimes.filter((l) => l.valid).map((l) => [l.lap, l.time]),
    length: r.L,
    sectors: r.sectors.map((s) => ({ name: s.name, best: s.best })),
    corners: r.segs.filter((s) => s.isCorner).map((s) => ({ name: s.name, apex: s.apex, best: s.bestTime, onBest: s.times[r.best.lap], minSpeed: s.bestMinSpeed })),
    topSpeed: Math.max(...r.valid.map((n) => Math.max(...r.N[n].spd))),
  };
}
