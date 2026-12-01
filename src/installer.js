// Instalador e desinstalador próprios: o mesmo app, aberto em "modo instalação".
// Instala só para o usuário (sem pedir administrador), cria atalhos e aparece em Configurações > Apps.
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { execFile, spawn } = require('child_process');

const NAME = 'DH Arquivos';
const EXE = 'DH Arquivos.exe';
const APP_ID = 'com.dhionathan.arquivos';
const UNINSTALL_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DHArquivos';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';

const reg = (args) => new Promise((res) => execFile('reg', args, { windowsHide: true }, (err, out) => res(err ? null : out)));
const regSet = (name, value, type = 'REG_SZ') => reg(['add', UNINSTALL_KEY, '/v', name, '/t', type, '/d', String(value), '/f']);

const startMenuLink = () => path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${NAME}.lnk`);
const desktopLink = () => path.join(app.getPath('desktop'), `${NAME}.lnk`);

// Onde já está instalado (para atualizar no mesmo lugar)
async function installedDir() {
  const out = await reg(['query', UNINSTALL_KEY, '/v', 'InstallLocation']);
  const m = out && out.match(/InstallLocation\s+REG_SZ\s+(.+)/);
  return m ? m[1].trim() : null;
}

// Lista de arquivos do próprio app (o instalador carrega uma cópia completa do DH Arquivos)
async function walk(dir, base = dir) {
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p, base)));
    else out.push({ src: p, rel: path.relative(base, p), size: (await fsp.stat(p)).size });
  }
  return out;
}

function copyFile(src, dst, onBytes) {
  return new Promise((res, rej) => {
    const r = fs.createReadStream(src);
    const w = fs.createWriteStream(dst);
    r.on('data', (c) => onBytes(c.length));
    r.on('error', rej);
    w.on('error', rej);
    w.on('finish', res);
    r.pipe(w);
  });
}

// O DH Arquivos fica aberto na bandeja: fecha a cópia instalada (menos este processo) antes de mexer nos arquivos
function closeRunning(exe) {
  const script = `Get-CimInstance Win32_Process | ? { $_.ExecutablePath -eq '${exe.replace(/'/g, "''")}' -and $_.ProcessId -ne ${process.pid} -and $_.ParentProcessId -ne ${process.pid} } | % { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true, timeout: 15000 }, () => setTimeout(res, 600)));
}

async function freeSpace(dir) {
  let p = dir;
  while (p && !fs.existsSync(p)) { const up = path.dirname(p); if (up === p) break; p = up; }
  try { const s = await fsp.statfs(p); return s.bavail * s.bsize; } catch { return null; }
}

let win;
function openWindow(mode) {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 620,
    height: 460,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    frame: false,
    show: false,
    title: mode === 'uninstall' ? `Remover ${NAME}` : `Instalar ${NAME}`,
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    backgroundColor: dark ? '#1e1e20' : '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'setup', 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'setup', 'setup.html'), { query: { mode } });
}

function run({ uninstall }) {
  // O instalador não usa (nem tranca) a pasta de dados do app
  const realData = path.join(app.getPath('appData'), NAME);
  app.setPath('userData', path.join(app.getPath('temp'), `dh-setup-${process.pid}`));
  app.setAppUserModelId(APP_ID);
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => openWindow(uninstall ? 'uninstall' : 'setup'));

  const source = path.dirname(process.execPath);
  let filesCache = null;
  const files = async () => {
    if (!filesCache) {
      process.noAsar = true; // o app.asar precisa ser copiado como arquivo, não aberto como pasta
      try { filesCache = await walk(source); } finally { process.noAsar = false; }
    }
    return filesCache;
  };

  ipcMain.handle('setup-info', async () => {
    const list = await files();
    const current = await installedDir();
    const dir = current || path.join(app.getPath('home'), 'AppData', 'Local', 'Programs', NAME);
    return {
      version: app.getVersion(),
      dir,
      updating: !!current,
      size: list.reduce((s, f) => s + f.size, 0),
      free: await freeSpace(dir),
      installedAt: path.dirname(process.execPath),
    };
  });

  ipcMain.handle('setup-pick', async (_e, current) => {
    const r = await dialog.showOpenDialog(win, { title: 'Escolha onde instalar', defaultPath: path.dirname(current), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const chosen = r.filePaths[0];
    const dir = path.basename(chosen).toLowerCase() === NAME.toLowerCase() ? chosen : path.join(chosen, NAME);
    return { dir, free: await freeSpace(dir) };
  });

  ipcMain.handle('setup-install', async (_e, { dir, desktop, startMenu, startup }) => {
    const list = await files();
    const total = list.reduce((s, f) => s + f.size, 0);
    let done = 0;
    let last = 0;
    const report = (file) => {
      const now = Date.now();
      if (now - last < 50 && done < total) return;
      last = now;
      win?.webContents.send('setup-progress', { done, total, file });
    };
    if (process.env.DH_SETUP_TEST !== '1') await closeRunning(path.join(dir, EXE));
    process.noAsar = true;
    try {
      for (const f of list) {
        const dst = path.join(dir, f.rel);
        await fsp.mkdir(path.dirname(dst), { recursive: true });
        await copyFile(f.src, dst, (n) => { done += n; report(f.rel); });
      }
    } catch (e) {
      process.noAsar = false;
      const busy = e.code === 'EBUSY' || e.code === 'EPERM';
      return { ok: false, error: busy ? `Feche o ${NAME} e tente de novo.` : `Não foi possível copiar os arquivos (${e.code || e.message}).` };
    }
    process.noAsar = false;
    win?.webContents.send('setup-progress', { done: total, total, file: '' });
    if (process.env.DH_SETUP_TEST === '1') return { ok: true }; // teste automático: só copia, sem atalhos nem registro

    const exe = path.join(dir, EXE);
    const link = { target: exe, icon: exe, iconIndex: 0, appUserModelId: APP_ID, description: 'Explorador de arquivos com busca em todo o computador' };
    if (startMenu) shell.writeShortcutLink(startMenuLink(), fs.existsSync(startMenuLink()) ? 'replace' : 'create', link);
    if (desktop) shell.writeShortcutLink(desktopLink(), fs.existsSync(desktopLink()) ? 'replace' : 'create', link);

    // Aparece em Configurações > Apps, com opção de desinstalar
    await regSet('DisplayName', NAME);
    await regSet('DisplayVersion', app.getVersion());
    await regSet('Publisher', 'Dhionathan Ribeiro');
    await regSet('DisplayIcon', `"${exe}",0`);
    await regSet('InstallLocation', dir);
    await regSet('UninstallString', `"${exe}" --uninstall`);
    await regSet('EstimatedSize', Math.round(total / 1024), 'REG_DWORD');
    await regSet('NoModify', 1, 'REG_DWORD');
    await regSet('NoRepair', 1, 'REG_DWORD');
    // Abre escondido na bandeja quando o Windows liga (mesmo nome usado pela opção do menu da bandeja)
    if (startup) await reg(['add', RUN_KEY, '/v', NAME, '/t', 'REG_SZ', '/d', `"${exe}" --hidden`, '/f']);
    else await reg(['delete', RUN_KEY, '/v', NAME, '/f']);
    return { ok: true };
  });

  ipcMain.handle('setup-launch', (_e, dir) => {
    spawn(path.join(dir, EXE), [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 300);
  });

  // ---------- Desinstalar ----------
  ipcMain.handle('uninstall-run', async (_e, { wipeData }) => {
    const dir = path.dirname(process.execPath);
    await closeRunning(process.execPath);
    // Segurança: só apaga uma pasta que é mesmo do DH Arquivos
    const ours = path.basename(process.execPath) === EXE && fs.existsSync(path.join(dir, 'resources', 'app.asar')) && path.parse(dir).root !== dir;
    for (const l of [desktopLink(), startMenuLink()]) await fsp.rm(l, { force: true }).catch(() => {});
    await reg(['delete', UNINSTALL_KEY, '/f']);
    await reg(['delete', RUN_KEY, '/v', NAME, '/f']);
    if (wipeData) await fsp.rm(realData, { recursive: true, force: true }).catch(() => {});
    return { ok: true, dir: ours ? dir : null };
  });
  ipcMain.handle('uninstall-finish', (_e, dir) => {
    // Os arquivos do app estão em uso enquanto ele roda: um processo separado apaga a pasta logo depois que ele fecha
    if (dir) spawn('cmd.exe', ['/c', `ping 127.0.0.1 -n 3 >nul & rmdir /s /q "${dir}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
    app.quit();
  });

  ipcMain.handle('setup-close', () => app.quit());
  ipcMain.handle('setup-minimize', () => win?.minimize());
}

module.exports = { run };
