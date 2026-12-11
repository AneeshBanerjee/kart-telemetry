// Parsing of Alfano session exports (ALFANO 6 / ADA app zip).
// Pure functions: work in the browser and in Node.

const base = (p) => p.split('/').pop();

function splitCsvLine(line) {
  return line.split(/[,;]/).map((s) => s.trim());
}

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : NaN;
}

// Lat/Lon are stored as degrees x 1e6, sometimes written as floats like 5.134777E7.
function coord(v) {
  const n = num(v);
  if (!Number.isFinite(n)) return NaN;
  return Math.abs(n) > 1000 ? n / 1e6 : n;
}

// One lap file: header row then 10 Hz samples.
export function parseLapCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length);
  if (lines.length < 3) return null;
  const header = splitCsvLine(lines[0]);
  const idx = (name) => header.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const col = {
    sector: 0,
    rpm: idx('RPM'),
    speed: idx('Speed GPS'),
    gx: idx('Gf. X'),
    gy: idx('Gf. Y'),
    hdg: idx('Orientation'),
    lat: idx('Lat.'),
    lon: idx('Lon.'),
    t1: idx('T1'),
    t2: idx('T2'),
  };
  if (col.speed < 0 || col.lat < 0 || col.lon < 0) return null;
  const headerLapMs = num(header[0]); // lap_theorique.csv carries its lap time here
  const s = { sector: [], rpm: [], spd: [], gx: [], gy: [], hdg: [], lat: [], lon: [], t1: [], t2: [] };
  for (let i = 1; i < lines.length; i++) {
    const f = splitCsvLine(lines[i]);
    const lat = coord(f[col.lat]);
    const lon = coord(f[col.lon]);
    s.sector.push(num(f[col.sector]));
    s.rpm.push(col.rpm >= 0 ? num(f[col.rpm]) : NaN);
    s.spd.push(num(f[col.speed]) / 10); // 0.1 km/h
    s.gx.push(col.gx >= 0 ? (num(f[col.gx]) - 1000) / 100 : NaN); // lateral g
    s.gy.push(col.gy >= 0 ? (num(f[col.gy]) - 1000) / 100 : NaN); // longitudinal g, + = braking
    s.hdg.push(col.hdg >= 0 ? num(f[col.hdg]) / 100 : NaN);
    s.t1.push(col.t1 >= 0 ? num(f[col.t1]) : NaN);
    s.t2.push(col.t2 >= 0 ? num(f[col.t2]) : NaN);
    s.lat.push(lat > 1 || lat < -1 ? lat : NaN);
    s.lon.push(Number.isFinite(lon) && lon !== 0 ? lon : NaN);
  }
  fillGaps(s.lat);
  fillGaps(s.lon);
  return { samples: s, n: s.spd.length, headerLapMs: Number.isFinite(headerLapMs) && headerLapMs > 1000 ? headerLapMs : null };
}

function fillGaps(a) {
  let last = NaN;
  for (let i = 0; i < a.length; i++) {
    if (Number.isFinite(a[i])) last = a[i];
    else a[i] = last;
  }
  last = NaN;
  for (let i = a.length - 1; i >= 0; i--) {
    if (Number.isFinite(a[i])) last = a[i];
    else a[i] = last;
  }
}

// Session summary: a metadata line, then "lap,time lap,time partiel 1,..." table.
export function parseSummary(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length);
  const hi = lines.findIndex((l) => /^lap\s*,\s*time lap/i.test(l));
  if (hi < 0) return null;
  const meta = {};
  if (hi > 0) {
    const m = lines[0].split(',').map((s) => s.trim());
    meta.date = m[0];
    meta.time = m[1];
    meta.logger = m[11];
    meta.driver = [m[5], m[4]].filter(Boolean).map(cap).join(' ');
    meta.className = m[19];
    meta.sessionType = m[20];
  }
  const header = lines[hi].split(',').map((s) => s.trim().toLowerCase());
  const h = (name) => header.indexOf(name);
  const laps = [];
  for (let i = hi + 1; i < lines.length; i++) {
    const f = lines[i].split(',');
    const lap = parseInt(f[0], 10);
    if (!Number.isFinite(lap)) continue;
    const partials = [];
    for (let p = 1; p <= 6; p++) {
      const v = num(f[h('time partiel ' + p)]);
      if (v > 0) partials.push(v / 1000);
    }
    laps.push({
      lap,
      time: num(f[h('time lap')]) / 1000,
      partials,
      minRpm: num(f[h('min rpm')]),
      maxRpm: num(f[h('max rpm')]),
      minSpeed: num(f[h('min speed gps')]) / 10,
      maxSpeed: num(f[h('max speed gps')]) / 10,
      maxT1: num(f[h('max t1')]),
      maxT2: num(f[h('max t2')]),
      maxEgt: num(f[h('max egt')]),
    });
  }
  return { meta, laps };
}

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s;
}

export function parseMeteo(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([^:]+?)\s*:\s*(.+?)\s*$/);
    if (m) out[m[1].trim()] = m[2].trim();
  }
  return out;
}

export function parseProjection(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const f = line.split(';');
    const k = (f[0] || '').trim().toLowerCase();
    if (k === 'latitude reference' && out.lat == null) out.lat = num(f[1]);
    if (k === 'longitude reference' && out.lon == null) out.lon = num(f[1]);
    if (k === 'orientation reference' && out.hdg == null) out.hdg = num(f[1]);
  }
  return Number.isFinite(out.lat) && Number.isFinite(out.lon) ? out : null;
}

// files: array of { name, text }. Returns the raw session.
export function parseSession(files) {
  const session = { laps: {}, theoretical: null, summary: null, meteo: null, ref: null, software: null, engineCounters: null, fileNames: [] };
  for (const { name, text } of files) {
    const b = base(name);
    if (!b || b.startsWith('._') || name.includes('__MACOSX')) continue;
    session.fileNames.push(b);
    const lower = b.toLowerCase();
    const lapM = b.match(/^LAP_(\d+)_.*\.csv$/i);
    if (lapM) {
      const lap = parseLapCsv(text);
      if (lap) session.laps[parseInt(lapM[1], 10)] = lap;
    } else if (lower.startsWith('lap_theorique')) {
      session.theoretical = parseLapCsv(text);
    } else if (lower.startsWith('meteo')) {
      session.meteo = parseMeteo(text);
    } else if (lower.startsWith('projection_orthogonale')) {
      session.ref = parseProjection(text);
    } else if (lower.startsWith('temps_moteur')) {
      session.engineCounters = text
        .split(/\r?\n/)
        .map((l) => l.split(','))
        .filter((f) => /^moteur/i.test(f[0] || '') && num(f[2]) > 0)
        .map((f) => ({ name: f[0].trim().replace(/^Moteur/i, 'Engine'), value: num(f[2]) }));
    } else if (lower.startsWith('info software')) {
      session.software = text.trim().replace(/\s+/g, ' ');
    } else if (lower.endsWith('.csv') && /^lap\s*,\s*time lap/im.test(text)) {
      session.summary = parseSummary(text);
    }
  }
  return session;
}

// Browser/Node helper: read a JSZip instance into { name, text } list.
export async function readZip(zip) {
  const files = [];
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  for (const f of entries) {
    const lower = f.name.toLowerCase();
    if (!/\.(csv|txt)$/.test(lower)) continue;
    files.push({ name: f.name, text: await f.async('string') });
  }
  return files;
}
