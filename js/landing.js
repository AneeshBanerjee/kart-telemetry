import { loadRace, saveRace, clearRace, loadHistory, removeHistory, esc } from './store.js';

const form = document.getElementById('race-form');
const race = loadRace();
for (const [k, v] of Object.entries(race)) if (form.elements[k]) form.elements[k].value = v;

function collect() {
  const d = {};
  for (const e of form.elements) if (e.name) d[e.name] = e.value.trim();
  return d;
}

form.addEventListener('input', () => {
  saveRace(collect());
  const s = document.getElementById('saved');
  s.classList.remove('hidden');
});
form.addEventListener('submit', (e) => {
  e.preventDefault();
  saveRace(collect());
  location.href = 'analyze.html';
});
document.getElementById('clear').addEventListener('click', () => {
  form.reset();
  clearRace();
});

function renderHistory() {
  const h = loadHistory();
  const ul = document.getElementById('history');
  document.getElementById('history-empty').classList.toggle('hidden', h.length > 0);
  ul.innerHTML = h
    .map(
      (e) => `<li><span><b>${esc(e.date || '')}</b> ${esc(e.track || 'Unknown track')}${e.driver ? ' · ' + esc(e.driver) : ''}${e.session ? ' · ' + esc(e.session) : ''}</span>
      <span>best ${e.best.toFixed(2)} s · potential ${e.theoretical.toFixed(2)} s · ${e.laps} laps <a href="#" data-k="${esc(e.key)}">remove</a></span></li>`
    )
    .join('');
  ul.querySelectorAll('a[data-k]').forEach((a) =>
    a.addEventListener('click', (ev) => {
      ev.preventDefault();
      removeHistory(a.dataset.k);
      renderHistory();
    })
  );
}
renderHistory();
