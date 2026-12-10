import { parseSession, readZip } from './parse.js';
import { analyseSession } from './analysis.js';
import { lapTimesChart, trackMap, speedTrace, minSpeedChart, cornerLineMap, cornerTraces } from './charts.js';
import { smoothThrottle, cornerInsights } from './corners.js';
import { loadRace, saveRace, addHistory, esc } from './store.js';

const $ = (id) => document.getElementById(id);
let race = loadRace();

const LABELS = {
  track: 'Track', location: 'Location', layout: 'Layout', trackLength: 'Length (m)', trackCondition: 'Track',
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
    addHistory({
      key: `${race.date || r.meta.date}-${r.meta.time || ''}-${r.best.time}`,
      date: race.date || r.meta.date,
      track: race.track,
      driver: race.driver,
      session: race.sessionType,
      best: r.best.time,
      theoretical: r.theoreticalBest,
      laps: r.valid.length,
    });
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
    warns.push(`You entered a track length of ${len} m but the GPS lap measures about ${r.L} m. That may be a different layout, or GPS drift. The analysis uses the measured ${r.L} m.`);
  $('warnings').innerHTML = warns.map((w) => `<div class="warn">${esc(w)}</div>`).join('');

  // tiles
  const corners = r.segs.filter((s) => s.isCorner);
  const topLoss = [...corners].sort((a, b) => b.loss - a.loss)[0];
  const tiles = [
    { k: 'Best lap', v: `${f2(r.best.time)} s`, d: `Lap ${r.best.lap} of ${r.lapTimes.length}` },
    { k: 'Best of each corner', v: `${f2(r.theoreticalBest)} s`, d: `${f2(r.best.time - r.theoreticalBest)} s quicker than your best` },
    r.alfanoTheoretical ? { k: 'Alfano theoretical', v: `${f2(r.alfanoTheoretical)} s`, d: 'Best sector 1 + best sector 2' } : null,
    { k: 'Consistency', v: `±${f2(r.consistency.std)} s`, d: `Average ${f2(r.consistency.mean)} s over ${r.valid.length} laps` },
    { k: 'Biggest gain', v: topLoss ? topLoss.name : '–', d: topLoss ? `${f2(topLoss.loss)} s on lap ${r.best.lap}` : '' },
    { k: 'Track length (GPS)', v: `${r.L} m`, d: `${corners.length} corners found` },
  ].filter(Boolean);
  $('tiles').innerHTML = tiles.map((t) => `<div class="tile"><div class="k">${t.k}</div><div class="v">${esc(t.v)}</div><div class="d">${esc(t.d)}</div></div>`).join('');

  // recommendations
  const TAG = { headline: 'Potential', corner: 'Corner', consistency: 'Consistency', setup: 'Setup', context: 'Conditions' };
  $('recs').innerHTML = r.recommendations.map((x) => `<li class="${x.kind}"><span class="tag">${TAG[x.kind]}</span><b>${esc(x.title)}</b><span>${esc(x.body)}</span></li>`).join('');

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
    r.segs.map((s) => `<tr><td>${s.name}</td><td>${s.a}–${s.b} m</td><td>${f2(s.times[r.best.lap])}</td><td>${f2(s.bestTime)} <span class="hint">L${s.bestLap}</span></td><td>${s.loss >= 0.005 ? f2(s.loss) : '–'}</td></tr>`).join('') +
    `<tr class="best"><td>Total</td><td></td><td>${f2(r.best.time)}</td><td>${f2(r.theoreticalBest)}</td><td>${f2(r.best.time - r.theoreticalBest)}</td></tr>`;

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
