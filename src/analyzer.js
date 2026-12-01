// Analisa um disco inteiro: quanto espaço cada tipo de conteúdo ocupa e onde dá para liberar espaço
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const EXT = {
  'Vídeos': ['.mp4', '.mov', '.avi', '.mkv', '.wmv', '.m4v', '.webm', '.mts', '.m2ts', '.flv', '.braw', '.r3d', '.mxf'],
  'Fotos': ['.png', '.jpg', '.jpeg', '.heic', '.webp', '.gif', '.bmp', '.svg', '.tif', '.tiff', '.raw', '.cr2', '.cr3', '.nef', '.arw', '.dng', '.orf', '.rw2'],
  'Músicas': ['.mp3', '.wav', '.flac', '.aac', '.m4a', '.ogg', '.wma', '.aiff', '.aif'],
  'Documentos': ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.ppt', '.pptx', '.txt', '.rtf', '.md', '.html',
    '.psd', '.psb', '.ai', '.prproj', '.aep', '.xd', '.fig', '.blend', '.indd', '.drp', '.lrcat', '.ttf', '.otf'],
  'Downloads': ['.zip', '.rar', '.7z', '.iso', '.msi', '.crdownload', '.part', '.tar', '.gz'],
};
const APP_EXTS = new Set(['.exe', '.dll', '.pyd', '.so', '.sys', '.jar', '.node', '.lib', '.ocx', '.msix', '.appx']);
const PAK_EXTS = new Set(['.bik', '.bk2', '.xwb', '.xsb', '.xex', '.xbpf', '.pak', '.vpk', '.forge', '.assets', '.ucas', '.utoc', '.bundle', '.wad', '.bsa', '.ba2', '.rpf', '.cpk', '.arc']);
const ARCHIVE_EXTS = new Set(['.zip', '.rar', '.7z']);
const PARTIAL_EXTS = new Set(['.crdownload', '.part', '.partial', '.download']);
const extToCat = new Map();
for (const [cat, exts] of Object.entries(EXT)) for (const e of exts) extToCat.set(e, cat);

// Pastas que só agrupam outras (descemos um nível para achar o "projeto" ou "jogo" de verdade)
const CONTAINER = /^(program files|program files \(x86\)|programdata|steam|steamlibrary|steamapps|common|games|jogos|riot games|epic games|xboxgames|ea games|ubisoft|gog games|users|usuários)$/i;
const GAME_CONTAINER = /^(steamapps|common|games|jogos|riot games|epic games|xboxgames|ea games|ubisoft|gog games)$/i;
const APP_CONTAINER = /^(program files|program files \(x86\)|programdata)$/i;
// Dentro do perfil do usuário: AppData guarda dados e caches de programas
const APPDATA_CONTAINER = /^(appdata|local|locallow|roaming|packages|programs)$/i;
const GAME_NAME = /^(steam|steamlibrary|riot games|epic games|xboxgames|battle\.net|rockstar games|origin games|ea games|gog galaxy|\.minecraft|minecraft)$/i;
// Nomes que costumam ser de jogos baixados (ports, repacks, DLCs)
const GAME_HINT = /\bdlcs?\b|\bpc port\b|repack|fitgirl|dodi|\bgame\b|\bjogo\b/i;
// Pastas do Windows na raiz do disco
const SYSTEM_ROOT = /^(windows|\$winreagent|\$sysreset|\$windows\.~bt|\$windows\.~ws|recovery|perflogs|boot|windows\.old)$/i;
const CACHE_DIR = /^(cache|caches|code cache|gpucache|cache_data|cachestorage|shadercache|dxcache|glcache|grshadercache|media cache|media cache files|crashpad|crashdumps|framethumbnail|service worker)$/i;
const SKIP = new Set(['$recycle.bin', 'system volume information', 'config.msi']);

// Mude este número quando a forma de classificar mudar: análises antigas são refeitas
const ANALYSIS_VERSION = 3;
const CATS = ['Jogos', 'Vídeos', 'Fotos', 'Aplicativos', 'Músicas', 'Downloads', 'Documentos', 'Sistema', 'Outros'];

function fileCategory(name, ext, dirName) {
  if (ext === '.exe') {
    if (/setup|install|instalador|installer/i.test(name) || /^downloads?$/i.test(dirName)) return 'Downloads';
    return 'Aplicativos';
  }
  if (APP_EXTS.has(ext)) return 'Aplicativos';
  return extToCat.get(ext) || 'Outros';
}

// Nome do programa dono de uma pasta dentro de AppData / ProgramData / Program Files
function appNameOf(p) {
  const parts = p.split(path.sep);
  const i = parts.findIndex((x, k) => k > 0 && /^(local|locallow|roaming|programdata|program files|program files \(x86\))$/i.test(x));
  return i >= 0 && parts[i + 1] && i + 1 < parts.length - 1 ? parts[i + 1] : path.basename(path.dirname(p));
}

function pushTop(list, item, max) {
  if (list.length < max) { list.push(item); list.sort((a, b) => b.size - a.size); return; }
  if (item.size <= list[list.length - 1].size) return;
  list[list.length - 1] = item;
  list.sort((a, b) => b.size - a.size);
}

async function dirSizeQuick(dir) {
  let size = 0, count = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let ents;
    try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) { try { size += (await fsp.stat(p)).size; count++; } catch { /* sem acesso */ } }
    }
  }
  return { size, count };
}

async function analyzeDrive(root, onProgress, token) {
  const started = Date.now();
  let capacity = null, free = null;
  try {
    const st = await fsp.statfs(root);
    capacity = st.blocks * st.bsize;
    free = st.bavail * st.bsize;
  } catch { /* sem informação do disco */ }
  const used = capacity != null ? capacity - free : null;

  const now = new Date();
  const monthKeys = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    monthKeys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const months = Object.fromEntries(monthKeys.map((k) => [k, 0]));

  const buckets = new Map();
  const dirPaths = new Set();
  const dupMap = new Map();
  const archives = [], partials = [], installers = [];
  const caches = new Map(), temps = new Map();
  let files = 0, dirs = 0, bytes = 0, emptyDirs = 0, looseRoot = 0;
  let lastTick = 0, current = root;

  const newBucket = (p, name, opts) => ({ path: p, name, size: 0, files: 0, cat: {}, catCount: {}, top: {}, otherExt: {}, game: false, app: false, loose: false, sig: { dll: 0, exe: 0, bin: 0, pak: 0, engine: false }, ...opts });
  const looseBucket = (dir) => {
    const key = dir.toLowerCase();
    if (!buckets.has(key)) buckets.set(key, newBucket(dir, dir === root ? 'Arquivos soltos na raiz' : `Arquivos soltos em ${path.basename(dir)}`, { loose: true }));
    return buckets.get(key);
  };

  async function processDir(job) {
    const { dir, bucket, gameCtx, appCtx, profile, cacheRoot, tempRoot } = job;
    if (token.cancelled) return;
    current = dir;
    let ents;
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    dirs++;
    if (!ents.length) emptyDirs++;
    const fileEnts = [];
    const dirLower = dir.toLowerCase();
    const inUsers = /^(users|usuários)$/i.test(path.basename(dir)) && path.dirname(dir) === root;
    for (const e of ents) {
      const lower = e.name.toLowerCase();
      if (e.isDirectory()) {
        if (SKIP.has(lower) && dir === root) continue;
        const p = path.join(dir, e.name);
        dirPaths.add(p.toLowerCase());
        // Caches e temporários dentro de dados de programas
        const isApp = appCtx || (bucket && bucket.app);
        const child = {
          dir: p, bucket, gameCtx, appCtx, profile,
          cacheRoot: cacheRoot || (isApp && CACHE_DIR.test(e.name) ? p : null),
          tempRoot: tempRoot || ((lower === 'temp' || lower === 'tmp') && (/\\windows$/.test(dirLower) || /\\appdata\\local$/.test(dirLower)) ? p : null),
        };
        if (bucket) {
          if (lower === 'easyanticheat' || lower === 'battleye' || (lower === 'binaries' && dirLower.includes('engine'))) bucket.sig.engine = true;
          queue.push(child);
        } else if (dir === root && SYSTEM_ROOT.test(e.name)) {
          const b = newBucket(p, e.name, { sys: true });
          buckets.set(p.toLowerCase(), b);
          queue.push({ ...child, bucket: b });
        } else if (inUsers || (profile && APPDATA_CONTAINER.test(e.name)) || (appCtx && APPDATA_CONTAINER.test(e.name))) {
          // Perfil do usuário e AppData: desce mais um nível
          queue.push({ ...child, profile: true, appCtx: appCtx || (!inUsers && APPDATA_CONTAINER.test(e.name)) });
        } else if (CONTAINER.test(e.name)) {
          queue.push({ ...child, gameCtx: gameCtx || GAME_CONTAINER.test(e.name), appCtx: appCtx || APP_CONTAINER.test(e.name) });
        } else {
          const b = newBucket(p, e.name, { game: gameCtx || GAME_NAME.test(e.name) || GAME_HINT.test(e.name), app: appCtx });
          buckets.set(p.toLowerCase(), b);
          queue.push({ ...child, bucket: b });
        }
      } else if (e.isFile()) fileEnts.push(e);
    }
    if (!fileEnts.length) return;
    const target = bucket || looseBucket(dir);
    if (dir === root) looseRoot += fileEnts.length;
    const dirName = path.basename(dir);
    for (let i = 0; i < fileEnts.length; i += 48) {
      await Promise.all(fileEnts.slice(i, i + 48).map(async (e) => {
        const p = path.join(dir, e.name);
        let st;
        try { st = await fsp.stat(p); } catch { return; }
        const size = st.size, ext = path.extname(e.name).toLowerCase(), lower = e.name.toLowerCase();
        files++; bytes += size;
        if (cacheRoot) caches.set(cacheRoot, (caches.get(cacheRoot) || 0) + size);
        if (tempRoot) temps.set(tempRoot, (temps.get(tempRoot) || 0) + size);
        const cat = fileCategory(e.name, ext, dirName);
        target.size += size; target.files++;
        target.cat[cat] = (target.cat[cat] || 0) + size;
        target.catCount[cat] = (target.catCount[cat] || 0) + 1;
        if (cat === 'Outros') target.otherExt[ext || '(sem extensão)'] = (target.otherExt[ext || '(sem extensão)'] || 0) + size;
        pushTop(target.top[cat] ||= [], { path: p, name: e.name, size }, 8);
        if (APP_EXTS.has(ext)) { target.sig.bin += size; if (ext === '.dll') target.sig.dll++; if (ext === '.exe') target.sig.exe++; }
        if (PAK_EXTS.has(ext)) target.sig.pak += size;
        if (lower === 'steam_api64.dll' || lower === 'steam_api.dll' || lower === 'unityplayer.dll' || lower === 'gameassembly.dll' || lower === 'eossdk-win64-shipping.dll') target.sig.engine = true;
        const mk = `${st.mtime.getFullYear()}-${String(st.mtime.getMonth() + 1).padStart(2, '0')}`;
        if (mk in months) months[mk] += size;
        if (size >= 20 * 1024 * 1024) {
          const k = `${size}|${lower}`;
          const arr = dupMap.get(k);
          if (arr) arr.push(p); else dupMap.set(k, [p]);
        }
        if (ARCHIVE_EXTS.has(ext) && size >= 1024 * 1024) archives.push({ path: p, name: e.name, size, bucket: target });
        if (PARTIAL_EXTS.has(ext)) partials.push({ path: p, name: e.name, size });
        if ((ext === '.msi' || (ext === '.exe' && cat === 'Downloads')) && !target.game) installers.push({ path: p, name: e.name, size, bucket: target });
      }));
    }
    const t = Date.now();
    if (t - lastTick > 200) {
      lastTick = t;
      onProgress({ files, dirs, bytes, used, current });
    }
  }

  const queue = [{ dir: root, bucket: null, gameCtx: false, appCtx: false }];
  await new Promise((resolve) => {
    let active = 0;
    const pump = () => {
      if (token.cancelled) { if (!active) resolve(); return; }
      while (active < 48 && queue.length) {
        const job = queue.pop();
        active++;
        processDir(job).catch(() => {}).finally(() => {
          active--;
          if (!queue.length && !active) resolve(); else pump();
        });
      }
    };
    pump();
  });
  if (token.cancelled) return null;

  // Decide se cada pasta principal é um jogo, um aplicativo ou conteúdo comum
  for (const b of buckets.values()) {
    if (b.loose) continue;
    if (b.sys) { b.kind = 'Sistema'; continue; }
    // Programas comuns (Chrome, Electron…) também têm .pak, então em pastas de programas só vale o nome ou o motor do jogo
    if (b.game || b.sig.engine || (!b.app && b.sig.pak > 300 * 1024 * 1024)) { b.kind = 'Jogos'; continue; }
    if (b.app || b.sig.dll >= 15 || (b.sig.exe > 0 && b.sig.bin > b.size * 0.25 && b.size > 5 * 1024 * 1024)) b.kind = 'Aplicativos';
  }

  const cats = Object.fromEntries(CATS.map((c) => [c, { size: 0, count: 0, folders: [], files: [], otherExt: {}, items: 0 }]));
  const folderList = [];
  for (const b of buckets.values()) {
    if (!b.size) continue;
    if (b.kind) {
      const c = cats[b.kind];
      c.size += b.size; c.count += b.files; c.items++;
      c.folders.push({ path: b.path, name: b.name, size: b.size });
      for (const list of Object.values(b.top)) for (const f of list) pushTop(c.files, f, 10);
    } else {
      for (const [cat, sz] of Object.entries(b.cat)) {
        const c = cats[cat];
        c.size += sz; c.count += b.catCount[cat];
        if (sz > 0) c.folders.push({ path: b.path, name: b.name, size: sz, loose: b.loose });
        for (const f of b.top[cat] || []) pushTop(c.files, f, 10);
      }
      for (const [ext, sz] of Object.entries(b.otherExt)) cats['Outros'].otherExt[ext] = (cats['Outros'].otherExt[ext] || 0) + sz;
    }
    if (!b.loose) {
      const main = b.kind || Object.entries(b.cat).sort((x, y) => y[1] - x[1])[0]?.[0] || 'Outros';
      folderList.push({ path: b.path, name: b.name, size: b.size, cat: main, files: b.files });
    }
  }
  for (const c of Object.values(cats)) {
    c.folders.sort((a, b) => b.size - a.size);
    c.folders = c.folders.slice(0, 8);
    c.otherExt = Object.entries(c.otherExt).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([ext, size]) => ({ ext, size }));
  }
  folderList.sort((a, b) => b.size - a.size);

  // Onde dá para liberar espaço
  const strip = (n) => n.replace(/\.(zip|rar|7z)$/i, '').replace(/\s*\(\d+\)$/, '').trim().toLowerCase();
  const extracted = [];
  for (const a of archives) {
    if (a.bucket.kind === 'Jogos' || a.bucket.kind === 'Aplicativos') continue;
    const base = strip(a.name);
    const dir = path.dirname(a.path);
    const candidates = [path.join(dir, base), path.join(root, base), path.join(path.dirname(dir), base)].map((x) => x.toLowerCase());
    const hit = candidates.find((c) => dirPaths.has(c));
    if (hit) extracted.push({ path: a.path, name: a.name, size: a.size, folder: hit });
  }
  extracted.sort((a, b) => b.size - a.size);

  const dupGroups = [...dupMap.entries()].filter(([, ps]) => ps.length > 1)
    .map(([k, ps]) => ({ name: path.basename(ps[0]), size: +k.split('|')[0], paths: ps }))
    .sort((a, b) => b.size * (b.paths.length - 1) - a.size * (a.paths.length - 1));
  const dupWasted = dupGroups.reduce((s, g) => s + g.size * (g.paths.length - 1), 0);

  partials.sort((a, b) => b.size - a.size);
  installers.sort((a, b) => b.size - a.size);
  const recycle = await dirSizeQuick(path.join(root, '$RECYCLE.BIN'));
  const toList = (m) => [...m.entries()].filter(([, size]) => size > 0)
    .map(([p, size]) => ({ path: p, name: `${appNameOf(p)} › ${path.basename(p)}`, size }))
    .sort((a, b) => b.size - a.size);
  const cacheList = toList(caches), tempList = toList(temps);

  return {
    version: ANALYSIS_VERSION, root, scannedAt: Date.now(), durationMs: Date.now() - started,
    capacity, free, used, total: bytes, files, dirs, emptyDirs, looseRoot,
    cats,
    months: monthKeys.map((k) => ({ key: k, size: months[k] })),
    folders: folderList.slice(0, 10),
    extracted: extracted.slice(0, 30), extractedTotal: extracted.reduce((s, x) => s + x.size, 0),
    duplicates: dupGroups.slice(0, 30), dupWasted,
    partials: partials.slice(0, 30), partialTotal: partials.reduce((s, x) => s + x.size, 0),
    installers: installers.slice(0, 30).map(({ bucket, ...x }) => x), installerTotal: installers.reduce((s, x) => s + x.size, 0),
    recycle,
    caches: cacheList.slice(0, 30), cacheTotal: cacheList.reduce((s, x) => s + x.size, 0),
    temps: tempList.slice(0, 30), tempTotal: tempList.reduce((s, x) => s + x.size, 0),
  };
}

module.exports = { analyzeDrive, CATS };
