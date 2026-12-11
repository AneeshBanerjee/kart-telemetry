const RACE = 'kt.race';
const HIST = 'kt.history';

export function loadRace() {
  try {
    return JSON.parse(localStorage.getItem(RACE)) || {};
  } catch {
    return {};
  }
}
export function saveRace(d) {
  localStorage.setItem(RACE, JSON.stringify(d));
}
export function clearRace() {
  localStorage.removeItem(RACE);
}
export function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HIST)) || [];
  } catch {
    return [];
  }
}
export function addHistory(entry) {
  const h = loadHistory().filter((e) => e.key !== entry.key);
  h.unshift(entry);
  localStorage.setItem(HIST, JSON.stringify(h.slice(0, 200)));
}
export function removeHistory(key) {
  localStorage.setItem(HIST, JSON.stringify(loadHistory().filter((e) => e.key !== key)));
}
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
