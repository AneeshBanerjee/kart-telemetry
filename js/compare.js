import { loadHistory, esc } from './store.js';
import { lineChart } from './charts.js';

const $ = (id) => document.getElementById(id);
const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '–');
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '–');
const trackName = (e) => e.track || 'Unnamed track';

function render() {
  const all = loadHistory();
  const tracks = [...new Set(all.map(trackName))];
  const sel = $('track');
  const prev = sel.value;
  sel.innerHTML = tracks.map((t) => `<option>${esc(t)}</option>`).join('');
  if (tracks.includes(prev)) sel.value = prev;
  const list = all.filter((e) => trackName(e) === sel.value).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.time).localeCompare(String(b.time)));
  const need = $('need-more');
  if (!all.length) {
    need.textContent = 'No sessions saved yet. Analyse a session on the Upload & analyse page and it will appear here.';
    need.classList.remove('hidden');
    document.querySelectorAll('main .card:not(.no-print)').forEach((c) => c.classList.add('hidden'));
    return;
  }
  document.querySelectorAll('main .card').forEach((c) => c.classList.remove('hidden'));
  const rich = list.filter((e) => e.corners);
  if (list.length < 2) {
    need.innerHTML = `Only one session saved for ${esc(sel.value)} so far. Comparisons need at least two: upload more sessions from this track and the charts below will show how you are progressing.`;
    need.classList.remove('hidden');
  } else need.classList.add('hidden');

  const label = (e) => `${e.date || '?'}${e.session ? ' ' + e.session : ''}`;
  const xs = list.map((_, i) => i + 1);
  lineChart($('chart-sessions'), {
    series: [
      { name: 'Best', xs, ys: list.map((e) => e.best), cls: 's1' },
      { name: 'Best of each corner', xs, ys: list.map((e) => e.theoretical), cls: 's2' },
      { name: 'Average', xs, ys: list.map((e) => e.mean ?? NaN), cls: 's-muted' },
    ],
    xTicks: xs,
    xFmt: (v) => (list[v - 1] ? list[v - 1].date || v : ''),
    xLabel: 'Session',
    yLabel: 'Lap time (s)',
    dots: true,
    yFmt: (v) => v.toFixed(1),
    tip: (k) => `<b>${esc(label(list[k]))}</b><br>Best ${f2(list[k].best)} s<br>Best of each corner ${f2(list[k].theoretical)} s${list[k].mean ? `<br>Average ${f2(list[k].mean)} s` : ''}`,
  });

  $('sessions').innerHTML =
    '<tr><th>Date</th><th>Session</th><th>Driver</th><th>Gearing</th><th>Tyres</th><th>Conditions</th><th>Air °C</th><th>Laps</th><th>Best</th><th>Best of corners</th><th>Average</th><th>Consistency</th><th>Top km/h</th></tr>' +
    list
      .map((e) => `<tr><td>${esc(e.date)} ${esc(e.time || '')}</td><td>${esc(e.session)}</td><td>${esc(e.driver)}</td><td>${esc(e.gearing)}</td><td>${esc(e.tyres)}</td><td>${esc(e.conditions)}</td><td>${esc(e.airTemp)}</td><td>${e.laps}</td><td><b>${f2(e.best)}</b></td><td>${f2(e.theoretical)}</td><td>${f2(e.mean)}</td><td>${e.sd != null ? '±' + f2(e.sd) : '–'}</td><td>${f1(e.topSpeed)}</td></tr>`)
      .join('');

  // corners matched by apex distance to the most recent detailed session
  if (!rich.length) {
    $('corners').innerHTML = '<tr><td class="hint">Re-analyse a session to save its corner times.</td></tr>';
    return;
  }
  const ref = rich[rich.length - 1];
  const match = (e, c) => (e.corners || []).filter((x) => Math.abs(x.apex - c.apex) <= 20).sort((a, b) => Math.abs(a.apex - c.apex) - Math.abs(b.apex - c.apex))[0];
  $('corners').innerHTML =
    `<tr><th>Corner (as in ${esc(ref.date)})</th>${rich.map((e) => `<th>${esc(label(e))}</th>`).join('')}${rich.length > 1 ? '<th>Change</th>' : ''}</tr>` +
    ref.corners
      .map((c) => {
        const vals = rich.map((e) => match(e, c)?.best);
        const first = vals.find(Number.isFinite);
        const last = vals[vals.length - 1];
        const ch = Number.isFinite(first) && Number.isFinite(last) && rich.length > 1 ? last - first : null;
        return `<tr><td>${c.name} <span class="hint">${c.apex} m</span></td>${vals.map((v) => `<td>${f2(v)}</td>`).join('')}${rich.length > 1 ? `<td>${ch == null ? '–' : (ch > 0 ? '+' : '') + f2(ch)}</td>` : ''}</tr>`;
      })
      .join('');
}

$('track').addEventListener('change', render);
$('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(loadHistory(), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'kart-sessions.json';
  a.click();
});
$('import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const incoming = JSON.parse(await file.text());
    if (!Array.isArray(incoming)) throw new Error('not a session list');
    const byKey = new Map(loadHistory().map((x) => [x.key, x]));
    for (const x of incoming) if (x && x.key && Number.isFinite(x.best)) byKey.set(x.key, x);
    localStorage.setItem('kt.history', JSON.stringify([...byKey.values()].slice(0, 200)));
    render();
  } catch (err) {
    alert(`Couldn't import that file: ${err.message}`);
  }
});
render();
