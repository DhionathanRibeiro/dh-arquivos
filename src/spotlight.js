// Busca no computador inteiro (Ctrl+Shift+F)
const api = window.spotApi;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const S = { look: null, index: null, items: [], order: [], sel: 0, seq: 0, q: '' };
const icons = new Map(); // caminho ou extensão -> data URL (miniatura ou ícone do Windows)

// ---------- Aparência ----------

function applyLook(look) {
  S.look = look;
  document.documentElement.dataset.theme = look.theme;
  const acc = ACCENTS[look.accent] || ACCENTS.blue;
  document.documentElement.style.setProperty('--accent', acc[look.theme]);
}

// ---------- Tipos ----------

const APP_EXTS = new Set(['.exe', '.lnk', '.url', '.appref-ms']);
const GROUPS = [
  ['app', 'Aplicativos'], ['folder', 'Pastas'], ['Documentos', 'Documentos'], ['Fotos', 'Fotos'],
  ['Vídeos', 'Vídeos'], ['Músicas', 'Músicas'], ['Projetos', 'Projetos'], ['Download', 'Compactados e instaladores'], ['other', 'Outros'],
];
const kindOf = (it) => (it.isDir ? 'folder' : APP_EXTS.has(it.ext) ? 'app' : it.category || 'other');
const KIND_LABEL = { folder: 'Pasta', app: 'Aplicativo', Fotos: 'Imagem', 'Vídeos': 'Vídeo', 'Músicas': 'Música', Documentos: 'Documento', Projetos: 'Projeto', Download: 'Arquivo' };
const kindLabel = (it) => {
  const k = kindOf(it);
  if (it.ext === '.lnk') return 'Atalho de programa';
  const ext = it.ext ? it.ext.slice(1).toUpperCase() : '';
  return k === 'folder' ? 'Pasta' : `${KIND_LABEL[k] || 'Arquivo'}${ext ? ` ${ext}` : ''}`;
};
const displayName = (it) => (it.ext === '.lnk' ? it.name.slice(0, -4) : it.name);

function fmtSize(b) {
  if (b == null) return '—';
  const u = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${i ? b.toFixed(b < 10 ? 1 : 0).replace('.', ',') : b} ${u[i]}`;
}
const dateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// Destaca no nome as partes digitadas (ignorando acentos e maiúsculas)
function highlight(name, q) {
  const f = fold(name);
  const marks = new Array(name.length).fill(false);
  for (const t of fold(q).split(/\s+/).filter(Boolean)) {
    const i = f.indexOf(t);
    if (i >= 0 && f.length === name.length) for (let k = i; k < i + t.length; k++) marks[k] = true;
  }
  let out = '', open = false;
  for (let k = 0; k < name.length; k++) {
    if (marks[k] !== open) { out += marks[k] ? '<mark>' : '</mark>'; open = marks[k]; }
    out += esc(name[k]);
  }
  return out + (open ? '</mark>' : '');
}

// ---------- Ícones ----------

function folderTint(p) { return S.look.folderColors[p.toLowerCase()] || S.look.folderDefault; }

function iconHtml(it) {
  const cached = icons.get(it.path);
  if (it.isDir) return folderIcon(folderTint(it.path));
  if (cached) return `<img class="${it.thumb ? 'photo' : ''}" src="${cached}" alt="">`;
  return fileIcon(it);
}

// Miniaturas de fotos e vídeos, e os ícones de verdade dos programas
async function loadIcon(it, seq) {
  if (it.isDir || icons.has(it.path)) return;
  let url = null;
  if (it.thumb) url = await api.thumb(it.path, it.mtime);
  else if (APP_EXTS.has(it.ext) || it.ext === '.ico') url = await api.fileIcon(it.path);
  else return;
  if (!url || seq !== S.seq) return;
  icons.set(it.path, url);
  document.querySelectorAll(`[data-p="${CSS.escape(it.path)}"] .hit-ic`).forEach((el) => (el.innerHTML = iconHtml(it)));
  if (S.order[S.sel] === it) renderPeek();
}

// ---------- Busca ----------

let typing = null;
$('q').addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(run, 35);
});

async function run() {
  const q = $('q').value.trim();
  const seq = ++S.seq;
  S.q = q;
  if (!q) { S.items = []; S.order = []; render(); return; }
  const r = await api.query(q);
  if (seq !== S.seq) return; // já digitou outra coisa
  S.index = r.index;
  S.items = r.items || [];
  S.sel = 0;
  render(r);
  api.thumbCancel();
  for (const it of S.order.slice(0, 40)) loadIcon(it, seq);
}

function groupItems(items) {
  const by = new Map(GROUPS.map(([k]) => [k, []]));
  for (const it of items.slice(1)) by.get(kindOf(it))?.push(it);
  const out = [];
  if (items[0]) out.push({ title: 'Melhor resultado', items: [items[0]] });
  for (const [k, title] of GROUPS) if (by.get(k).length) out.push({ title, items: by.get(k).slice(0, 8) });
  return out;
}

function render(r = {}) {
  const q = S.q;
  const groups = groupItems(S.items);
  S.order = groups.flatMap((g) => g.items);
  $('body').hidden = !S.order.length;
  $('foot').hidden = !q;
  $('count').textContent = q && r.total ? (r.total > S.items.length ? `${r.total.toLocaleString('pt-BR')} encontrados` : '') : '';
  renderNote(r);
  renderIndexInfo();
  let i = 0;
  $('list').innerHTML = groups.map((g) => `<div class="group"><div class="group-title">${g.title}</div>${g.items.map((it) => {
    const idx = i++;
    return `<div class="hit${idx === S.sel ? ' sel' : ''}" data-i="${idx}" data-p="${esc(it.path)}" draggable="true">
      <div class="hit-ic">${iconHtml(it)}</div>
      <div class="hit-txt"><div class="hit-name">${highlight(displayName(it), q)}</div><div class="hit-where"><bdi>${esc(it.dir)}</bdi></div></div>
    </div>`;
  }).join('')}</div>`).join('');
  renderPeek();
  fit();
}

function renderNote(r) {
  const note = $('note');
  const ix = S.index || {};
  if (S.q && !S.order.length) {
    note.hidden = false;
    if (ix.building && !ix.count) {
      note.innerHTML = `<b>Preparando a busca pela primeira vez…</b><br>${(ix.progress || 0).toLocaleString('pt-BR')} itens lidos. Isso só acontece uma vez; depois é instantâneo.<div class="bar-track"><i></i></div>`;
    } else {
      note.innerHTML = `Nada encontrado para “<b>${esc(S.q)}</b>”.`;
    }
  } else note.hidden = true;
}

function renderIndexInfo() {
  const ix = S.index;
  if (!ix) return;
  const when = ix.built ? new Date(ix.built).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  $('idx').textContent = ix.building
    ? `atualizando… ${(ix.progress || 0).toLocaleString('pt-BR')} itens`
    : ix.count ? `${ix.count.toLocaleString('pt-BR')} itens · ${when}` : '';
}

function renderPeek() {
  const it = S.order[S.sel];
  if (!it) { $('peek').innerHTML = ''; return; }
  const img = icons.get(it.path);
  const art = it.isDir ? folderIcon(folderTint(it.path))
    : img ? `<img class="${it.thumb ? '' : 'icon'}" src="${img}" alt="">` : fileIcon(it);
  $('peek').innerHTML = `
    <div class="peek-art" draggable="true" title="Arraste para levar">${art}</div>
    <div class="peek-name">${esc(displayName(it))}</div>
    <div class="peek-kind">${kindLabel(it)}</div>
    <dl class="peek-meta">
      ${it.isDir ? '' : `<div><dt>Tamanho</dt><dd>${fmtSize(it.size)}</dd></div>`}
      <div><dt>Modificado</dt><dd>${it.mtime ? dateFmt.format(it.mtime) : '—'}</dd></div>
    </dl>
    <div class="peek-path">${esc(it.path)}</div>
    <div class="peek-actions">
      <button class="main" data-act="open">${ic('open', 14)}Abrir</button>
      <button data-act="reveal">${ic('reveal', 14)}Na pasta</button>
      <button data-act="app">${ic('folder', 14)}No DH Arquivos</button>
      <button data-act="copy">${ic('copy', 14)}Copiar caminho</button>
    </div>`;
}

// A janela cresce e encolhe com o conteúdo
function fit() {
  const body = !$('body').hidden ? Math.min(440, Math.max(S.order.length ? 400 : 0, $('list').scrollHeight + 2)) : 0;
  const h = 74 + body + ($('note').hidden ? 0 : $('note').offsetHeight) + ($('foot').hidden ? 0 : 32) + 2;
  if (!$('body').hidden) $('body').style.height = `${body}px`;
  api.resize(h);
}

// ---------- Ações ----------

function select(i) {
  if (!S.order.length) return;
  S.sel = Math.max(0, Math.min(S.order.length - 1, i));
  document.querySelectorAll('.hit.sel').forEach((el) => el.classList.remove('sel'));
  const el = document.querySelector(`.hit[data-i="${S.sel}"]`);
  if (el) { el.classList.add('sel'); el.scrollIntoView({ block: 'nearest' }); }
  renderPeek();
}

async function act(kind, it = S.order[S.sel]) {
  if (!it) return;
  if (kind === 'open') { api.hide(); await api.open(it.path); }
  else if (kind === 'reveal') { api.hide(); await api.showInExplorer(it.path); }
  else if (kind === 'app') await api.openInApp(it.path, it.isDir);
  else if (kind === 'copy') { await api.copyPath(it.path); flash('Caminho copiado'); }
}

function flash(text) {
  const c = $('count'), old = c.textContent;
  c.textContent = text;
  setTimeout(() => { if (c.textContent === text) c.textContent = old; }, 1400);
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    if ($('q').value) { $('q').value = ''; run(); } else api.hide();
  } else if (e.key === 'ArrowDown') { e.preventDefault(); select(S.sel + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); select(S.sel - 1); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    act(e.ctrlKey ? 'reveal' : e.altKey ? 'app' : 'open');
  } else if (e.key.toLowerCase() === 'c' && e.ctrlKey && e.shiftKey) { e.preventDefault(); act('copy'); }
});

$('list').addEventListener('mousemove', (e) => {
  const el = e.target.closest('.hit');
  if (el && +el.dataset.i !== S.sel) select(+el.dataset.i);
});
$('list').addEventListener('dblclick', (e) => { if (e.target.closest('.hit')) act('open'); });
$('list').addEventListener('click', (e) => { const el = e.target.closest('.hit'); if (el) { select(+el.dataset.i); $('q').focus(); } });
$('peek').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act); });

// Arrastar para qualquer lugar: Explorer, área de trabalho, Premiere, CapCut, WhatsApp…
document.addEventListener('dragstart', (e) => {
  const hit = e.target.closest('.hit, .peek-art');
  if (!hit) return;
  e.preventDefault();
  const it = hit.classList.contains('hit') ? S.order[+hit.dataset.i] : S.order[S.sel];
  if (it) api.startDrag([it.path], icons.get(it.path));
});

// ---------- Abrir e fechar ----------

function onShow(look) {
  if (look) applyLook(look);
  const spot = $('spot');
  spot.classList.remove('in'); void spot.offsetWidth; spot.classList.add('in');
  $('q').focus();
  $('q').select();
  if ($('q').value.trim()) run(); else fit();
}
api.onShow(onShow);
api.onHidden(() => api.thumbCancel());
api.onIndexState((ix) => {
  S.index = ix;
  renderIndexInfo();
  if (S.q) { if (!S.order.length || !ix.building) run(); }
});

(async () => {
  const { look, index } = await api.init();
  applyLook(look);
  S.index = index;
  onShow();
})();
