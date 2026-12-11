import { parseSession, readZip } from './parse.js';
import { analyseSession } from './analysis.js';
import { lapTimesChart, trackMap, speedTrace, minSpeedChart, cornerLineMap, cornerTraces, lineChart, spreadChart, frictionCircle } from './charts.js';
import { engineAnalysis, temperatureAnalysis, consistencyAnalysis, frictionAnalysis, theoreticalAnalysis, trendAnalysis, sessionSummary } from './advanced.js';
import { smoothThrottle, cornerInsights } from './corners.js';
import { createReplay } from './replay.js';
let replay = null;
import { loadRace, saveRace, addHistory, esc } from './store.js';

const $ = (id) => document.getElementById(id);
let race = loadRace();

const LABELS = {
  track: 'Track', location: 'Location', layout: 'Layout', trackLength: 'Length (m)', trackWidth: 'Width (m)', trackCondition: 'Track',
  date: 'Date', event: 'Event', sessionType: 'Session', driver: 'Driver', className: 'Class',
  chassis: 'Chassis', engine: 'Engine', gearing: 'Gearing', revLimit: 'Rev limit', tyres: 'Tyres', pressures: 'Pressures',
  weather: 'Weather', airTemp: 'Air °C', trackTemp: 'Track °C', wind: 'Wind', notes: 'Notes',
};

function renderDetails() {
  const items = Object.entries(LABELS).filter(([k]) => race[k]);
  $('details').innerHTML = items.length
    ? items.map(([k, l]) => `<span><b>${l}</b>${esc(race[k])}</span>`).join('')
    : '<span class="hint">No details entered yet. <a href="index.html">Add race and track details</a>, or upload straight away and fill them in later.</span>';
}
renderDetails();

const drop = $('drop');
const input = $('file');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && run(e.dataTransfer.files[0]));
input.addEventListener('change', () => input.files[0] && run(input.files[0]));
$('print').addEventListener('click', () => window.print());
$('again').addEventListener('click', () => {
  $('report').classList.add('hidden');
  document.body.classList.remove('wide');
  $('upload-card').classList.remove('hidden');
  $('details-card').classList.remove('hidden');
  input.value = '';
  window.scrollTo(0, 0);
});

// Fill empty race details from what the logger recorded.
function prefill(raw) {
  const meta = raw.summary?.meta || {};
  const m = raw.meteo || {};
  const set = (k, v) => { if (!race[k] && v) race[k] = v; };
  if (meta.date) {
    const [d, mo, y] = meta.date.split('-');
    if (y) set('date', `${y}-${mo}-${d}`);
  }
  set('driver', meta.driver);
  set('className', meta.className);
  const temp = parseFloat(m['Temperature']);
  if (Number.isFinite(temp)) set('airTemp', String(temp));
  if (m['Average Wind Speed']) set('wind', `${m['Average Wind Speed']}${m['Wind Direction'] ? ' from ' + compass(parseFloat(m['Wind Direction'])) : ''}${m['Wind Gusts'] ? ', gusts ' + m['Wind Gusts'] : ''}`);
  saveRace(race);
}
function compass(deg) {
  if (!Number.isFinite(deg)) return '';
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
}

async function run(file) {
  $('error').classList.add('hidden');
  drop.querySelector('strong').textContent = `Reading ${file.name}…`;
  try {
    const zip = await window.JSZip.loadAsync(file);
    const raw = parseSession(await readZip(zip));
    prefill(raw);
    renderDetails();
    const r = analyseSession(raw, { revLimit: race.revLimit });
    render(r);
    addHistory(sessionSummary(r, race));
  } catch (err) {
    console.error(err);
    $('error').textContent = `Couldn't analyse that file: ${err.message}`;
    $('error').classList.remove('hidden');
  } finally {
    drop.querySelector('strong').textContent = 'Drop a session .zip here, or click to choose';
  }
}

const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '–');
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '–');
const f0 = (v) => (Number.isFinite(v) ? Math.round(v) : '–');

function render(r) {
  document.body.classList.add('wide');
  setupTabs();
  $('upload-card').classList.add('hidden');
  $('details-card').classList.add('hidden');
  $('report').classList.remove('hidden');
  const where = [race.track, race.layout].filter(Boolean).join(', ');
  $('title').textContent = `${race.driver || r.meta.driver || 'Session'}${where ? ' at ' + where : ''}`;
  const bits = [race.date || r.meta.date, r.meta.time, race.sessionType || r.meta.sessionType, race.className || r.meta.className, race.event].filter(Boolean);
  $('lead').innerHTML = esc(bits.join(' · ')) + `<br><a class="no-print" href="index.html">Edit race details</a>`;

  // warnings
  const warns = [...r.warnings];
  const len = parseFloat(race.trackLength);
  if (len > 0 && Math.abs(len - r.L) / len > 0.08)
    warns.push(`You entered a track length of ${len} m but the GPS lap measures about ${r.L} m. Integrating the logged speed gives the same figure, so this session most likely ran a shorter layout than the one you entered. The analysis uses the measured ${r.L} m.`);
  $('warnings').innerHTML = warns.map((w) => `<div class="warn">${esc(w)}</div>`).join('');

  // tiles
  const corners = r.segs.filter((s) => s.isCorner);
  const topLoss = [...corners].sort((a, b) => b.loss - a.loss)[0];
  const th0 = r.segs.reduce((a, s) => a + (s.isCorner && s.ideal ? s.ideal.time : s.bestTime), 0);
  const topSpd = Math.max(...r.valid.map((n) => Math.max(...r.N[n].spd)));
  const tiles = [
    { k: 'Best lap', v: `${f2(r.best.time)} s`, d: `Lap ${r.best.lap} of ${r.lapTimes.length}`, cls: 'hero' },
    { k: 'Best of each corner', v: `${f2(r.theoreticalBest)} s`, d: `−${f2(r.best.time - r.theoreticalBest)} s available`, cls: 'accent' },
    { k: 'Ideal lap', v: `${f2(th0)} s`, d: 'Best entries + best exits' },
    r.alfanoTheoretical ? { k: 'Alfano theoretical', v: `${f2(r.alfanoTheoretical)} s`, d: 'Best S1 + best S2' } : null,
    { k: 'Biggest gain', v: topLoss ? topLoss.name : '–', d: topLoss ? `${f2(topLoss.loss)} s · open corner` : '', cls: topLoss ? 'link' : '', corner: topLoss?.name },
    { k: 'Consistency', v: `±${f2(r.consistency.std)} s`, d: `Avg ${f2(r.consistency.mean)} s, ${r.valid.length} laps` },
    { k: 'Top speed', v: `${f1(topSpd)}`, d: `km/h · lap is ${r.L} m` },
  ].filter(Boolean);
  $('tiles').innerHTML = tiles.map((t) => `<div class="kpi ${t.cls || ''}" ${t.corner ? `data-corner="${t.corner}"` : ''}><div class="k">${t.k}</div><div class="v">${esc(t.v)}</div><div class="d">${esc(t.d)}</div></div>`).join('');
  $('tiles').querySelectorAll('[data-corner]').forEach((t) => (t.onclick = () => openCorner(t.dataset.corner)));

  // recommendations
  const TAG = { headline: 'Potential', corner: 'Corner', consistency: 'Consistency', setup: 'Setup', context: 'Conditions' };
  const SHOW = 5;
  $('recs').innerHTML = r.recommendations.map((x, i) => `<li class="${x.kind}${i >= SHOW ? ' hidden more' : ''}" ${x.corner ? `data-corner="${x.corner}"` : ''}><span class="tag">${TAG[x.kind]}${x.corner ? ' · <a href="#">open corner</a>' : ''}</span><b>${esc(x.title)}</b><span>${esc(x.body)}</span></li>`).join('') +
    (r.recommendations.length > SHOW ? `<li class="no-print" style="border:0"><button class="btn secondary" id="recs-more">Show all ${r.recommendations.length}</button></li>` : '');
  $('recs').querySelectorAll('li[data-corner] a').forEach((a) => (a.onclick = (e) => { e.preventDefault(); openCorner(a.closest('li').dataset.corner); }));
  if ($('recs-more')) $('recs-more').onclick = () => { $('recs').querySelectorAll('li.more').forEach((li) => li.classList.remove('hidden')); $('recs-more').parentElement.remove(); };

  // lap times
  const excluded = r.lapTimes.filter((l) => !l.valid);
  $('lap-sub').textContent = excluded.length ? `Left out: ${excluded.map((l) => `lap ${l.lap} (${f2(l.time)} s, ${l.reason})`).join('; ')}.` : 'All laps included.';
  lapTimesChart($('chart-laps'), r);
  const nP = Math.max(0, ...r.lapTimes.map((l) => l.partials.length));
  const bestP = r.sectors.map((s) => s.best);
  $('lap-table').innerHTML =
    `<tr><th>Lap</th><th>Time (s)</th><th>Gap to best</th>${Array.from({ length: nP }, (_, i) => `<th>S${i + 1}</th>`).join('')}<th>Max speed</th><th>Max rpm</th><th></th></tr>` +
    r.lapTimes
      .map((l) => {
        const cls = l.lap === r.best.lap ? 'best' : l.valid ? '' : 'excluded';
        const parts = Array.from({ length: nP }, (_, i) => {
          const v = l.partials[i];
          return `<td>${v ? (l.valid && Math.abs(v - bestP[i]) < 1e-6 ? `<b>${f2(v)}</b>` : f2(v)) : '–'}</td>`;
        }).join('');
        return `<tr class="${cls}"><td>${l.lap}${l.lap === r.best.lap ? ' (best)' : ''}</td><td>${f2(l.time)}</td><td>${l.valid ? '+' + f2(l.time - r.best.time) : ''}</td>${parts}<td>${f1(l.maxSpeed)}</td><td>${f0(l.maxRpm)}</td><td>${l.valid ? '' : 'excluded'}</td></tr>`;
      })
      .join('');

  // map + segment table
  $('map-sub').textContent = `Your best lap (lap ${r.best.lap}) compared with your own best time through each part of the track. Hover a section for details.`;
  trackMap($('chart-map'), r);
  $('seg-table').innerHTML =
    `<tr><th>Section</th><th>Distance</th><th>Lap ${r.best.lap}</th><th>Best</th><th>Lost</th></tr>` +
    r.segs.map((s) => `<tr ${s.isCorner ? `data-c="${s.name}" title="Open ${s.name} in the corner deep-dive"` : ''}><td>${s.name}</td><td>${s.a}–${s.b} m</td><td>${f2(s.times[r.best.lap])}</td><td>${f2(s.bestTime)} <span class="hint">L${s.bestLap}</span></td><td>${s.loss >= 0.005 ? f2(s.loss) : '–'}</td></tr>`).join('') +
    `<tr class="best"><td>Total</td><td></td><td>${f2(r.best.time)}</td><td>${f2(r.theoreticalBest)}</td><td>${f2(r.best.time - r.theoreticalBest)}</td></tr>`;

  $('seg-table').querySelectorAll('tr[data-c]').forEach((tr) => (tr.onclick = () => openCorner(tr.dataset.c)));

  // speed trace
  const sel = $('compare');
  const others = r.valid.filter((n) => n !== r.best.lap);
  const defaultCmp = topLoss ? topLoss.bestLap : others[0];
  sel.innerHTML = `<option value="composite">Best of each corner only</option>` + others.map((n) => `<option value="${n}" ${n === defaultCmp ? 'selected' : ''}>Lap ${n} (${f2(r.lapTimes.find((l) => l.lap === n).time)} s)</option>`).join('');
  const draw = () => {
    const v = sel.value === 'composite' ? 'composite' : parseInt(sel.value, 10);
    const s = speedTrace($('chart-trace'), r, v);
    $('trace-legend').innerHTML = s.slice().reverse().map((x) => `<span><span class="sw ${x.cls.split(' ')[0]}"></span>${esc(x.name)}</span>`).join('');
  };
  sel.onchange = draw;
  draw();

  // corners
  minSpeedChart($('chart-min'), r);
  const bl = r.best.lap;
  $('corner-table').innerHTML =
    `<tr><th>Corner</th><th>Best pass</th><th>Brake at (best lap / best pass)</th><th>Entry km/h</th><th>Min km/h</th><th>Exit km/h</th><th>Max brake g</th><th>Max lateral g</th><th>Time spread</th></tr>` +
    corners
      .map((s) => {
        const a = s.perLap[bl];
        const b = s.perLap[s.bestLap];
        const pair = (x, y, fmt) => (s.bestLap === bl ? fmt(x) : `${fmt(x)} / ${fmt(y)}`);
        return `<tr><td>${s.name}</td><td>Lap ${s.bestLap}${s.bestLap === bl ? ' (best lap)' : ''}</td><td>${pair(a.brakeAt, b.brakeAt, (v) => v + ' m')}</td><td>${pair(a.entrySpeed, b.entrySpeed, f1)}</td><td>${pair(a.minSpeed, b.minSpeed, f1)}</td><td>${pair(a.exitSpeed, b.exitSpeed, f1)}</td><td>${f2(a.maxBrakeG)}</td><td>${f2(a.maxLatG)}</td><td>±${f2(s.std)} s</td></tr>`;
      })
      .join('');

  deepDive(r, topLoss);
  renderAdvanced(r);
  if (replay) replay.stop();
  replay = createReplay($('replay'), r, { trackWidth: race.trackWidth });
  $('replay-width').textContent = parseFloat(race.trackWidth) >= 4 ? race.trackWidth : '6';

  $('files-used').textContent = `Files read: ${r.fileNames.length}${r.software ? ` (exported with ${r.software})` : ''}.`;
  window.scrollTo(0, 0);
}

function deepDive(r, startCorner) {
  const corners = r.segs.filter((s) => s.isCorner);
  let cur = startCorner || corners[0];
  const selA = $('dd-a');
  const selB = $('dd-b');
  const lapLabel = (n) => `Lap ${n} (${f2(r.lapTimes.find((l) => l.lap === n).time)} s)${n === r.best.lap ? ' best' : ''}`;
  selA.innerHTML = r.valid.map((n) => `<option value="${n}">${lapLabel(n)}</option>`).join('');
  selB.innerHTML = `<option value="ideal">Ideal (your best entry + best exit)</option>` + selA.innerHTML;
  const nm = (n) => (n === 'ideal' ? 'the ideal' : `Lap ${n}`);
  const defaultB = (s, a) => (s.bestLap !== a ? s.bestLap : r.valid.filter((n) => n !== a).sort((x, y) => s.times[x] - s.times[y])[0]);
  let A = r.best.lap;
  let B = 'ideal';

  $('dd-tabs').innerHTML = corners
    .map((s) => `<button data-c="${s.name}">${s.name}${s.loss >= 0.03 ? `<span class="l">−${f2(s.loss)}</span>` : ''}</button>`)
    .join('');
  $('dd-tabs').querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', () => {
      cur = corners.find((s) => s.name === b.dataset.c);
      draw();
    })
  );
  selA.onchange = () => {
    A = +selA.value;
    if (A === B) B = defaultB(cur, A);
    draw();
  };
  selB.onchange = () => {
    B = selB.value === 'ideal' ? 'ideal' : +selB.value;
    draw();
  };

  function draw() {
    const s = cur;
    selA.value = A;
    selB.value = B;
    $('dd-tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === s.name));
    const map = cornerLineMap($('dd-map'), r, s, [A, B]);
    const [w0, w1] = s.window;
    const D = (n) => (n === 'ideal' ? s.ideal.d : r.N[n]);
    const target = smoothThrottle(s.phases[B], w1 - w0 + 1, w0, D(B).thr);
    cornerTraces($('dd-traces'), r, s, [A, B], target, (i) => map.cursor(i), (n) => (n === 'ideal' ? 'Ideal' : `Lap ${n}`));
    const KIND = { ideal: 'Ideal', loss: '', gain: '', even: '', brake: 'Braking', throttle: 'Throttle', speed: 'Speed', line: 'Line' };
    $('dd-insights').innerHTML = [
      ...(B === 'ideal' ? [{ kind: 'ideal', text: `Ideal = entry from lap ${s.ideal.entryLap} (brakes to slowest point) + exit from lap ${s.ideal.exitLap} (slowest point onwards): ${f2(s.ideal.time)} s, against your best single pass of ${f2(s.bestTime)} s. It is built from your own best sections, not a theoretical optimum, and because a good exit depends on the speed you arrive with, treat it as a target rather than a guarantee.` }] : []),
      ...cornerInsights(s, A, B, nm(A), nm(B)),
    ]
      .map((x) => `<li class="${x.kind}">${KIND[x.kind] ? `<span class="k">${KIND[x.kind]}</span>` : ''}${esc(x.text.replace(/(^|\. )the ideal/g, '$1The ideal'))}</li>`)
      .join('');
    $('dd-table-title').textContent = `Every lap through ${s.name} (${s.turn}-hander, ${s.a}–${s.b} m)`;
    const bt = Math.min(...r.valid.map((n) => s.phases[n].time));
    $('dd-table').innerHTML =
      `<tr><th>Lap</th><th>Corner time</th><th>Brakes on at</th><th>Before slowest point</th><th>Brakes held</th><th>Peak decel</th><th>Min speed</th><th>Coasting</th><th>Accelerating from</th><th>To full power</th><th>Exit speed</th><th>Line at apex*</th></tr>` +
      ['ideal', ...r.valid]
        .map((n) => {
          const p = s.phases[n];
          const cls = (n === A ? 'sel-a' : n === B ? 'sel-b' : '') + (n === 'ideal' ? ' ideal-row' : '');
          return `<tr class="${cls}" data-n="${n}"><td>${n === 'ideal' ? `Ideal (L${s.ideal.entryLap} in, L${s.ideal.exitLap} out)` : `Lap ${n}${n === r.best.lap ? ' (best)' : ''}`}</td><td>${p.time === bt ? '<b>' + f2(p.time) + '</b>' : f2(p.time)}</td><td>${p.brakeStart != null ? p.brakeStart + ' m' : 'lift only'}</td><td>${p.brakeBeforeApex != null ? p.brakeBeforeApex + ' m' : '–'}</td><td>${p.brakeStart != null ? `${f2(p.brakeTime)} s / ${p.brakeDist} m` : '–'}</td><td>${p.brakeStart != null ? f2(p.peakDecel) + ' g' : '–'}</td><td>${f1(p.minSpeed)}</td><td>${p.coastTime != null ? f2(p.coastTime) + ' s' : '–'}</td><td>${p.accStart != null ? p.accStart + ' m' : '–'}</td><td>${p.toFullTime != null ? f2(p.toFullTime) + ' s' : '–'}</td><td>${f1(p.exitSpeed)}</td><td>${n === r.best.lap ? 'ref' : (p.offApex >= 0 ? '+' : '') + f1(p.offApex) + ' m'}</td></tr>`;
        })
        .join('');
    $('dd-table').querySelectorAll('tr[data-n]').forEach((tr) =>
      tr.addEventListener('click', () => {
        if (tr.dataset.n === 'ideal') {
          B = 'ideal';
          return draw();
        }
        const n = +tr.dataset.n;
        if (n === B) B = A;
        A = n;
        if (A === B) B = defaultB(cur, A);
        draw();
      })
    );
  }
  draw();
}

function renderAdvanced(r) {
  const bl = r.best.lap;
  // ---- consistency ----
  const cons = consistencyAnalysis(r);
  const METRICS = {
    brake: { unit: 'm', label: 'Braking point vs. that corner\'s median (m, + = later)', sd: (c) => c.brakeSd, v: (p) => p.brake, fmt: (p) => (p.brake != null ? `brakes on at ${p.brake} m` : 'lift only'), sub: 'Where braking started on each lap, relative to the usual spot for that corner. Corners where you only lift show fewer dots.' },
    minSpeed: { unit: 'km/h', label: 'Minimum speed vs. that corner\'s median (km/h)', sd: (c) => c.minSpeedSd, v: (p) => p.minSpeed, fmt: (p) => `${f1(p.minSpeed)} km/h minimum`, sub: 'Minimum speed on each lap relative to the usual minimum for that corner.' },
    line: { unit: 'm', label: 'Line at the apex vs. median (m, + = further inside)', sd: (c) => c.lineSd, v: (p) => p.line, fmt: (p) => `${f1(p.line)} m from your best lap's line`, sub: 'Where the kart was across the track at the slowest point, relative to the usual line. GPS is accurate to about a metre, so spreads under 1 m are within the noise.' },
    time: { unit: 's', label: 'Corner time vs. median (s)', sd: (c) => c.timeSd, v: (p) => p.time, fmt: (p) => `${f2(p.time)} s through the corner`, sub: 'Time through each corner relative to your usual time there.' },
  };
  const medianOf = (a) => {
    const q = [...a].sort((x, y) => x - y);
    return q.length ? (q.length % 2 ? q[(q.length - 1) / 2] : (q[q.length / 2 - 1] + q[q.length / 2]) / 2) : 0;
  };
  const drawCons = (key) => {
    const M = METRICS[key];
    $('cons-ctl').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === key));
    $('cons-sub').textContent = M.sub;
    const rows = cons.map((c) => {
      const pts = c.values.filter((p) => M.v(p) != null);
      const med = medianOf(pts.map(M.v));
      return { name: c.name, sd: M.sd(c), points: pts.map((p) => ({ lap: p.lap, v: M.v(p) - med, label: M.fmt(p) })) };
    });
    spreadChart($('chart-cons'), rows, { unit: M.unit, xLabel: M.label, highlight: bl });
  };
  $('cons-ctl').querySelectorAll('button').forEach((b) => (b.onclick = () => drawCons(b.dataset.m)));
  drawCons('brake');
  const worstB = cons.filter((c) => c.brakeSd != null).sort((a, b) => b.brakeSd - a.brakeSd)[0];
  const worstV = [...cons].sort((a, b) => b.minSpeedSd - a.minSpeedSd)[0];
  const worstL = [...cons].sort((a, b) => b.lineSd - a.lineSd)[0];
  const cn = [];
  if (worstB) cn.push(`Braking point varies most in ${worstB.name}: ±${f1(worstB.brakeSd)} m, from ${worstB.brakeRange[0]} m to ${worstB.brakeRange[1]} m. Pick a fixed marker (a post, kerb end or board) and brake at it every lap.`);
  cn.push(`Minimum speed varies most in ${worstV.name} (±${f1(worstV.minSpeedSd)} km/h). Some laps you roll much more speed through than others; the deep-dive shows which laps did it best.`);
  cn.push(worstL.lineSd >= 1 ? `The line varies most in ${worstL.name} (±${f1(worstL.lineSd)} m at the apex). Use the same turn-in point each lap.` : `Your line is repeatable everywhere: no corner varies by more than about a metre at the apex, which is close to the GPS accuracy.`);
  $('cons-notes').innerHTML = cn.map((t) => `<li>${esc(t)}</li>`).join('');

  // ---- friction circle ----
  const fc = frictionAnalysis(r);
  if (!fc.available) {
    $('friction').innerHTML = '<h2>Grip used: friction circle</h2><div class="na">This session has no accelerometer data (Gf. X / Gf. Y), so the friction circle can\'t be drawn.</div>';
  } else {
    const sel = $('fc-lap');
    sel.innerHTML = r.valid.map((n) => `<option value="${n}" ${n === bl ? 'selected' : ''}>Lap ${n}${n === bl ? ' (best)' : ''}</option>`).join('');
    const maxG = Math.ceil(Math.max(fc.maxComb, 1) * 2) / 2;
    const drawFc = () => frictionCircle($('chart-fc'), fc, +sel.value, maxG);
    sel.onchange = drawFc;
    drawFc();
    $('fc-tiles').innerHTML = [
      { k: 'Peak braking', v: `${f2(fc.maxBrake)} g` },
      { k: 'Peak cornering', v: `${f2(fc.maxLat)} g` },
      { k: 'Peak acceleration', v: `${f2(-fc.maxAccel)} g` },
      { k: 'Peak combined', v: `${f2(fc.maxComb)} g` },
    ].map((t) => `<div class="tile"><div class="k">${t.k}</div><div class="v">${t.v}</div></div>`).join('');
    $('fc-table').innerHTML = `<tr><th>Corner</th><th>Peak g (lap ${bl})</th><th>Session peak</th><th>Average g (lap ${bl})</th><th>Time near the limit*</th></tr>` + fc.corners.map((c) => `<tr><td>${c.name}</td><td>${f2(c.bestLapPeak)}</td><td>${f2(c.peak)}</td><td>${f2(c.bestLapAvg)}</td><td>${Math.round(c.bestLapNear * 100)}%</td></tr>`).join('');
    const low = [...fc.corners].sort((a, b) => a.bestLapPeak / a.peak - b.bestLapPeak / b.peak)[0];
    $('fc-notes').innerHTML = [
      `*Near the limit = combined g within 85% of the session peak (${f2(fc.maxComb)} g).`,
      `Braking and turning at the same time (both above 0.3 g, i.e. trail-braking) made up ${Math.round(fc.trailShare * 100)}% of the lap; accelerating while still turning made up ${Math.round(fc.powerOutShare * 100)}%. The more the points fill the diagonals of the circle, the better you are blending brakes and steering.`,
      low.bestLapPeak < low.peak * 0.93 ? `${low.name} is where lap ${bl} left the most grip unused: ${f2(low.bestLapPeak)} g against ${f2(low.peak)} g on your best pass through it.` : `On lap ${bl} you used close to the session's peak grip in every corner.`,
      'Lateral and longitudinal g come from the logger\'s accelerometer, so bumps and kerbs show up as spikes; the outline uses the 98th percentile to ignore them.',
    ].map((t) => `<li>${esc(t)}</li>`).join('');
  }

  // ---- engine ----
  const en = engineAnalysis(r, { revLimit: race.revLimit, powerBand: race.powerBand });
  if (!en.available) {
    $('engine').innerHTML = '<h2>Engine and gearing</h2><div class="na">No RPM channel in this session, so engine and gearing can\'t be analysed.</div>';
  } else {
    $('engine-sub').textContent = `${race.track ? `Gearing at ${race.track}` : 'Gearing'}${race.gearing ? ` (${race.gearing})` : ''}: about ${Math.round(en.rpmPerKmh)} rpm per km/h. With direct drive this is set by the sprockets and tyre size, so it's a handy way to check which gearing a session used.`;
    const d = r.N[bl];
    const corners = r.segs.filter((s) => s.isCorner);
    lineChart($('chart-rpm'), {
      series: [{ name: 'RPM', xs: r.grid, ys: d.rpm, cls: 's1' }],
      xLabel: 'Distance from timing line (m)',
      yLabel: 'RPM',
      hLines: [{ v: en.sessionMax, label: `Session peak ${Math.round(en.sessionMax)} rpm`, cls: 'ref-muted' }].concat(en.limit ? [{ v: en.limit, label: `Rev limit ${en.limit}`, cls: 'ref-accent' }] : []).concat(en.powerBand ? [{ v: en.powerBand, label: `Power band ${en.powerBand}`, cls: 'ref-accent' }] : []),
      vMarks: corners.map((s) => ({ x: s.phases[bl].apexAt, label: s.name })),
      tip: (k) => `<b>${k} m</b><br>${Math.round(d.rpm[k])} rpm · ${f1(d.spd[k])} km/h`,
    });
    $('engine-notes').innerHTML = en.advice.map((t) => `<li>${esc(t)}</li>`).join('') + (en.hits.length ? en.hits.map((h) => `<li>Lap ${h.lap}: ${f2(h.dur)} s at the top, ${h.from}–${h.to} m.</li>`).join('') : '');
    $('rpm-corner').innerHTML = `<tr><th>Corner</th><th>Lap ${bl}</th><th>Lowest</th><th>Highest</th></tr>` + en.cornerRpm.map((c) => `<tr><td>${c.name}</td><td>${f0(c.best)}</td><td>${f0(c.min)}</td><td>${f0(c.max)}</td></tr>`).join('');
    $('rpm-straight').innerHTML = `<tr><th>Straight</th><th>Lap ${bl}</th><th>km/h</th><th>Session max</th></tr>` + en.straights.map((s) => `<tr><td>${s.name}</td><td>${f0(s.best.rpm)}</td><td>${f1(s.best.spd)}</td><td>${f0(s.max)}</td></tr>`).join('');
  }

  // ---- theoretical ----
  const th = theoreticalAnalysis(r);
  const tMin = Math.min(...th.rows.map((x) => x.time)) - 0.3;
  const tMax = Math.max(...th.rows.map((x) => x.time));
  $('theory-bars').innerHTML = th.rows
    .map((x) => `<div class="bar-row ${x.key}"><div>${esc(x.label)}<span class="how">${esc(x.how)}</span></div><div class="barwrap"><div class="bar" style="width:${(((x.time - tMin) / (tMax - tMin)) * 100).toFixed(1)}%"></div></div><div class="t"><b>${f2(x.time)}</b><br><span class="hint">${x.gap ? f2(x.gap) : '–'}</span></div></div>`)
    .join('');
  $('theory-notes').innerHTML = th.notes.map((t) => `<li>${esc(t)}</li>`).join('') + '<li>Each step down the list is a finer split, so it finds more time, but it also gets less realistic: the ideal joins halves of corners from different laps, and the exit you managed on one lap may not be possible from the entry speed of another.</li>';

  // ---- trends ----
  const tr = trendAnalysis(r);
  const xs = tr.per.map((p) => p.lap);
  const box = $('trend-charts');
  box.innerHTML = '';
  const panels = [
    { k: 'time', t: 'Lap time (s)', f: f2 },
    { k: 'avgMin', t: 'Average corner minimum speed (km/h)', f: f1 },
    { k: 'grip', t: 'Peak cornering grip (95th percentile lateral g)', f: f2 },
    { k: 'top', t: 'Top speed (km/h)', f: f1 },
  ];
  for (const p of panels) {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<h3>${p.t}</h3><div></div>`;
    box.appendChild(wrap);
    lineChart(wrap.lastElementChild, {
      series: [{ name: p.t, xs, ys: tr.per.map((q) => q[p.k]), cls: 's1' }],
      xLabel: 'Lap',
      xTicks: xs,
      height: 210,
      width: 420,
      dots: true,
      yFmt: (v) => (p.k === 'grip' ? v.toFixed(2) : v.toFixed(1)),
      tip: (k) => `<b>Lap ${xs[k]}</b><br>${p.f(tr.per[k][p.k])}`,
    });
  }
  $('trend-notes').innerHTML = tr.notes.map((t) => `<li>${esc(t)}</li>`).join('');
  $('weather').innerHTML = tr.weather.length ? tr.weather.map((w) => `<span><b>${esc(w.k)}</b>${esc(w.v)}</span>`).join('') : '<span class="hint">No meteo.txt in this session.</span>';

  // ---- temperatures ----
  const te = temperatureAnalysis(r);
  const counters = te.engineCounters.length ? `<p class="hint" style="margin-top:10px">The zip's temps_moteur.csv holds engine run-time counters (${te.engineCounters.map((c) => `${esc(c.name)}: ${c.value.toLocaleString()}`).join(', ')}), not temperatures. The units aren't documented; if they are seconds, that is ${te.engineCounters.map((c) => `${(c.value / 3600).toFixed(1)} h`).join(' and ')}.</p>` : '';
  if (!te.available) {
    $('temps-body').innerHTML = `<div class="na">No temperature data was recorded in this session. The water (T1), exhaust (T2) and EGT channels in the files are all zero, which means no temperature sensors were connected to the Alfano. Fit a water-temperature sensor (and an EGT probe if your class allows it) and this section will chart temperatures over the session and check whether pace drops as they rise.</div>${counters}`;
  } else {
    const series = [];
    if (te.series.t1.length) series.push({ name: 'T1 (water)', xs: te.series.t1.map((p) => p.t), ys: te.series.t1.map((p) => p.v), cls: 's1' });
    if (te.series.t2.length) series.push({ name: 'T2 (exhaust)', xs: te.series.t2.map((p) => p.t), ys: te.series.t2.map((p) => p.v), cls: 's2' });
    $('temps-body').innerHTML = `<p class="sub">Temperature over the whole session (elapsed time).</p><div class="legend">${series.map((q) => `<span><span class="sw ${q.cls}"></span>${q.name}</span>`).join('')}</div><div id="chart-temp"></div><ul class="notes" id="temp-notes"></ul>${counters}`;
    lineChart($('chart-temp'), { series, xLabel: 'Session time (s)', yLabel: '°C' });
    const tn = [];
    for (const [k, nm] of [['t1', 'water'], ['t2', 'exhaust']]) if (te[k + 'Slope'] != null) tn.push(te[k + 'Slope'] > 0.02 ? `Lap times got slower as ${nm} temperature rose (about ${f2(te[k + 'Slope'])} s per °C).` : `No clear link between ${nm} temperature and lap time.`);
    $('temp-notes').innerHTML = tn.map((t) => `<li>${esc(t)}</li>`).join('');
  }
}

function showTab(name) {
  if (replay && name !== 'replay') replay.stop();
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('on', p.dataset.tab === name));
  history.replaceState(null, '', '#' + name);
}
function setupTabs() {
  document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
  const h = location.hash.slice(1);
  showTab(['overview', 'corners', 'driving', 'engine', 'laps', 'replay'].includes(h) ? h : 'overview');
}
function openCorner(name) {
  showTab('corners');
  const b = document.querySelector(`#dd-tabs button[data-c="${name}"]`);
  if (b) b.click();
  window.scrollTo({ top: document.getElementById('tabs').offsetTop, behavior: 'smooth' });
}
