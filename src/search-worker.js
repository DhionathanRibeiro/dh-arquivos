// Índice da busca em todo o computador (Ctrl+Shift+F).
// Roda num processo separado que o app encerra quando a busca fica parada:
// assim a memória do índice volta inteira para o Windows.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const INDEX_VERSION = 1;

// Pastas que só têm arquivos do sistema ou de programas (ninguém procura nada lá)
const SKIP_ANYWHERE = new Set([
  'node_modules', '.git', '.svn', '__pycache__', '.cache', '.gradle', '.npm', '.nuget', '.vs', '.idea',
  '$recycle.bin', 'system volume information', '$windows.~ws', '$windows.~bt', '$sysreset', '$winreagent',
  'windowsapps', 'winsxs', 'config.msi', 'msocache', 'recovery', 'perflogs', 'shadercache', 'crashdumps',
]);
const SKIP_AT_ROOT = new Set(['windows', 'programdata', 'boot', 'intel', 'amd', 'nvidia', 'drivers', 'onedrivetemp']);
const SKIP_EXT = new Set([
  '.dll', '.mui', '.sys', '.pyc', '.pyo', '.pyd', '.cat', '.manifest', '.etl', '.pf', '.tmp', '.cache',
  '.lock', '.db-wal', '.db-shm', '.ldb', '.so', '.lib', '.obj', '.pdb', '.ilk', '.tlog', '.nls', '.dat',
]);

const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ---------- Construção do índice ----------

function rootsToIndex(home) {
  const roots = [];
  for (let c = 67; c <= 90; c++) {
    const r = String.fromCharCode(c) + ':\\';
    try { fs.accessSync(r); roots.push(r); } catch { /* sem disco */ }
  }
  // Atalhos do menu Iniciar ficam numa pasta que é pulada: entram à parte para achar programas
  const extra = [
    'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs',
    home && path.join(home, 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ].filter((p) => p && fs.existsSync(p));
  return { roots, extra };
}

function skipDir(parent, name, isRoot) {
  const n = name.toLowerCase();
  // Pastas começadas por "$" ou "." são do sistema ou temporárias (ex.: cópia criptografada do Google Drive)
  if (SKIP_ANYWHERE.has(n) || n.startsWith('$') || n.startsWith('.')) return true;
  if (isRoot && SKIP_AT_ROOT.has(n)) return true;
  if (n === 'appdata' && /^[a-z]:\\users\\[^\\]+$/i.test(parent)) return true;
  return false;
}

async function build(home, onProgress) {
  const t0 = Date.now();
  const { roots, extra } = rootsToIndex(home);
  const dirs = [];          // caminhos das pastas
  const names = [];         // nome de cada item
  const dirOf = [];         // pasta de cada item (índice em dirs)
  const isDir = [];         // 1 = pasta
  const queue = [];
  const addDir = (p) => { dirs.push(p); queue.push({ p, id: dirs.length - 1, root: false }); };
  for (const r of [...roots, ...extra]) { dirs.push(r); queue.push({ p: r, id: dirs.length - 1, root: roots.includes(r) }); }

  let running = 0, lastReport = 0;
  await new Promise((done) => {
    const pump = () => {
      while (running < 24 && queue.length) {
        const job = queue.shift();
        running++;
        fsp.readdir(job.p, { withFileTypes: true }).then((ents) => {
          for (const e of ents) {
            if (e.isSymbolicLink()) continue;
            const dir = e.isDirectory();
            if (dir ? skipDir(job.p, e.name, job.root) : SKIP_EXT.has(path.extname(e.name).toLowerCase())) continue;
            if (!dir && (e.name === 'desktop.ini' || e.name === 'thumbs.db')) continue;
            names.push(e.name); dirOf.push(job.id); isDir.push(dir ? 1 : 0);
            if (dir) addDir(path.join(job.p, e.name));
          }
        }).catch(() => {}).finally(() => {
          running--;
          if (onProgress && names.length - lastReport > 20000) { lastReport = names.length; onProgress(names.length); }
          if (!queue.length && !running) done(); else pump();
        });
      }
    };
    pump();
  });

  return {
    version: INDEX_VERSION, built: Date.now(), ms: Date.now() - t0,
    dirs, names: names.join('\n'), dirOf: Buffer.from(new Uint32Array(dirOf).buffer).toString('base64'),
    isDir: Buffer.from(Uint8Array.from(isDir)).toString('base64'),
  };
}

// ---------- Índice carregado na memória ----------

let idx = null;

// Posição de cada nome dentro de um texto com um nome por linha
function lineStarts(text, count) {
  const starts = new Uint32Array(count + 1);
  let pos = 0;
  for (let i = 0; i < count; i++) {
    starts[i] = pos;
    const j = text.indexOf('\n', pos);
    pos = j < 0 ? text.length + 1 : j + 1;
  }
  starts[count] = text.length + 1;
  return starts;
}

// Os nomes ficam em dois textos corridos (original e sem acentos/minúsculo), sem um objeto por arquivo:
// é o que deixa 400 mil itens em poucos MB
function prepare(raw) {
  const b1 = Buffer.from(raw.dirOf, 'base64'), b2 = Buffer.from(raw.isDir, 'base64');
  const count = b2.length;
  const folded = fold(raw.names);
  return {
    built: raw.built, count, dirs: raw.dirs, names: raw.names, folded,
    starts: lineStarts(folded, count), nameStarts: lineStarts(raw.names, count),
    dirOf: new Uint32Array(b1.buffer.slice(b1.byteOffset, b1.byteOffset + b1.length)), isDir: new Uint8Array(b2.buffer, b2.byteOffset, b2.length),
    foldedDirs: new Map(),
  };
}

async function load(file) {
  if (idx) return idx;
  try {
    const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
    if (raw.version !== INDEX_VERSION) return null;
    idx = prepare(raw);
    global.gc?.(); // devolve na hora a memória usada para ler o arquivo
  } catch { idx = null; }
  return idx;
}

function entryAt(offset) {
  let lo = 0, hi = idx.count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (idx.starts[mid] <= offset) lo = mid; else hi = mid - 1;
  }
  return lo;
}

function foldedDir(id) {
  let f = idx.foldedDirs.get(id);
  if (f === undefined) { f = fold(idx.dirs[id]); idx.foldedDirs.set(id, f); }
  return f;
}

const WORD_BREAK = new Set([' ', '_', '-', '.', '(', '[', '+', '&', ',']);

function score(name, fname, dirPath, isFolder, tokens, q) {
  const stem = fname.replace(/\.[^.]+$/, '');
  let s = 0;
  if (stem === q || fname === q) s += 110; // nome idêntico ao digitado sempre vem antes de "começa com"
  else if (fname.startsWith(q)) s += 40;
  for (const t of tokens) {
    const i = fname.indexOf(t);
    if (i === 0) s += 30;
    else if (i > 0 && WORD_BREAK.has(fname[i - 1])) s += 22;
    else if (i > 0) s += 6;
    else s -= 4; // só aparece no caminho
  }
  const d = dirPath.toLowerCase();
  if (/^[a-z]:\\users\\/.test(d) || !d.startsWith('c:')) s += 14;
  if (/\\(program files|program files \(x86\)|steam|steamapps|epic games|site-packages|resources|locales|appcache|adobe \w)/.test(d)) s -= 60;
  // Atalhos do menu Iniciar = programas instalados: aparecem na frente, como no Spotlight
  if (/start menu\\programs/.test(d)) s += fname.endsWith('.lnk') ? 100 : 10;
  if (isFolder) s += 6;
  s -= Math.min(name.length, 80) * 0.25;
  s -= (d.match(/\\/g)?.length || 0) * 0.8;
  return s;
}

// extra: caminhos novos vistos depois da última construção (ainda fora do índice)
function query(q, extra = [], limit = 60) {
  const t0 = Date.now();
  const fq = fold(q.trim());
  const tokens = fq.split(/\s+/).filter(Boolean);
  if (!tokens.length || !idx) return { items: [], ms: 0 };
  const main = tokens.reduce((a, b) => (b.length > a.length ? b : a));
  const rest = tokens.filter((t) => t !== main);
  const hits = [];
  const seen = new Set();
  const consider = (i) => {
    if (seen.has(i)) return;
    seen.add(i);
    const fname = idx.folded.slice(idx.starts[i], idx.starts[i + 1] - 1);
    const dirId = idx.dirOf[i];
    if (rest.length) {
      for (const t of rest) if (!fname.includes(t) && !foldedDir(dirId).includes(t)) return;
    }
    const name = idx.names.slice(idx.nameStarts[i], idx.nameStarts[i + 1] - 1), dir = idx.dirs[dirId];
    hits.push({ name, dir, isDir: !!idx.isDir[i], s: score(name, fname, dir, !!idx.isDir[i], tokens, fq) });
  };
  let p = idx.folded.indexOf(main);
  let scanned = 0;
  while (p >= 0 && scanned < 40000) {
    const i = entryAt(p);
    consider(i);
    scanned++;
    p = idx.folded.indexOf(main, idx.starts[i + 1]);
  }
  const known = new Set();
  for (const full of extra) {
    const name = path.basename(full), fname = fold(name), dir = path.dirname(full);
    if (!tokens.every((t) => fname.includes(t) || fold(dir).includes(t))) continue;
    known.add(full.toLowerCase());
    hits.push({ name, dir, isDir: null, s: score(name, fname, dir, false, tokens, fq) + 5 });
  }
  hits.sort((a, b) => b.s - a.s);
  const out = [];
  const dedupe = new Set();
  for (const h of hits) {
    const full = path.join(h.dir, h.name);
    const key = full.toLowerCase();
    if (dedupe.has(key)) continue;
    dedupe.add(key);
    out.push({ name: h.name, path: full, dir: h.dir, isDir: h.isDir });
    if (out.length >= limit * 2) break;
  }
  return { items: out, total: hits.length, capped: scanned >= 40000, ms: Date.now() - t0, known: known.size };
}

// Confere se ainda existe e completa tamanho e data (itens apagados somem da lista)
async function withStats(items, limit) {
  const got = await Promise.all(items.map(async (it) => {
    try {
      const st = await fsp.stat(it.path);
      return { ...it, isDir: st.isDirectory(), size: st.isDirectory() ? null : st.size, mtime: st.mtimeMs };
    } catch { return null; }
  }));
  return got.filter(Boolean).slice(0, limit);
}

module.exports = { build, prepare, query, withStats, fold, _set: (x) => { idx = x; } };

// ---------- Conversa com o app ----------

if (process.parentPort) {
  const send = (m) => process.parentPort.postMessage(m);
  let file = null, home = null, building = null;
  const writeIndex = async (raw) => {
    const tmp = `${file}.tmp`;
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(tmp, JSON.stringify(raw));
    await fsp.rename(tmp, file);
  };
  process.parentPort.on('message', async ({ data: m }) => {
    if (m.type === 'init') { file = m.file; home = m.home; return; }
    if (m.type === 'build') {
      if (!building) {
        building = build(home, (count) => send({ type: 'progress', count })).then(async (raw) => {
          await writeIndex(raw);
          idx = prepare(raw);
          global.gc?.();
          send({ type: 'built', count: idx.count, built: idx.built, ms: raw.ms });
        }).catch((err) => send({ type: 'built', error: String(err) })).finally(() => { building = null; });
      }
      return;
    }
    if (m.type === 'load') { await load(file); return; }
    if (m.type === 'query') {
      await load(file);
      if (!idx) return send({ type: 'result', id: m.id, items: [], missing: true, building: !!building });
      const r = query(m.q, m.extra, m.limit || 60);
      const items = await withStats(r.items, m.limit || 60);
      send({ type: 'result', id: m.id, items, total: r.total, ms: Date.now() - (m.t || Date.now()), count: idx.count, built: idx.built, building: !!building });
    }
  });
}
