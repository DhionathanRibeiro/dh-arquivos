const api = window.fsApi;
const $ = (id) => document.getElementById(id);

const state = {
  cur: null,
  back: [],
  forward: [],
  items: [],
  shown: [],
  sel: new Set(),
  anchor: -1,
  focus: -1,
  deep: null, // { query } quando a busca está mostrando resultados das subpastas
  view: 'grid',
  sort: { key: 'name', desc: false },
  settings: {},
  drives: [],
  places: [],
};

const HOME = 'dh:home';

// Alterna entre a tela Início (dashboard) e a lista de arquivos
function setMode(mode) {
  const home = mode === 'home';
  document.body.classList.toggle('home-mode', home);
  $('dash').hidden = !home;
  $('items').hidden = home;
  if (home) $('empty').hidden = true;
}

// ---------- Utilidades ----------

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const baseName = (p) => p.replace(/\\$/, '').split('\\').pop() || p;
const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

function fmtSize(b) {
  if (b == null) return '—';
  if (b < 1024) return `${b} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
  return `${b.toLocaleString('pt-BR', { maximumFractionDigits: b < 10 ? 1 : 0 })} ${u[i]}`;
}
const timeFmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
function fmtDate(ms) {
  const d = new Date(ms), now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ms >= today && ms < today + 864e5) return `Hoje, ${timeFmt.format(d)}`;
  if (ms >= today - 864e5 && ms < today) return `Ontem, ${timeFmt.format(d)}`;
  return dayFmt.format(d).replace('.', '');
}
const TYPE_NAMES = { 'Fotos': 'Foto', 'Vídeos': 'Vídeo', 'Músicas': 'Áudio', 'Documentos': 'Documento', 'Projetos': 'Projeto', 'Download': 'Compactado / instalador' };
function typeOf(it) {
  if (it.isDir) return 'Pasta';
  return TYPE_NAMES[it.category] || (it.ext ? `Arquivo ${it.ext.slice(1).toUpperCase()}` : 'Arquivo');
}

// ---------- Navegação ----------

let navToken = 0;
async function navigate(p, { push = true, keepSel = false } = {}) {
  const token = ++navToken;
  api.thumbCancel();
  if (p === HOME) {
    if (push && state.cur && state.cur !== HOME) { state.back.push(state.cur); state.forward = []; }
    state.cur = HOME;
    state.items = []; state.shown = []; state.sel.clear(); state.anchor = -1; state.deep = null;
    api.watchDir(null);
    setMode('home');
    await renderCrumbs();
    renderSidebarActive();
    showHome();
    return true;
  }
  let items;
  const slow = setTimeout(() => { if (token === navToken) { $('status').textContent = `Carregando “${baseName(p)}”…`; $('content').classList.add('loading'); } }, 200);
  try {
    items = await api.listDir(p);
  } catch (err) {
    if (token === navToken) toast(`Não foi possível abrir “${baseName(p)}”.`);
    return false;
  } finally {
    clearTimeout(slow);
    if (token === navToken) $('content').classList.remove('loading');
  }
  // Se você já clicou em outra pasta enquanto esta carregava, esta resposta é descartada
  if (token !== navToken) return false;
  if (push && state.cur && state.cur !== p) { state.back.push(state.cur); state.forward = []; }
  const changed = state.cur !== p;
  state.cur = p;
  state.items = items;
  state.deep = null;
  if (!keepSel || changed) { state.sel.clear(); state.anchor = -1; state.focus = -1; }
  if (changed) { $('search').value = ''; api.watchDir(p); }
  api.setSettings({ lastPath: p });
  setMode('folder');
  await renderCrumbs();
  renderSidebarActive();
  render();
  if (changed) $('items').scrollTop = 0;
  return true;
}

async function refresh({ quiet = false } = {}) {
  if (state.cur === HOME) return showHome(true);
  await forgetSizes(state.cur);
  state.quiet = quiet;
  try { return await navigate(state.cur, { push: false, keepSel: true }); } finally { state.quiet = false; }
}

// A pasta mudou fora do app (download terminou, arquivo salvo…): atualiza sem piscar
api.onDirChanged((dir) => {
  if (dir !== state.cur || state.deep || !$('overlay').hidden || document.querySelector('.rename-input')) return;
  refresh({ quiet: true });
});

// Pedido da busca (Ctrl+Shift+F): abre a pasta e marca o arquivo encontrado
async function openFound(dir, select) {
  if (!(await navigate(dir)) || !select) return;
  const i = state.shown.findIndex((it) => it.path.toLowerCase() === select.toLowerCase());
  if (i >= 0) setTimeout(() => selectIndex(i), 60);
}
api.onNavigateTo(openFound);

// ---------- Tamanho das pastas ----------

const dirSizes = new Map(); // caminho em minúsculas -> { size, files } ou 'pending'

function sizeOf(it) {
  if (!it.isDir) return it.size || 0;
  const s = dirSizes.get(it.path.toLowerCase());
  return s && s !== 'pending' ? s.size : -1;
}

function sizeText(it) {
  if (!it.isDir) return fmtSize(it.size);
  const s = dirSizes.get(it.path.toLowerCase());
  if (s === 'pending') return '<span class="calc">Calculando…</span>';
  return s ? fmtSize(s.size) : '—';
}

function requestSize(it) {
  const key = it.path.toLowerCase();
  if (dirSizes.has(key)) return;
  dirSizes.set(key, 'pending');
  api.dirSize(it.path).then((res) => {
    dirSizes.set(key, res);
    document.querySelectorAll('[data-size]').forEach((el) => {
      if (el.dataset.size.toLowerCase() === key) el.innerHTML = sizeText(it);
    });
    if (state.sel.has(it.path)) renderStatus();
  });
}

async function forgetSizes(dir) {
  const key = dir.toLowerCase().replace(/\\$/, '');
  for (const k of [...dirSizes.keys()]) {
    if (k.startsWith(key) || key.startsWith(k.replace(/\\$/, ''))) dirSizes.delete(k);
  }
  await api.clearSizes(dir);
}

function goBack() {
  if (!state.back.length) return;
  state.forward.push(state.cur);
  navigate(state.back.pop(), { push: false });
}
function goForward() {
  if (!state.forward.length) return;
  state.back.push(state.cur);
  navigate(state.forward.pop(), { push: false });
}
async function goUp() {
  if (state.cur === HOME) return;
  const info = await api.pathInfo(state.cur);
  if (info.parent) navigate(info.parent);
}

async function renderCrumbs() {
  $('btnBack').disabled = !state.back.length;
  $('btnForward').disabled = !state.forward.length;
  if (state.cur === HOME) {
    $('crumbs').innerHTML = '<span class="crumb" data-path="dh:home">Início</span>';
    document.title = 'Início — DH Arquivos';
    return;
  }
  const info = await api.pathInfo(state.cur);
  const parts = info.parts.slice(-4);
  $('crumbs').innerHTML = parts.map((pt, i) =>
    `${i ? '<span class="crumb-sep">›</span>' : ''}<span class="crumb" data-path="${esc(pt.path)}">${esc(labelFor(pt.path, pt.name))}</span>`
  ).join('');
  $('btnBack').disabled = !state.back.length;
  $('btnForward').disabled = !state.forward.length;
  document.title = `${labelFor(state.cur, baseName(state.cur))} — DH Arquivos`;
}

function editPath() {
  if (state.cur === HOME) return;
  const crumbs = $('crumbs');
  crumbs.innerHTML = `<input class="path-input" id="pathInput" spellcheck="false" value="${esc(state.cur)}">`;
  const input = $('pathInput');
  input.focus();
  input.select();
  let done = false;
  const finish = async (go) => {
    if (done) return;
    done = true;
    let v = input.value.trim().replace(/^"|"$/g, '');
    if (/^[a-z]:$/i.test(v)) v += '\\';
    if (go && v && v.toLowerCase() !== state.cur.toLowerCase()) {
      if (!(await navigate(v))) renderCrumbs();
    } else renderCrumbs();
    $('content').focus({ preventScroll: true });
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(false));
}

function labelFor(p, fallback) {
  const d = state.drives.find((x) => x.path.toLowerCase() === p.toLowerCase());
  if (d) return d.label ? `${d.label} (${d.letter}:)` : `Disco ${d.letter}:`;
  return fallback;
}

// ---------- Lista de arquivos ----------

function sortedFiltered() {
  const q = norm($('search').value.trim());
  const { key, desc } = state.sort;
  const list = state.items.filter((it) => !q || norm(it.name).includes(q));
  list.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let r = 0;
    if (key === 'mtime') r = a.mtime - b.mtime;
    else if (key === 'size') r = sizeOf(a) - sizeOf(b);
    else if (key === 'type') r = collator.compare(typeOf(a), typeOf(b));
    if (!r) r = collator.compare(a.name, b.name);
    return desc ? -r : r;
  });
  return list;
}

let thumbObserver;
let renderToken = 0;
const FIRST_CHUNK = 240, CHUNK = 400;

function itemHtml(it, i, animate) {
  return state.view === 'grid'
    ? `<div class="tile${state.sel.has(it.path) ? ' sel' : ''}" data-i="${i}" draggable="true" title="${esc(it.where ? `${it.name}\nEm: ${it.where}` : it.name)}"${animate ? ` style="animation-delay:${Math.min(i, 30) * 8}ms"` : ''}>
         <div class="thumb-wrap${it.category === 'Vídeos' ? ' video' : ''}" data-thumb="${i}">${it.isDir ? folderIcon(colorOf(it.path)) : fileIcon(it)}</div>
         <div class="label">${esc(it.name)}</div>
         ${it.where ? `<div class="where">${esc(it.where)}</div>` : ''}
       </div>`
    : `<div class="row${state.sel.has(it.path) ? ' sel' : ''}" data-i="${i}" draggable="true">
         <div class="namecell"><div class="mini" data-thumb="${i}">${it.isDir ? folderIcon(colorOf(it.path)) : fileIcon(it)}</div><span>${esc(it.name)}</span>${it.where ? `<small class="where">${esc(it.where)}</small>` : ''}</div>
         <div class="muted">${fmtDate(it.mtime)}</div>
         <div class="muted">${esc(typeOf(it))}</div>
         <div class="muted" data-size="${esc(it.path)}">${sizeText(it)}</div>
       </div>`;
}

function observeThumbs(root) {
  root.querySelectorAll('[data-thumb]').forEach((el) => {
    const it = state.shown[+el.dataset.thumb];
    if (it && (it.thumb || ['.exe', '.lnk', '.url', '.msi'].includes(it.ext) || (it.isDir && state.view === 'list'))) thumbObserver.observe(el);
  });
}

function render() {
  const token = ++renderToken;
  state.shown = sortedFiltered();
  const host = $('items');
  const content = $('content');
  content.classList.toggle('view-grid', state.view === 'grid');
  content.classList.toggle('view-list', state.view === 'list');
  document.querySelectorAll('#viewSwitch .seg').forEach((b) => b.classList.toggle('on', b.dataset.view === state.view));
  document.querySelectorAll('#listHead span').forEach((s) => {
    s.classList.toggle('sorted', s.dataset.sort === state.sort.key);
    s.classList.toggle('desc', s.dataset.sort === state.sort.key && state.sort.desc);
  });

  // Só anima quando a pasta é pequena: em pastas grandes a animação pesa mais do que ajuda
  const animate = !state.quiet && state.shown.length <= 120;
  host.innerHTML = state.shown.slice(0, FIRST_CHUNK).map((it, i) => itemHtml(it, i, animate)).join('');
  host.classList.toggle('quiet', !animate);
  $('empty').hidden = state.shown.length > 0;
  if (!state.shown.length) $('empty').querySelector('p').textContent = $('search').value
    ? (state.deep ? 'Nada encontrado nas subpastas' : 'Nada encontrado nesta pasta. Aperte Enter para buscar nas subpastas')
    : 'Esta pasta está vazia';
  renderDeepBar();
  if (typeof markCut === 'function') markCut();
  $('empty').querySelector('.empty-ic').innerHTML = folderIcon();

  if (thumbObserver) thumbObserver.disconnect();
  thumbObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      thumbObserver.unobserve(e.target);
      loadThumb(e.target);
    }
  }, { root: host, rootMargin: '200px' });
  observeThumbs(host);
  renderStatus();

  // O resto entra em pedaços, um por vez, deixando a tela livre para cliques entre eles
  let next = FIRST_CHUNK;
  const pump = () => {
    if (token !== renderToken || next >= state.shown.length) return;
    const frag = document.createElement('template');
    frag.innerHTML = state.shown.slice(next, next + CHUNK).map((it, k) => itemHtml(it, next + k, false)).join('');
    observeThumbs(frag.content);
    host.append(frag.content);
    next += CHUNK;
    if (typeof markCut === 'function') markCut();
    setTimeout(pump, 0);
  };
  setTimeout(pump, 0);
}

async function loadThumb(el) {
  const it = state.shown[+el.dataset.thumb];
  if (!it) return;
  if (it.isDir) return requestSize(it);
  const isPhoto = it.thumb;
  const url = isPhoto ? await api.thumb(it.path, it.mtime, navToken) : await api.fileIcon(it.path);
  if (!url || !el.isConnected) return;
  el.innerHTML = `<img class="${isPhoto ? 'photo' : 'sysicon'}" src="${url}" draggable="false">`;
}

function renderStatus() {
  const n = state.shown.length;
  const selItems = state.shown.filter((it) => state.sel.has(it.path));
  selItems.filter((it) => it.isDir).forEach(requestSize);
  const pending = selItems.some((it) => it.isDir && dirSizes.get(it.path.toLowerCase()) === 'pending');
  const total = selItems.reduce((s, it) => s + Math.max(0, sizeOf(it)), 0);
  const files = selItems.reduce((s, it) => {
    const d = it.isDir && dirSizes.get(it.path.toLowerCase());
    return s + (it.isDir ? (d && d !== 'pending' ? d.files : 0) : 1);
  }, 0);
  let txt = state.deep ? `${n} resultado${n === 1 ? '' : 's'} nas subpastas` : `${n} ${n === 1 ? 'item' : 'itens'}`;
  if (selItems.length) {
    txt += ` · ${selItems.length} selecionado${selItems.length > 1 ? 's' : ''}`;
    if (pending) txt += ` · calculando tamanho${total ? ` (${fmtSize(total)} até agora)` : '…'}`;
    else if (selItems.some((it) => it.isDir)) txt += ` · ${fmtSize(total)} em ${files.toLocaleString('pt-BR')} arquivo${files !== 1 ? 's' : ''}`;
    else if (total) txt += ` · ${fmtSize(total)}`;
  }
  const d = state.drives.find((x) => state.cur && state.cur.toUpperCase().startsWith(x.letter + ':'));
  if (d && d.free != null) txt += ` · ${fmtSize(d.free)} livres`;
  $('status').textContent = txt;
}

function updateSelClasses() {
  $('items').querySelectorAll('[data-i]').forEach((el) => {
    el.classList.toggle('sel', state.sel.has(state.shown[+el.dataset.i].path));
  });
  renderStatus();
}

function selectIndex(i, e = {}) {
  const it = state.shown[i];
  if (!it) return;
  state.focus = i;
  if (e.shiftKey && state.anchor >= 0) {
    const [a, b] = [Math.min(state.anchor, i), Math.max(state.anchor, i)];
    if (!e.ctrlKey) state.sel.clear();
    for (let k = a; k <= b; k++) state.sel.add(state.shown[k].path);
  } else if (e.ctrlKey) {
    state.sel.has(it.path) ? state.sel.delete(it.path) : state.sel.add(it.path);
    state.anchor = i;
  } else {
    state.sel.clear();
    state.sel.add(it.path);
    state.anchor = i;
  }
  updateSelClasses();
  const el = $('items').querySelector(`[data-i="${i}"]`);
  if (el) el.scrollIntoView({ block: 'nearest' });
}

const selectedItems = () => state.shown.filter((it) => state.sel.has(it.path));

async function openItem(it) {
  if (it.isDir) return navigate(it.path);
  const err = await api.open(it.path);
  if (err) toast(`O Windows não conseguiu abrir “${it.name}”: ${err}`, null, 6000);
}

// ---------- Busca em subpastas ----------

function renderDeepBar() {
  let bar = $('deepBar');
  const q = $('search').value.trim();
  const show = state.cur !== HOME && q && !state.deep;
  if (!show) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('button');
    bar.id = 'deepBar';
    bar.className = 'deep-bar';
    bar.onclick = deepSearch;
    $('content').insertBefore(bar, $('items'));
  }
  bar.innerHTML = `${ic('search', 14)}<span>Buscar “${esc(q)}” em todas as subpastas</span><kbd>Enter</kbd>`;
}

async function deepSearch() {
  const q = $('search').value.trim();
  if (!q || state.cur === HOME) return;
  $('status').textContent = `Buscando “${q}” nas subpastas…`;
  const bar = $('deepBar');
  if (bar) bar.innerHTML = `${ic('search', 14)}<span class="calc">Buscando nas subpastas…</span>`;
  const res = await api.searchDeep(state.cur, q);
  if (res.cancelled || $('search').value.trim() !== q) return;
  state.deep = { query: q };
  state.items = res.items;
  state.sel.clear(); state.anchor = -1; state.focus = -1;
  render();
  if (res.truncated) toast(`Mostrando os primeiros ${res.items.length} resultados. Refine a busca para achar mais rápido.`);
}

async function leaveDeepSearch() {
  if (!state.deep) return;
  state.deep = null;
  state.items = await api.listDir(state.cur).catch(() => []);
}

// ---------- Barra lateral ----------

async function buildSidebar() {
  const [drives, places] = await Promise.all([api.getDrives(), api.getPlaces()]);
  state.drives = drives;
  state.places = places;

  if (!state.settings.favorites) {
    // Primeira vez: começa sem favoritos (as pastas do Windows já aparecem em "Locais")
    state.settings = await api.setSettings({ favorites: [] });
  }
  renderSidebar();
}

const FAV_ICONS = { 'fotos': 'photo', 'vídeos': 'video', 'videos': 'video', 'download': 'download', 'downloads': 'download', 'músicas': 'music', 'musicas': 'music', 'documentos': 'doc', 'projetos psd': 'layers' };

function renderSidebar() {
  const favs = state.settings.favorites || [];
  $('favList').innerHTML = favs.map((p) =>
    `<li class="side-item" data-path="${esc(p)}">${ic(FAV_ICONS[baseName(p).toLowerCase()] || 'folder')}<span class="name">${esc(baseName(p))}</span>
       <button class="unpin" data-unpin="${esc(p)}" title="Remover dos favoritos">${ic('star', 14)}</button></li>`
  ).join('') || '<li class="side-item muted">Use ⋯ → Fixar pasta</li>';
  $('placeList').innerHTML = state.places.map((pl) =>
    `<li class="side-item" data-path="${esc(pl.path)}">${ic(pl.icon)}<span class="name">${esc(pl.name)}</span></li>`
  ).join('');
  $('driveList').innerHTML = state.drives.map((d) => {
    const used = d.size ? Math.round((1 - d.free / d.size) * 100) : 0;
    return `<li class="side-item" data-path="${esc(d.path)}" title="${d.size ? `${fmtSize(d.free)} livres de ${fmtSize(d.size)}` : ''}">${ic('drive')}
      <span class="name">${esc(d.label || 'Disco')} (${d.letter}:)</span>
      ${d.size ? `<span class="meter"><i style="width:${used}%"></i></span>` : ''}</li>`;
  }).join('');
  renderSidebarActive();
  paintSidebarIcons();
}

function renderSidebarActive() {
  document.querySelectorAll('.side-item[data-path]').forEach((el) => {
    el.classList.toggle('active', !!state.cur && el.dataset.path.toLowerCase() === state.cur.toLowerCase());
  });
}

async function toggleFavorite(p) {
  const favs = [...(state.settings.favorites || [])];
  const i = favs.findIndex((f) => f.toLowerCase() === p.toLowerCase());
  if (i >= 0) favs.splice(i, 1); else favs.push(p);
  state.settings = await api.setSettings({ favorites: favs });
  renderSidebar();
}
const defaultFolderColor = () => state.settings.look?.folderDefault || 'blue';
const colorOf = (p) => (state.settings.folderColors || {})[p.toLowerCase()] || defaultFolderColor();

async function setFolderColor(paths, tint) {
  const colors = { ...(state.settings.folderColors || {}) };
  for (const p of paths) {
    if (tint === defaultFolderColor()) delete colors[p.toLowerCase()];
    else colors[p.toLowerCase()] = tint;
  }
  state.settings = await api.setSettings({ folderColors: colors });
  render();
  renderSidebar();
}

// Quando uma pasta muda de nome, a cor e o favorito vão junto
async function moveFolderMeta(moves) {
  const colors = { ...(state.settings.folderColors || {}) };
  const favs = [...(state.settings.favorites || [])];
  for (const { from, to } of moves) {
    const k = from.toLowerCase();
    if (colors[k]) { colors[to.toLowerCase()] = colors[k]; delete colors[k]; }
    const fi = favs.findIndex((f) => f.toLowerCase() === k);
    if (fi >= 0) favs[fi] = to;
  }
  state.settings = await api.setSettings({ folderColors: colors, favorites: favs });
  renderSidebar();
}

const isFavorite = (p) => (state.settings.favorites || []).some((f) => f.toLowerCase() === p.toLowerCase());

// ---------- Menus ----------

function showMenu(x, y, entries) {
  const m = $('menu');
  m.innerHTML = entries.map((e, i) => {
    if (e === '-') return '<hr>';
    if (e.label && !e.run) return `<div class="menu-label">${esc(e.label)}</div>`;
    if (e.colors) return `<div class="color-row" data-k="${i}">${Object.entries(FOLDER_COLORS).map(([k, v]) =>
      `<button class="dot${e.current === k ? ' on' : ''}" data-color="${k}" title="${v.name}" style="--dot:${v.dot}"></button>`).join('')}</div>`;
    return `<button data-k="${i}" class="${e.danger ? 'danger' : ''}">${e.icon ? ic(e.icon, 16) : '<span style="width:16px"></span>'}<span>${esc(e.text)}</span>${e.checked ? `<span class="check">${ic('check', 14)}</span>` : ''}</button>`;
  }).join('');
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  m.onclick = (ev) => {
    const dot = ev.target.closest('[data-color]');
    if (dot) {
      hideMenu();
      entries[+dot.parentElement.dataset.k].run(dot.dataset.color);
      return;
    }
    const b = ev.target.closest('button[data-k]');
    if (!b) return;
    hideMenu();
    entries[+b.dataset.k].run();
  };
}
function hideMenu() { $('menu').hidden = true; }

function itemMenu(x, y) {
  const sel = selectedItems();
  if (!sel.length) return;
  const one = sel.length === 1 ? sel[0] : null;
  const entries = [];
  if (one) entries.push({ text: 'Abrir', icon: 'open', run: () => openItem(one) });
  entries.push({ text: 'Mostrar no Explorador do Windows', icon: 'reveal', run: () => api.showInExplorer(sel[0].path) });
  if (one && one.isDir) entries.push({ text: isFavorite(one.path) ? 'Remover dos favoritos' : 'Fixar nos favoritos', icon: 'star', run: () => toggleFavorite(one.path) });
  const dirs = sel.filter((s) => s.isDir);
  if (dirs.length) {
    entries.push('-', { label: dirs.length > 1 ? 'Cor das pastas' : 'Cor da pasta' });
    entries.push({ colors: true, current: dirs.length === 1 ? colorOf(dirs[0].path) : null, run: (tint) => setFolderColor(dirs.map((d) => d.path), tint) });
  }
  entries.push('-');
  if (one) entries.push({ text: 'Renomear', icon: 'pencil', run: () => startRename(one) });
  if (sel.length > 1) entries.push({ text: `Renomear ${sel.length} itens em lote…`, icon: 'pencil', run: () => openBatchRename(sel) });
  if (one && !one.isDir) entries.push({ text: 'Pré-visualizar', icon: 'eye', run: () => openPreview(state.shown.indexOf(one)) });
  entries.push({ text: 'Copiar', icon: 'copy', run: () => copySelection('copy') });
  entries.push({ text: 'Recortar', icon: 'cut', run: () => copySelection('move') });
  if (one && one.isDir && clip.paths.length) entries.push({ text: `Colar dentro de “${one.name}”`, icon: 'paste', run: () => pasteInto(one.path) });
  if (state.deep && one) entries.push({ text: 'Abrir a pasta onde está', icon: 'folder', run: () => navigate(one.path.replace(/\\[^\\]+$/, '')) });
  entries.push({ text: sel.length > 1 ? 'Copiar caminhos' : 'Copiar caminho', icon: 'link', run: () => { api.copyPath(sel.map((s) => s.path).join('\r\n')); toast('Caminho copiado'); } });
  entries.push('-');
  entries.push({ text: 'Mover para a Lixeira', icon: 'trash', danger: true, run: () => confirmTrash(sel) });
  showMenu(x, y, entries);
}

function backgroundMenu(x, y) {
  showMenu(x, y, [
    ...(clip.paths.length ? [{ text: `Colar ${clip.paths.length} ${clip.paths.length > 1 ? 'itens' : 'item'} aqui`, icon: 'paste', run: () => pasteInto() }, '-'] : []),
    { text: 'Nova pasta', icon: 'plus', run: newFolder },
    { text: 'Organizar esta pasta', icon: 'sparkle', run: openOrganize },
    { text: 'Atualizar', icon: 'refresh', run: refresh },
    '-',
    { text: 'Abrir no Explorador do Windows', icon: 'reveal', run: () => api.open(state.cur) },
  ]);
}

function moreMenu() {
  const r = $('btnMore').getBoundingClientRect();
  const sortOpt = (key, text) => ({ text, icon: null, checked: state.sort.key === key, run: () => setSort(key) });
  const dark = document.documentElement.dataset.theme === 'dark';
  showMenu(r.left - 150, r.bottom + 8, [
    { text: 'Nova pasta', icon: 'plus', run: newFolder },
    { text: isFavorite(state.cur) ? 'Remover pasta dos favoritos' : 'Fixar pasta nos favoritos', icon: 'star', run: () => toggleFavorite(state.cur) },
    { text: 'Atualizar', icon: 'refresh', run: refresh },
    '-',
    { label: 'Ordenar por' },
    sortOpt('name', 'Nome'), sortOpt('mtime', 'Data de modificação'), sortOpt('size', 'Tamanho'), sortOpt('type', 'Tipo'),
    '-',
    { text: dark ? 'Tema claro' : 'Tema escuro', icon: dark ? 'sun' : 'moon', run: () => setTheme(dark ? 'light' : 'dark') },
    { text: 'Personalizar…', icon: 'palette', run: openCustomize },
  ]);
}

function setSort(key) {
  if (state.sort.key === key) state.sort.desc = !state.sort.desc;
  else state.sort = { key, desc: key === 'mtime' || key === 'size' };
  api.setSettings({ sort: state.sort });
  render();
}

async function setTheme(t) {
  state.settings = await api.setSettings({ theme: t });
  applyLook();
}

// ---------- Ações ----------

async function newFolder() {
  try {
    const p = await api.newFolder(state.cur);
    await refresh();
    const it = state.shown.find((x) => x.path === p);
    if (it) { selectIndex(state.shown.indexOf(it)); startRename(it); }
  } catch { toast('Não foi possível criar a pasta.'); }
}

function startRename(it) {
  const i = state.shown.indexOf(it);
  const el = $('items').querySelector(`[data-i="${i}"]`);
  if (!el) return;
  const target = el.querySelector('.label') || el.querySelector('.namecell span');
  const input = document.createElement('input');
  input.className = 'rename-input';
  input.value = it.name;
  target.replaceWith(input);
  input.focus();
  const dot = it.isDir ? -1 : it.name.lastIndexOf('.');
  input.setSelectionRange(0, dot > 0 ? dot : it.name.length);
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    if (save && name && name !== it.name) {
      if (/[\\/:*?"<>|]/.test(name)) { toast('O nome não pode ter \\ / : * ? " < > |'); }
      else {
        try {
          const np = await api.rename(it.path, name);
          state.sel = new Set([np]);
          if (it.isDir) await moveFolderMeta([{ from: it.path, to: np }]);
        }
        catch (err) { toast(err.message.replace(/^.*Error: /, '')); }
      }
    }
    await refresh();
    $('content').focus({ preventScroll: true });
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('dblclick', (e) => e.stopPropagation());
  input.addEventListener('mousedown', (e) => e.stopPropagation());
}

function confirmTrash(sel) {
  const what = sel.length === 1 ? `“${sel[0].name}”` : `${sel.length} itens`;
  openModal(`
    <h2>Mover para a Lixeira?</h2>
    <p>${esc(what)} vai para a Lixeira do Windows. Dá para recuperar de lá depois.</p>
    <div class="modal-actions"><button class="ghost-btn" data-close>Cancelar</button><button class="danger-btn" id="doTrash">Mover para a Lixeira</button></div>`);
  $('doTrash').onclick = async () => {
    closeModal();
    try { await api.trash(sel.map((s) => s.path)); toast(`${what} foi para a Lixeira`); }
    catch { toast('Alguns itens não puderam ser movidos.'); }
    refresh();
  };
}

// ---------- Organizar ----------

const CAT_ORDER = ['Fotos', 'Vídeos', 'Músicas', 'Documentos', 'Projetos', 'Download'];
const CAT_DESC = {
  'Fotos': 'Imagens e fotos', 'Vídeos': 'Vídeos e gravações', 'Músicas': 'Músicas e áudios',
  'Documentos': 'PDFs, planilhas e textos', 'Projetos': 'Photoshop, After Effects, Premiere…', 'Download': 'ZIPs, instaladores e downloads',
};

async function openOrganize() {
  const groups = await api.organizePreview(state.cur);
  const cats = CAT_ORDER.filter((c) => groups[c]);
  const where = labelFor(state.cur, baseName(state.cur));
  if (!cats.length) {
    openModal(`
      <h2>Tudo em ordem ✨</h2>
      <p>Não há arquivos soltos para organizar em “${esc(where)}”. Só os arquivos que estão direto nesta pasta entram na organização. O que está dentro das subpastas não é mexido.</p>
      <div class="modal-actions"><button class="primary-btn" data-close>Ok</button></div>`);
    return;
  }
  const total = cats.reduce((s, c) => s + groups[c].length, 0);
  openModal(`
    <h2>Organizar “${esc(where)}”</h2>
    <p>Encontrei ${total} arquivo${total > 1 ? 's' : ''} solto${total > 1 ? 's' : ''}. Cada tipo vai para uma pasta própria aqui dentro. Nada é apagado, e dá para desfazer logo em seguida.</p>
    <div class="cat-list">
      ${cats.map((c) => `
        <label class="cat">
          <span class="cat-ic" style="background:${CAT_STYLE[c].color}">${ic(CAT_STYLE[c].icon, 18)}</span>
          <span class="cat-info"><b>${c} · ${groups[c].length}</b><small>${esc(groups[c].slice(0, 4).join(', '))}${groups[c].length > 4 ? '…' : ''}</small></span>
          <input type="checkbox" class="toggle" data-cat="${c}" checked>
        </label>`).join('')}
    </div>
    <div class="modal-actions"><button class="ghost-btn" data-close>Cancelar</button><button class="primary-btn" id="doOrganize"><span class="sparkle"></span>Organizar</button></div>`);
  $('doOrganize').querySelector('.sparkle').innerHTML = ic('sparkle', 16);
  $('doOrganize').onclick = async () => {
    const chosen = [...document.querySelectorAll('.toggle[data-cat]')].filter((t) => t.checked).map((t) => t.dataset.cat);
    if (!chosen.length) return closeModal();
    closeModal();
    const res = await api.organizeApply(state.cur, chosen);
    await refresh();
    toast(`${res.moved} arquivo${res.moved !== 1 ? 's' : ''} organizado${res.moved !== 1 ? 's' : ''}${res.errors.length ? ` · ${res.errors.length} com erro` : ''}`,
      res.moved ? { text: 'Desfazer', run: undoOrganize } : null, 8000);
  };
}

async function undoOrganize() {
  const res = await api.organizeUndo();
  if (res.moves.length) await moveFolderMeta(res.moves);
  await refresh();
  toast(`${res.restored} ${res.restored !== 1 ? 'itens voltaram' : 'item voltou'} ao que era antes${res.errors.length ? ` · ${res.errors.length} com erro` : ''}`);
}

// ---------- Renomear em lote ----------

function openBatchRename(list) {
  if (!list || !list.length) {
    list = state.shown.filter((it) => !it.isDir);
    if (!list.length) return toast('Não há arquivos para renomear nesta pasta.');
  }
  const n = list.length;
  openModal(`
    <h2>Renomear em lote</h2>
    <p>${n} ${n > 1 ? 'itens' : 'item'}${state.sel.size ? ' selecionados' : ' (todos os arquivos desta pasta)'}. As extensões (.jpg, .mp4…) são mantidas.</p>
    <div class="form-grid">
      <label class="field wide"><span>Nome</span><input id="brBase" spellcheck="false" value="${esc(baseName(state.cur))}"></label>
      <label class="field"><span>Começar em</span><input id="brStart" type="number" min="0" value="1"></label>
      <label class="field"><span>Algarismos</span>
        <select id="brPad">
          <option value="1">1, 2, 3…</option>
          <option value="2"${n < 100 ? ' selected' : ''}>01, 02, 03…</option>
          <option value="3"${n >= 100 ? ' selected' : ''}>001, 002, 003…</option>
        </select></label>
      <label class="field"><span>Separador</span>
        <select id="brSep">
          <option value=" ">Espaço — Nome 01</option>
          <option value="_">Sublinhado — Nome_01</option>
          <option value="-">Hífen — Nome-01</option>
          <option value=" - ">Traço — Nome - 01</option>
          <option value="">Nenhum — Nome01</option>
        </select></label>
      <label class="field"><span>Ordem</span>
        <select id="brOrder">
          <option value="screen">Como está na tela</option>
          <option value="name">Pelo nome atual</option>
          <option value="date">Pela data (mais antigo primeiro)</option>
        </select></label>
    </div>
    <div class="preview-list" id="brPreview"></div>
    <div class="modal-actions"><button class="ghost-btn" data-close>Cancelar</button><button class="primary-btn" id="doRename">Renomear ${n}</button></div>`);

  const get = (id) => $(id).value;
  const plan = () => {
    const order = get('brOrder');
    const items = [...list];
    if (order === 'name') items.sort((a, b) => collator.compare(a.name, b.name));
    if (order === 'date') items.sort((a, b) => a.mtime - b.mtime);
    const base = get('brBase').trim();
    const start = Math.max(0, parseInt(get('brStart'), 10) || 0);
    const pad = +get('brPad');
    const sep = base ? get('brSep') : '';
    return items.map((it, i) => ({
      it,
      name: `${base}${sep}${String(start + i).padStart(pad, '0')}${it.isDir ? '' : it.name.slice(it.name.length - it.ext.length)}`,
    }));
  };
  const update = () => {
    const p = plan();
    $('brPreview').innerHTML = p.map(({ it, name }) => `
      <div class="pv-row"><span class="pv-old">${esc(it.name)}</span><span class="pv-arrow">→</span><span class="pv-new">${esc(name)}</span></div>`).join('');
    const bad = /[\\/:*?"<>|]/.test(get('brBase'));
    $('doRename').disabled = bad;
    $('brBase').classList.toggle('invalid', bad);
  };
  ['brBase', 'brStart', 'brPad', 'brSep', 'brOrder'].forEach((id) => $(id).addEventListener('input', update));
  update();
  $('brBase').focus();
  $('brBase').select();
  $('brBase').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('doRename').click(); });

  $('doRename').onclick = async () => {
    const p = plan();
    try {
      const res = await api.batchRename(p.map(({ it, name }) => ({ from: it.path, name })));
      closeModal();
      if (res.moves.length) await moveFolderMeta(res.moves);
      state.sel = new Set(res.moves.map((m) => m.to));
      await refresh();
      toast(`${res.renamed} ${res.renamed !== 1 ? 'itens renomeados' : 'item renomeado'}${res.errors.length ? ` · ${res.errors.length} com erro` : ''}`,
        res.renamed ? { text: 'Desfazer', run: undoOrganize } : null, 8000);
    } catch (err) {
      toast(err.message.replace(/^.*Error: /, ''));
    }
  };
}

// ---------- Modal e aviso ----------

function openModal(html) {
  $('modal').className = 'modal glass';
  $('modal').innerHTML = html;
  $('overlay').hidden = false;
  $('modal').querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
  const first = $('modal').querySelector('.primary-btn, .danger-btn');
  if (first) first.focus();
}
function closeModal() { $('overlay').hidden = true; $('content').focus({ preventScroll: true }); }

let toastTimer;
function toast(text, action = null, ms = 3500) {
  const t = $('toast');
  t.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${esc(action.text)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { t.hidden = true; action.run(); };
  t.hidden = false;
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

// ---------- Eventos ----------

function bindEvents() {
  $('sideHome').innerHTML = `${ic('home')}<span class="name">Início</span>`;
  $('btnBack').innerHTML = ic('back');
  $('btnForward').innerHTML = ic('forward');
  $('btnMore').innerHTML = ic('more');
  document.querySelector('.search-ic').innerHTML = ic('search', 15);
  document.querySelector('[data-view="grid"]').innerHTML = ic('grid', 16);
  document.querySelector('[data-view="list"]').innerHTML = ic('list', 16);
  document.querySelector('#btnOrganize .sparkle').innerHTML = ic('sparkle', 16);

  $('btnBack').onclick = goBack;
  $('btnForward').onclick = goForward;
  $('btnMore').onclick = (e) => { e.stopPropagation(); moreMenu(); };
  $('btnOrganize').onclick = openOrganize;
  document.querySelector('#btnRename .pen').innerHTML = ic('pencil', 15);
  $('btnRename').onclick = () => openBatchRename(selectedItems());
  $('search').oninput = async () => {
    state.sel.clear();
    if (state.deep && $('search').value.trim() !== state.deep.query) await leaveDeepSearch();
    render();
  };
  $('viewSwitch').onclick = (e) => {
    const b = e.target.closest('.seg');
    if (!b) return;
    state.view = b.dataset.view;
    api.setSettings({ view: state.view });
    render();
  };
  $('listHead').onclick = (e) => { const s = e.target.closest('[data-sort]'); if (s) setSort(s.dataset.sort); };
  $('crumbs').onclick = (e) => { const c = e.target.closest('.crumb'); if (c) navigate(c.dataset.path); else editPath(); };
  $('crumbs').title = 'Clique no espaço vazio (ou Ctrl+L) para digitar um caminho';
  bindDragAndDrop();

  document.querySelector('.sidebar').addEventListener('contextmenu', (e) => {
    const li = e.target.closest('.side-item[data-path]');
    e.preventDefault();
    if (li) sidebarMenu(e, li);
  });
  $('btnCustomize').innerHTML = `${ic('palette', 16)}<span>Personalizar</span>`;
  $('btnCustomize').onclick = openCustomize;
  document.querySelector('.sidebar').onclick = (e) => {
    const un = e.target.closest('[data-unpin]');
    if (un) { e.stopPropagation(); toggleFavorite(un.dataset.unpin); return; }
    const li = e.target.closest('.side-item[data-path]');
    if (li) navigate(li.dataset.path);
  };

  const items = $('items');
  items.addEventListener('mousedown', (e) => {
    if (e.button === 1) return;
    const el = e.target.closest('[data-i]');
    $('content').focus({ preventScroll: true });
    if (!el) { if (!e.ctrlKey && !e.shiftKey) { state.sel.clear(); updateSelClasses(); } return; }
    const i = +el.dataset.i;
    if (e.button === 2 && state.sel.has(state.shown[i].path)) return;
    selectIndex(i, e);
  });
  items.addEventListener('dblclick', (e) => {
    const el = e.target.closest('[data-i]');
    if (el) openItem(state.shown[+el.dataset.i]);
  });
  $('content').addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (state.cur === HOME) return;
    const el = e.target.closest('[data-i]');
    if (el) itemMenu(e.clientX, e.clientY); else backgroundMenu(e.clientX, e.clientY);
  });

  document.addEventListener('mousedown', (e) => { if (!e.target.closest('#menu')) hideMenu(); });
  $('overlay').addEventListener('mousedown', (e) => { if (e.target === $('overlay')) closeModal(); });
  window.addEventListener('mouseup', (e) => { if (e.button === 3) goBack(); if (e.button === 4) goForward(); });
  window.addEventListener('blur', hideMenu);

  document.addEventListener('keydown', (e) => {
    if (!$('overlay').hidden) { if (e.key === 'Escape') closeModal(); return; }
    if (previewKey(e)) return;
    if (!$('menu').hidden && e.key === 'Escape') return hideMenu();
    const inSearch = document.activeElement === $('search');
    if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('search').focus(); $('search').select(); return; }
    if (e.key === 'F5') { e.preventDefault(); return refresh(); }
    if (e.altKey && e.key === 'ArrowLeft') return goBack();
    if (e.altKey && e.key === 'ArrowRight') return goForward();
    if (e.altKey && e.key === 'ArrowUp') return goUp();
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); return newFolder(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); return editPath(); }
    if (inSearch) {
      if (e.key === 'Escape') { $('search').value = ''; leaveDeepSearch().then(render); $('content').focus({ preventScroll: true }); }
      if (e.key === 'Enter' && !state.deep && $('search').value.trim()) return deepSearch();
      if (e.key === 'ArrowDown' || e.key === 'Enter') { $('content').focus({ preventScroll: true }); if (state.shown.length) selectIndex(0); }
      return;
    }
    if (document.activeElement?.tagName === 'INPUT') return;
    if (state.cur !== HOME && e.ctrlKey && !e.shiftKey) {
      const k = e.key.toLowerCase();
      if (k === 'c') { e.preventDefault(); return copySelection('copy'); }
      if (k === 'x') { e.preventDefault(); return copySelection('move'); }
      if (k === 'v') { e.preventDefault(); return pasteInto(); }
      if (k === 'z') { e.preventDefault(); return api.canUndo().then((ok) => ok ? undoOrganize() : toast('Nada para desfazer')); }
    }
    if (e.key === 'Backspace') return goUp();
    if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); state.shown.forEach((it) => state.sel.add(it.path)); return updateSelClasses(); }
    const sel = selectedItems();
    if (e.key === 'Enter' && sel.length === 1) return openItem(sel[0]);
    if (e.key === ' ' && sel.length) { e.preventDefault(); return openPreview(state.shown.indexOf(state.shown[state.focus]?.path && state.sel.has(state.shown[state.focus].path) ? state.shown[state.focus] : sel[0])); }
    if (e.key === 'Delete' && sel.length) return confirmTrash(sel);
    if (e.key === 'F2' && sel.length === 1) return startRename(sel[0]);
    if (e.key === 'Escape') { state.sel.clear(); return updateSelClasses(); }

    const arrows = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 'down', ArrowUp: 'up' };
    if (e.key in arrows && state.shown.length) {
      e.preventDefault();
      let step = arrows[e.key];
      if (typeof step === 'string') {
        let cols = 1;
        if (state.view === 'grid') {
          const tiles = $('items').querySelectorAll('.tile');
          const top = tiles[0]?.offsetTop;
          cols = [...tiles].filter((t) => t.offsetTop === top).length || 1;
        }
        step = step === 'down' ? cols : -cols;
      }
      const from = state.focus < 0 ? (step > 0 ? -1 : state.shown.length) : state.focus;
      selectIndex(Math.max(0, Math.min(state.shown.length - 1, from + step)), { shiftKey: e.shiftKey });
      return;
    }
    // Digitar uma letra pula para o primeiro item com esse nome
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey) {
      const k = norm(e.key);
      const start = state.anchor + 1;
      const order = [...state.shown.keys()].map((n) => (n + start) % state.shown.length);
      const hit = order.find((n) => norm(state.shown[n].name).startsWith(k));
      if (hit != null) selectIndex(hit);
    }
  });
}

// ---------- Início ----------

// Espera todos os scripts da página (look.js, dashboard.js) carregarem antes de começar
window.addEventListener('DOMContentLoaded', async function init() {
  state.settings = await api.getSettings();
  applyLook();
  state.view = state.settings.view || 'grid';
  if (state.settings.sort) state.sort = state.settings.sort;
  bindEvents();
  await buildSidebar();
  // Janela aberta pela busca (Ctrl+Shift+F): começa já na pasta do item escolhido
  const pending = await api.takePendingNav();
  if (pending) openFound(pending.dir, pending.select);
  else await navigate(HOME, { push: false });
  $('content').focus({ preventScroll: true });
});
