// DH Arquivos — criado por Dhionathan Ribeiro. © 2026 Dhionathan Ribeiro. Gratuito e de código aberto; PROIBIDA A VENDA (veja LICENSE).
// Feito para ajudar as pessoas a ter uma internet e um computador melhores. O autor não autoriza a venda em nenhum momento.
const { app, BrowserWindow, ipcMain, shell, nativeImage, clipboard, nativeTheme, dialog, globalShortcut, Tray, Menu, screen, utilityProcess } = require('electron');

// Mesmo app, três papéis: instalador (o .exe de instalação), desinstalador (--uninstall) ou o explorador
const SETUP = !!process.env.PORTABLE_EXECUTABLE_FILE || process.env.DH_SETUP === '1';
const UNINSTALL = process.argv.includes('--uninstall');
if (SETUP || UNINSTALL) { require('./installer').run({ uninstall: UNINSTALL }); return; }
const { pathToFileURL } = require('url');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { execFile } = require('child_process');

// Categorias usadas para ícones e para o botão "Organizar"
const CATEGORIES = {
  'Fotos': ['.png', '.jpg', '.jpeg', '.heic', '.webp', '.gif', '.bmp', '.svg', '.tif', '.tiff', '.raw', '.cr2', '.nef', '.arw', '.dng'],
  'Vídeos': ['.mp4', '.mov', '.avi', '.mkv', '.wmv', '.m4v', '.webm', '.mts', '.flv'],
  'Músicas': ['.mp3', '.wav', '.flac', '.aac', '.m4a', '.ogg', '.wma'],
  'Documentos': ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.ppt', '.pptx', '.txt', '.rtf', '.html', '.md'],
  'Projetos': ['.psd', '.ai', '.prproj', '.aep', '.xd', '.fig', '.blend', '.indd'],
  'Download': ['.zip', '.rar', '.7z', '.exe', '.msi', '.crdownload', '.iso', '.part'],
};
const THUMB_EXTS = new Set([...CATEGORIES['Fotos'], ...CATEGORIES['Vídeos']].filter(e => e !== '.svg'));
const HIDDEN_NAMES = new Set(['$recycle.bin', 'system volume information', 'desktop.ini', 'thumbs.db', 'config.msi', '$windows.~ws', 'pagefile.sys', 'swapfile.sys', 'hiberfil.sys', 'dumpstack.log.tmp']);

function categoryOf(name) {
  const ext = path.extname(name).toLowerCase();
  for (const [cat, exts] of Object.entries(CATEGORIES)) if (exts.includes(ext)) return cat;
  return null;
}

const settingsFile = () => path.join(app.getPath('userData'), 'config.json');
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}
function saveSettings(s) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}

// Se o app foi aberto por um terminal que já fechou, escrever no console dá EPIPE e trava tudo
for (const stream of [process.stdout, process.stderr]) stream?.on?.('error', () => {});

let win;
let lastOrganize = null; // { moves: [{ from, to }], created: [pastas criadas] } da última ação, para desfazer

// Abre (ou traz para frente) a janela principal; se vier um caminho, vai direto para ele
let pendingNav = null; // pasta que a janela nova deve abrir assim que terminar de carregar
ipcMain.handle('take-pending-nav', () => { const p = pendingNav; pendingNav = null; return p; });

function showMain(dir, select) {
  if (!win) {
    pendingNav = dir ? { dir, select } : null;
    createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (dir) win.webContents.send('navigate-to', dir, select);
}

function createWindow() {
  const settings = loadSettings();
  const dark = settings.theme === 'dark' || settings.theme === 'light' ? settings.theme === 'dark' : nativeTheme.shouldUseDarkColors;
  const b = settings.windowBounds || {};
  win = new BrowserWindow({
    width: b.width || 1280,
    height: b.height || 800,
    x: b.x, y: b.y,
    minWidth: 820,
    minHeight: 520,
    title: 'DH Arquivos',
    icon: ICON,
    backgroundColor: dark ? '#1c1c1e' : '#f2f2f7',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: dark ? '#f5f5f7' : '#1d1d1f', height: 52 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      plugins: true, // visualizador de PDF na pré-visualização
    },
  });
  win.setMenuBarVisibility(false);
  if (b.maximized) win.maximize();
  win.on('close', () => {
    const s = loadSettings();
    s.windowBounds = { ...(win.isMaximized() ? s.windowBounds : win.getBounds()), maximized: win.isMaximized() };
    saveSettings(s);
  });
  // Fechar a janela libera a memória dela; o app continua na bandeja para a busca (Ctrl+Shift+F)
  win.on('closed', () => {
    win = null;
    const s = loadSettings();
    if (!s.trayTipShown && tray) {
      tray.displayBalloon({ title: 'DH Arquivos continua aqui', content: 'Aperte Ctrl+Shift+F em qualquer tela para buscar no computador inteiro.', iconType: 'info' });
      saveSettings({ ...s, trayTipShown: true });
    }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}

// Só uma cópia do app aberta: abrir de novo apenas mostra a janela
if (!app.requestSingleInstanceLock()) app.exit(0);
app.setAppUserModelId('com.dhionathan.arquivos'); // mesmo id dos atalhos: avisos e barra de tarefas mostram o ícone certo
app.on('second-instance', () => showMain());

app.whenReady().then(() => {
  createTray();
  registerSearchShortcut();
  // Mesmo efeito da opção "Iniciar com o Windows" do menu da bandeja
  if (process.argv.includes('--iniciar-com-windows')) app.setLoginItemSettings({ name: 'DH Arquivos', openAtLogin: true, args: openAtLoginArgs() });
  if (!process.argv.includes('--hidden')) createWindow();
  scheduleIndex();
  watchForNewFiles();
});
app.on('window-all-closed', () => { /* continua na bandeja */ });
app.on('will-quit', () => { globalShortcut.unregisterAll(); searchProc?.kill(); });

// ---------- Leitura de pastas ----------

ipcMain.handle('list-dir', async (_e, dir) => {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const items = await Promise.all(entries.map(async (d) => {
    if (HIDDEN_NAMES.has(d.name.toLowerCase()) || d.name.startsWith('$')) return null;
    const full = path.join(dir, d.name);
    try {
      const st = await fsp.stat(full);
      const isDir = st.isDirectory();
      return {
        name: d.name,
        path: full,
        isDir,
        size: isDir ? null : st.size,
        mtime: st.mtimeMs,
        ext: isDir ? '' : path.extname(d.name).toLowerCase(),
        category: isDir ? null : categoryOf(d.name),
        thumb: !isDir && THUMB_EXTS.has(path.extname(d.name).toLowerCase()),
      };
    } catch { return null; }
  }));
  return items.filter(Boolean);
});

ipcMain.handle('get-drives', () => new Promise((resolve) => {
  const fallback = () => {
    const out = [];
    for (let c = 67; c <= 90; c++) {
      const root = String.fromCharCode(c) + ':\\';
      if (fs.existsSync(root)) out.push({ letter: String.fromCharCode(c), label: '', path: root });
    }
    resolve(out);
  };
  execFile('powershell.exe', ['-NoProfile', '-Command',
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Volume | ? DriveLetter | Select DriveLetter,FileSystemLabel,Size,SizeRemaining | ConvertTo-Json'],
  { windowsHide: true, timeout: 8000 }, (err, stdout) => {
    if (err) return fallback();
    try {
      let vols = JSON.parse(stdout);
      if (!Array.isArray(vols)) vols = [vols];
      resolve(vols
        .map(v => ({ letter: v.DriveLetter, label: v.FileSystemLabel || '', size: v.Size, free: v.SizeRemaining, path: v.DriveLetter + ':\\' }))
        .sort((a, b) => a.letter.localeCompare(b.letter)));
    } catch { fallback(); }
  });
}));

ipcMain.handle('get-places', () => {
  const p = (name) => { try { return app.getPath(name); } catch { return null; } };
  return [
    { name: 'Área de Trabalho', path: p('desktop'), icon: 'desktop' },
    { name: 'Downloads', path: p('downloads'), icon: 'download' },
    { name: 'Documentos', path: p('documents'), icon: 'doc' },
    { name: 'Imagens', path: p('pictures'), icon: 'photo' },
  ].filter(x => x.path && fs.existsSync(x.path));
});

// ---------- Miniaturas ----------

// Miniaturas numa fila de até 3 por vez: gerar dezenas de miniaturas de vídeo ao mesmo tempo
// ocupa o processo principal e deixa a janela lenta. Ao trocar de pasta, a fila antiga é descartada.
const thumbCache = new Map();
const thumbQueue = [];
let thumbRunning = 0;

function runThumbQueue() {
  while (thumbRunning < 3 && thumbQueue.length) {
    const job = thumbQueue.shift();
    thumbRunning++;
    nativeImage.createThumbnailFromPath(job.file, { width: 320, height: 320 })
      .then((img) => (img.isEmpty() ? null : img.toDataURL()))
      .catch(() => null)
      .then((url) => {
        thumbCache.set(job.key, url);
        // O app fica dias aberto na bandeja: guarda só as 400 miniaturas mais recentes
        if (thumbCache.size > 400) thumbCache.delete(thumbCache.keys().next().value);
        job.resolve(url);
      })
      .finally(() => { thumbRunning--; runThumbQueue(); });
  }
}

ipcMain.handle('thumb', (_e, file, mtime = 0) => {
  const key = `${file}|${mtime}`;
  if (thumbCache.has(key)) return thumbCache.get(key);
  return new Promise((resolve) => { thumbQueue.push({ file, key, resolve }); runThumbQueue(); });
});

ipcMain.handle('thumb-cancel', () => {
  for (const job of thumbQueue.splice(0)) job.resolve(null);
});

ipcMain.handle('file-icon', async (_e, file) => {
  try { return (await app.getFileIcon(file, { size: 'large' })).toDataURL(); } catch { return null; }
});

// ---------- Tamanho das pastas ----------

const sizeCache = new Map(); // caminho em minúsculas -> Promise<{ size, files }>
const sizeQueue = [];
let sizeRunning = 0;

function runSizeQueue() {
  while (sizeRunning < 3 && sizeQueue.length) {
    const job = sizeQueue.shift();
    sizeRunning++;
    walkSize(job.dir).then(job.resolve).finally(() => { sizeRunning--; runSizeQueue(); });
  }
}

// Soma o tamanho de todos os arquivos dentro da pasta (atalhos e junções não são seguidos)
async function walkSize(dir) {
  let size = 0, files = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (let i = 0; i < entries.length; i += 64) {
      await Promise.all(entries.slice(i, i + 64).map(async (e) => {
        const p = path.join(d, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile()) {
          try { size += (await fsp.stat(p)).size; files++; } catch { /* sem acesso */ }
        }
      }));
    }
  }
  return { size, files };
}

ipcMain.handle('dir-size', (_e, dir) => {
  const key = dir.toLowerCase();
  if (!sizeCache.has(key)) {
    sizeCache.set(key, new Promise((resolve) => { sizeQueue.push({ dir, resolve }); runSizeQueue(); }));
  }
  return sizeCache.get(key);
});

// Esquece os tamanhos já calculados dentro de uma pasta (e das pastas acima dela)
ipcMain.handle('clear-sizes', (_e, dir) => {
  const key = dir.toLowerCase().replace(/\\$/, '');
  for (const k of sizeCache.keys()) {
    if (k.startsWith(key) || key.startsWith(k.replace(/\\$/, ''))) sizeCache.delete(k);
  }
});

// ---------- Ações ----------

ipcMain.handle('open', (_e, p) => shell.openPath(p)); // devolve '' ou a mensagem de erro do Windows
ipcMain.handle('show-in-explorer', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('copy-path', (_e, p) => clipboard.writeText(p));
ipcMain.handle('trash', async (_e, paths) => { for (const p of paths) await shell.trashItem(p); });

ipcMain.handle('rename', async (_e, from, newName) => {
  const to = path.join(path.dirname(from), newName);
  const onlyCase = to.toLowerCase() === from.toLowerCase();
  if (fs.existsSync(to) && !onlyCase) throw new Error('Já existe um item com esse nome.');
  if (onlyCase) {
    // O Windows não diferencia maiúsculas: passa por um nome temporário
    const tmp = `${from}.dh-tmp-${process.pid}`;
    await fsp.rename(from, tmp);
    await fsp.rename(tmp, to);
    return to;
  }
  await fsp.rename(from, to);
  return to;
});

ipcMain.handle('new-folder', async (_e, dir) => {
  let name = 'Nova pasta', i = 2;
  while (fs.existsSync(path.join(dir, name))) name = `Nova pasta (${i++})`;
  await fsp.mkdir(path.join(dir, name));
  return path.join(dir, name);
});

function freeName(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let candidate = name, i = 2;
  while (fs.existsSync(path.join(dir, candidate))) candidate = `${base} (${i++})${ext}`;
  return path.join(dir, candidate);
}

async function movePath(from, to) {
  try {
    await fsp.rename(from, to);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fsp.cp(from, to, { recursive: true, errorOnExist: true });
    await fsp.rm(from, { recursive: true });
  }
}

// Mostra o que seria movido, sem mexer em nada
ipcMain.handle('organize-preview', async (_e, dir) => {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const groups = {};
  for (const d of entries) {
    if (!d.isFile() || HIDDEN_NAMES.has(d.name.toLowerCase())) continue;
    const cat = categoryOf(d.name);
    if (!cat) continue;
    (groups[cat] ||= []).push(d.name);
  }
  return groups;
});

ipcMain.handle('organize-apply', async (_e, dir, cats) => {
  const preview = {};
  for (const d of await fsp.readdir(dir, { withFileTypes: true })) {
    if (!d.isFile() || HIDDEN_NAMES.has(d.name.toLowerCase())) continue;
    const cat = categoryOf(d.name);
    if (cat && cats.includes(cat)) (preview[cat] ||= []).push(d.name);
  }
  const moved = [], errors = [], created = [];
  for (const [cat, names] of Object.entries(preview)) {
    const target = path.join(dir, cat);
    if (!fs.existsSync(target)) created.push(target);
    await fsp.mkdir(target, { recursive: true });
    for (const name of names) {
      const from = path.join(dir, name), to = freeName(target, name);
      try { await movePath(from, to); moved.push({ from, to }); } catch (err) { errors.push(`${name}: ${err.message}`); }
    }
  }
  lastOrganize = { moves: moved, created };
  return { moved: moved.length, errors };
});

// Move em duas etapas (primeiro para um nome temporário), para que trocas
// como "1.jpg" → "2.jpg" e "2.jpg" → "3.jpg" não se atropelem
async function moveInTwoSteps(pairs) {
  const done = [], errors = [];
  const staged = [];
  for (const { from, to } of pairs) {
    const tmp = path.join(path.dirname(from), `.dh-tmp-${process.pid}-${staged.length}-${path.basename(from)}`);
    try { await fsp.rename(from, tmp); staged.push({ from, to, tmp }); } catch (err) { errors.push(`${path.basename(from)}: ${err.message}`); }
  }
  for (const s of staged) {
    try {
      if (fs.existsSync(s.to)) throw new Error('já existe um item com esse nome');
      await movePath(s.tmp, s.to);
      done.push({ from: s.from, to: s.to });
    } catch (err) {
      errors.push(`${path.basename(s.from)}: ${err.message}`);
      await fsp.rename(s.tmp, s.from).catch(() => {});
    }
  }
  return { done, errors };
}

ipcMain.handle('organize-undo', async () => {
  if (!lastOrganize) return { restored: 0, errors: [], moves: [] };
  const { moves, created } = lastOrganize;
  const { done, errors } = await moveInTwoSteps(moves.map(({ from, to }) => ({ from: to, to: from })));
  // Remove as pastas que a organização criou, se ficaram vazias
  for (const d of created) {
    try { if (!(await fsp.readdir(d)).length) await fsp.rmdir(d); } catch { /* já não existe ou não está vazia */ }
  }
  lastOrganize = null;
  return { restored: done.length, errors, moves: done };
});

// Renomeia vários itens de uma vez: pairs = [{ from: caminho, name: novo nome }]
ipcMain.handle('batch-rename', async (_e, pairs) => {
  const sources = new Set(pairs.map((p) => p.from.toLowerCase()));
  const targets = new Set();
  for (const p of pairs) {
    if (/[\\/:*?"<>|]/.test(p.name) || !p.name.trim()) throw new Error(`Nome inválido: ${p.name}`);
    const to = path.join(path.dirname(p.from), p.name);
    const key = to.toLowerCase();
    if (targets.has(key)) throw new Error(`Dois itens ficariam com o nome “${p.name}”`);
    if (fs.existsSync(to) && !sources.has(key)) throw new Error(`Já existe “${p.name}” nesta pasta`);
    targets.add(key);
    p.to = to;
  }
  const changed = pairs.filter((p) => p.from !== p.to);
  const { done, errors } = await moveInTwoSteps(changed);
  lastOrganize = { moves: done, created: [] };
  return { renamed: done.length, errors, moves: done };
});

ipcMain.handle('can-undo', () => !!(lastOrganize && lastOrganize.moves.length));

// ---------- Copiar, recortar e colar ----------

// mode: 'copy' ou 'move'. Nunca sobrescreve: se o nome existir, vira "nome (2)"
ipcMain.handle('paste', async (_e, paths, dir, mode) => {
  const done = [], errors = [];
  for (const from of paths) {
    const name = path.basename(from);
    const inside = (dir.toLowerCase() + path.sep).startsWith(from.toLowerCase().replace(/\\$/, '') + path.sep);
    if (inside) { errors.push(`${name}: não dá para colocar uma pasta dentro dela mesma`); continue; }
    if (mode === 'move' && path.dirname(from).toLowerCase() === dir.toLowerCase()) continue;
    const to = freeName(dir, name);
    try {
      if (mode === 'move') await movePath(from, to);
      else await fsp.cp(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
      done.push({ from, to });
    } catch (err) { errors.push(`${name}: ${err.message}`); }
  }
  if (mode === 'move' && done.length) lastOrganize = { moves: done, created: [] };
  return { done: done.length, errors, moves: done };
});

// ---------- Arrastar para fora do app (Explorer, Premiere, CapCut…) ----------

// Ícone do arrasto: um quadrado azul arredondado de 32x32
const dragIcon = (() => {
  const size = 32, r = 7, buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = Math.max(r - x, x - (size - 1 - r), 0), dy = Math.max(r - y, y - (size - 1 - r), 0);
    const i = (y * size + x) * 4;
    buf[i] = 255; buf[i + 1] = 132; buf[i + 2] = 10; buf[i + 3] = dx * dx + dy * dy <= r * r ? 230 : 0; // BGRA
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
})();

ipcMain.on('start-drag', (e, paths, iconUrl) => {
  if (!paths?.length) return;
  const fromSpot = spot && e.sender === spot.webContents;
  let icon = dragIcon;
  if (iconUrl) {
    const img = nativeImage.createFromDataURL(iconUrl);
    if (!img.isEmpty()) icon = img.resize({ width: 64, quality: 'best' });
  }
  if (fromSpot) {
    // Durante o arrasto a busca fica quase invisível e deixa o mouse passar, para soltar na janela de trás
    spotDragging = true;
    spot.setOpacity(0.25);
    spot.setIgnoreMouseEvents(true);
  }
  e.sender.startDrag({ files: paths, file: paths[0], icon });
  if (fromSpot) {
    // No Windows o arrasto termina antes de startDrag voltar: o arquivo já foi solto
    spotDragging = false;
    spot.setIgnoreMouseEvents(false);
    spot.setOpacity(1);
    hideSpot();
  }
});

// ---------- Atualizar sozinho quando a pasta muda ----------

let watcher = null, watchTimer = null;
ipcMain.handle('watch-dir', (e, dir) => {
  if (watcher) { watcher.close(); watcher = null; }
  if (!dir) return;
  try {
    watcher = fs.watch(dir, { persistent: false }, () => {
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => { if (!e.sender.isDestroyed()) e.sender.send('dir-changed', dir); }, 500);
    });
    watcher.on('error', () => {});
  } catch { /* pasta que não pode ser observada */ }
});

// ---------- Pré-visualização ----------

ipcMain.handle('read-text', async (_e, file) => {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(200 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    const b = buf.subarray(0, bytesRead);
    // Detecta a codificação: UTF-16 (com marca), UTF-8 ou o padrão antigo do Windows (acentos do Bloco de Notas antigo)
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
  } finally { await fh.close(); }
});

ipcMain.handle('file-url', (_e, p) => pathToFileURL(p).href);

// ---------- Busca em subpastas ----------

let searchToken = null;
ipcMain.handle('search-deep', async (_e, dir, query, limit = 400) => {
  if (searchToken) searchToken.cancelled = true;
  const token = (searchToken = { cancelled: false });
  const norm = (x) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = norm(query);
  const out = [];
  const stack = [dir];
  let scanned = 0;
  while (stack.length && out.length < limit && !token.cancelled) {
    const d = stack.pop();
    let ents;
    try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (HIDDEN_NAMES.has(e.name.toLowerCase()) || e.name.startsWith('$')) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) stack.push(full);
      if (!norm(e.name).includes(q)) continue;
      try {
        const st = await fsp.stat(full);
        const isDir = st.isDirectory();
        const ext = isDir ? '' : path.extname(e.name).toLowerCase();
        out.push({
          name: e.name, path: full, isDir, size: isDir ? null : st.size, mtime: st.mtimeMs,
          ext, category: isDir ? null : categoryOf(e.name), thumb: !isDir && THUMB_EXTS.has(ext),
          where: path.relative(dir, d) || '.',
        });
      } catch { /* sem acesso */ }
      if (out.length >= limit) break;
    }
    if (++scanned % 200 === 0) await new Promise((r) => setImmediate(r));
  }
  return { items: out, cancelled: token.cancelled, truncated: out.length >= limit };
});

// ---------- Análise do disco (tela Início) ----------

const { analyzeDrive } = require('./analyzer');
let analyzeToken = null;
const analysisFile = (root) => path.join(app.getPath('userData'), 'analises', `${root[0].toUpperCase()}.json`);

ipcMain.handle('analyze-last', async (_e, root) => {
  try { return JSON.parse(await fsp.readFile(analysisFile(root), 'utf8')); } catch { return null; }
});

ipcMain.handle('analyze-start', async (e, root) => {
  if (analyzeToken) analyzeToken.cancelled = true;
  const token = (analyzeToken = { cancelled: false });
  const result = await analyzeDrive(root, (p) => {
    if (!token.cancelled && !e.sender.isDestroyed()) e.sender.send('analyze-progress', { root, ...p });
  }, token);
  if (analyzeToken === token) analyzeToken = null;
  if (!result) return null;
  await fsp.mkdir(path.dirname(analysisFile(root)), { recursive: true });
  await fsp.writeFile(analysisFile(root), JSON.stringify(result));
  return result;
});

ipcMain.handle('open-settings', (_e, uri) => { if (/^ms-settings:[a-z-]+$/.test(uri)) shell.openExternal(uri); });
ipcMain.handle('open-recycle', () => { execFile('explorer.exe', ['shell:RecycleBinFolder']); });

ipcMain.handle('analyze-cancel', () => { if (analyzeToken) analyzeToken.cancelled = true; });

// ---------- Personalização ----------

ipcMain.handle('title-bar', (_e, theme) => {
  if (win) win.setTitleBarOverlay({ color: '#00000000', symbolColor: theme === 'dark' ? '#f5f5f7' : '#1d1d1f', height: 52 });
});

// Copia a imagem escolhida para a pasta do app, assim o fundo continua mesmo se a foto mudar de lugar
ipcMain.handle('pick-wallpaper', async (e) => {
  const res = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Escolha uma imagem de fundo',
    properties: ['openFile'],
    filters: [{ name: 'Imagens', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'] }],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const src = res.filePaths[0];
  const dir = path.join(app.getPath('userData'), 'fundo');
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(dir, { recursive: true });
  const dest = path.join(dir, `fundo${path.extname(src).toLowerCase()}`);
  await fsp.copyFile(src, dest);
  return `${pathToFileURL(dest).href}?v=${Date.now()}`;
});

// ---------- Configurações ----------

ipcMain.handle('settings-get', () => loadSettings());
ipcMain.handle('settings-set', (_e, patch) => {
  const s = { ...loadSettings(), ...patch };
  saveSettings(s);
  return s;
});

ipcMain.handle('path-info', (_e, p) => ({
  parent: path.dirname(p) === p ? null : path.dirname(p),
  parts: (() => {
    const parts = [];
    let cur = p;
    while (true) {
      const parent = path.dirname(cur);
      parts.unshift({ name: parent === cur ? cur.replace(/\\$/, '') : path.basename(cur), path: cur });
      if (parent === cur) break;
      cur = parent;
    }
    return parts;
  })(),
}));

// ---------- Ícone do app ----------

const ICON = path.join(__dirname, 'assets', 'icon.ico');

// ---------- Bandeja do Windows ----------

let tray = null;
const SEARCH_KEY = 'CommandOrControl+Shift+F';

function openAtLoginArgs() { return app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden']; }

function trayMenu() {
  const login = app.getLoginItemSettings({ name: 'DH Arquivos', args: openAtLoginArgs() }).openAtLogin;
  const when = indexState.built ? new Date(indexState.built).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
  const status = indexState.building
    ? `Preparando a busca… ${indexState.progress.toLocaleString('pt-BR')} itens`
    : when ? `${indexState.count.toLocaleString('pt-BR')} itens na busca · ${when}` : 'Busca ainda não preparada';
  return Menu.buildFromTemplate([
    { label: 'Buscar no computador', accelerator: 'Ctrl+Shift+F', click: () => showSpot() },
    { label: 'Abrir DH Arquivos', click: () => showMain() },
    { type: 'separator' },
    { label: status, enabled: false },
    { label: 'Atualizar a busca agora', enabled: !indexState.building, click: () => buildIndex() },
    { label: 'Iniciar com o Windows', type: 'checkbox', checked: login,
      click: (item) => app.setLoginItemSettings({ name: 'DH Arquivos', openAtLogin: item.checked, args: openAtLoginArgs() }) },
    { type: 'separator' },
    { label: 'Sair', click: () => app.quit() },
  ]);
}

function createTray() {
  tray = new Tray(ICON); // o Windows escolhe no .ico o tamanho certo para a bandeja
  tray.setToolTip('DH Arquivos · Ctrl+Shift+F para buscar');
  tray.on('click', () => showMain());
  tray.on('right-click', () => tray.popUpContextMenu(trayMenu()));
}

function registerSearchShortcut() {
  if (!globalShortcut.register(SEARCH_KEY, () => (spot?.isVisible() ? hideSpot() : showSpot()))) {
    tray?.displayBalloon({ title: 'Atalho ocupado', content: 'Outro programa já usa Ctrl+Shift+F. Abra a busca pelo ícone na bandeja.', iconType: 'warning' });
  }
}

// ---------- Índice da busca (processo separado) ----------

// O índice fica num processo próprio que é encerrado depois de 90 s sem uso:
// parado, o app guarda só a bandeja e o atalho.
const indexFile = () => path.join(app.getPath('userData'), 'busca', 'indice.json');
const indexInfoFile = () => path.join(app.getPath('userData'), 'busca', 'info.json');
let searchProc = null, searchIdle = null, searchSeq = 0;
const searchWaits = new Map();
const indexState = { building: false, progress: 0, count: 0, built: 0, buildStart: 0 };
try { Object.assign(indexState, JSON.parse(fs.readFileSync(indexInfoFile(), 'utf8'))); } catch { /* ainda sem índice */ }

function searchWorker() {
  clearTimeout(searchIdle);
  searchIdle = setTimeout(stopSearchWorker, 90_000);
  if (searchProc) return searchProc;
  searchProc = utilityProcess.fork(path.join(__dirname, 'search-worker.js'), [], { serviceName: 'DH Arquivos - Busca', execArgv: ['--expose-gc'] });
  searchProc.postMessage({ type: 'init', file: indexFile(), home: app.getPath('home') });
  searchProc.on('message', (m) => {
    if (m.type === 'result') {
      searchWaits.get(m.id)?.(m);
      searchWaits.delete(m.id);
    } else if (m.type === 'progress') {
      indexState.progress = m.count;
      sendSpot('index-state', publicIndexState());
    } else if (m.type === 'built') {
      indexState.building = false;
      indexState.progress = 0;
      if (!m.error) {
        indexState.count = m.count;
        indexState.built = m.built;
        fs.writeFileSync(indexInfoFile(), JSON.stringify({ count: m.count, built: m.built, ms: m.ms }));
        // O que mudou durante a construção já está no índice novo
        for (const [k, v] of recentPaths) if (v.t < indexState.buildStart) recentPaths.delete(k);
        saveRecent();
      }
      sendSpot('index-state', publicIndexState());
    }
  });
  searchProc.on('exit', () => {
    searchProc = null;
    indexState.building = false;
    for (const done of searchWaits.values()) done({ items: [] });
    searchWaits.clear();
  });
  return searchProc;
}

function stopSearchWorker() {
  if (indexState.building || spot?.isVisible()) { searchIdle = setTimeout(stopSearchWorker, 90_000); return; }
  searchProc?.kill();
}

function buildIndex() {
  if (indexState.building) return;
  indexState.building = true;
  indexState.progress = 0;
  indexState.buildStart = Date.now();
  searchWorker().postMessage({ type: 'build' });
  sendSpot('index-state', publicIndexState());
}

const publicIndexState = () => ({ building: indexState.building, progress: indexState.progress, count: indexState.count, built: indexState.built });

// Refaz o índice quando não existe ou tem mais de 12 horas (arquivos novos entram na hora pelo observador abaixo)
function scheduleIndex() {
  const check = () => {
    const old = !fs.existsSync(indexFile()) || Date.now() - indexState.built > 12 * 3600_000;
    if (old) buildIndex();
  };
  setTimeout(check, fs.existsSync(indexFile()) ? 60_000 : 3_000);
  setInterval(check, 3600_000);
}

// Arquivos criados ou renomeados depois do índice: guardados aqui (e em disco, para sobreviver
// a um reinício) até a próxima atualização do índice
const recentFile = () => path.join(app.getPath('userData'), 'busca', 'recentes.json');
const recentPaths = new Map();
try { for (const v of JSON.parse(fs.readFileSync(recentFile(), 'utf8'))) recentPaths.set(v.path.toLowerCase(), v); } catch { /* nenhum */ }
let recentSave = null;
function saveRecent() {
  clearTimeout(recentSave);
  recentSave = setTimeout(() => fsp.writeFile(recentFile(), JSON.stringify([...recentPaths.values()])).catch(() => {}), 2000);
}

function watchForNewFiles() {
  const home = app.getPath('home');
  const roots = [home];
  for (let c = 68; c <= 90; c++) { const r = String.fromCharCode(c) + ':\\'; if (fs.existsSync(r)) roots.push(r); }
  for (const root of roots) {
    try {
      const w = fs.watch(root, { recursive: true, persistent: false }, (_ev, rel) => {
        if (!rel) return;
        const low = rel.toLowerCase();
        if (root === home && low.startsWith('appdata')) return;
        if (/(^|\\)[.$]|(^|\\)(node_modules|system volume information)(\\|$)/.test(low)) return;
        const full = path.join(root, rel);
        recentPaths.delete(full.toLowerCase());
        recentPaths.set(full.toLowerCase(), { path: full, t: Date.now() });
        if (recentPaths.size > 5000) recentPaths.delete(recentPaths.keys().next().value);
        saveRecent();
      });
      w.on('error', () => {});
    } catch { /* disco que não pode ser observado */ }
  }
}

// ---------- Janela de busca (Ctrl+Shift+F) ----------

let spot = null, spotTimer = null, spotDragging = false;
const SPOT_W = 780;
let spotH = 76;

const sendSpot = (ch, ...args) => { if (spot && !spot.isDestroyed()) spot.webContents.send(ch, ...args); };

function spotBounds(height = spotH) {
  const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const wa = disp.workArea;
  return { x: Math.round(wa.x + (wa.width - SPOT_W) / 2), y: Math.round(wa.y + wa.height * 0.16), width: SPOT_W, height };
}

function showSpot() {
  clearTimeout(spotTimer);
  searchWorker().postMessage({ type: 'load' }); // já carrega o índice enquanto a janela aparece
  if (!fs.existsSync(indexFile())) buildIndex();
  if (spot) {
    spot.setBounds(spotBounds());
    spot.show();
    spot.focus();
    sendSpot('spot-show', spotLook());
    return;
  }
  spot = new BrowserWindow({
    ...spotBounds(),
    show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: true,
    backgroundColor: '#00000000', backgroundMaterial: 'acrylic',
    webPreferences: { preload: path.join(__dirname, 'spot-preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  spot.setAlwaysOnTop(true, 'pop-up-menu');
  spot.loadFile(path.join(__dirname, 'spotlight.html'));
  spot.once('ready-to-show', () => { spot.show(); spot.focus(); });
  spot.on('blur', () => { if (!spotDragging && !spot.webContents.isDevToolsOpened()) hideSpot(); });
  spot.on('closed', () => { spot = null; });
}

// Escondida, a janela fica pronta por 3 minutos para reabrir na hora; depois é fechada para liberar memória
function hideSpot() {
  if (!spot || !spot.isVisible()) return;
  spot.hide();
  sendSpot('spot-hidden');
  clearTimeout(spotTimer);
  spotTimer = setTimeout(() => { if (spot && !spot.isVisible()) spot.destroy(); }, 3 * 60_000);
}

function spotLook() {
  const s = loadSettings();
  const theme = s.theme === 'light' || s.theme === 'dark' ? s.theme : nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  return { theme, accent: s.look?.accent || 'blue', folderDefault: s.look?.folderDefault || 'blue', folderColors: s.folderColors || {} };
}

ipcMain.handle('spot-init', () => ({ look: spotLook(), index: publicIndexState() }));
ipcMain.handle('spot-query', (_e, q) => new Promise((resolve) => {
  const id = ++searchSeq;
  searchWaits.set(id, (r) => resolve({
    ...r,
    index: publicIndexState(),
    items: (r.items || []).map((it) => {
      const ext = it.isDir ? '' : path.extname(it.name).toLowerCase();
      return { ...it, ext, category: it.isDir ? null : categoryOf(it.name), thumb: !it.isDir && THUMB_EXTS.has(ext) };
    }),
  }));
  searchWorker().postMessage({ type: 'query', id, q, extra: [...recentPaths.values()].map((v) => v.path), t: Date.now() });
}));
ipcMain.on('spot-resize', (_e, h) => {
  if (!spot) return;
  spotH = Math.max(76, Math.min(580, Math.round(h)));
  const b = spot.getBounds();
  spot.setBounds({ ...b, height: spotH });
});
ipcMain.on('spot-hide', () => hideSpot());
ipcMain.handle('spot-open-in-app', (_e, p, isDir) => {
  hideSpot();
  showMain(isDir ? p : path.dirname(p), isDir ? null : p);
});
