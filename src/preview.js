// Pré-visualização rápida (barra de espaço), como o Quick Look do Mac

const TEXT_EXTS = new Set(['.txt', '.md', '.csv', '.json', '.js', '.ts', '.css', '.html', '.xml', '.log', '.ini', '.srt', '.py', '.bat', '.yml', '.yaml', '.cfg']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif']);

const ql = { index: -1 };
const isPreviewOpen = () => !$('ql').hidden;

async function openPreview(index) {
  const it = state.shown[index];
  if (!it) return;
  ql.index = index;
  selectIndex(index);
  const box = $('ql');
  box.hidden = false;
  const url = it.isDir ? null : await api.fileUrl(it.path);
  if (ql.index !== index) return;
  let body;
  if (it.isDir) {
    body = `<div class="ql-icon">${folderIcon(colorOf(it.path))}</div>`;
  } else if (IMAGE_EXTS.has(it.ext)) {
    body = `<img class="ql-media" src="${esc(url)}" draggable="false">`;
  } else if (VIDEO_EXTS.has(it.ext)) {
    body = `<video class="ql-media" src="${esc(url)}" controls autoplay></video>`;
  } else if (AUDIO_EXTS.has(it.ext)) {
    body = `<div class="ql-audio"><div class="ql-icon">${fileIcon(it)}</div><audio src="${esc(url)}" controls autoplay></audio></div>`;
  } else if (it.ext === '.pdf') {
    body = `<iframe class="ql-pdf" src="${esc(url)}"></iframe>`;
  } else if (TEXT_EXTS.has(it.ext)) {
    body = '<pre class="ql-text">Carregando…</pre>';
  } else if (it.thumb) {
    const t = await api.thumb(it.path, it.mtime);
    body = t ? `<img class="ql-media" src="${t}" draggable="false">` : `<div class="ql-icon">${fileIcon(it)}</div>`;
  } else {
    body = `<div class="ql-icon">${fileIcon(it)}</div><p class="ql-none">Sem pré-visualização para este tipo de arquivo</p>`;
  }
  const size = it.isDir ? sizeText(it) : fmtSize(it.size);
  box.innerHTML = `
    <div class="ql-card">
      <header class="ql-head">
        <div class="ql-title"><b>${esc(it.name)}</b><span>${esc(typeOf(it))} · <span data-size="${esc(it.path)}">${size}</span> · ${fmtDate(it.mtime)}</span></div>
        <button class="pill soft-btn" id="qlOpen">${ic('open', 15)}Abrir</button>
        <button class="icon-btn" id="qlReveal" title="Mostrar no Explorador">${ic('reveal', 16)}</button>
        <button class="icon-btn" id="qlClose" title="Fechar (Espaço ou Esc)">${ic('close', 16)}</button>
      </header>
      <div class="ql-body">${body}</div>
      <footer class="ql-foot">${index + 1} de ${state.shown.length} · use ← → para passar</footer>
    </div>`;
  if (it.isDir) requestSize(it);
  if (TEXT_EXTS.has(it.ext)) {
    api.readText(it.path).then((txt) => {
      const pre = box.querySelector('.ql-text');
      if (pre && ql.index === index) pre.textContent = txt || '(arquivo vazio)';
    }).catch(() => { const pre = box.querySelector('.ql-text'); if (pre) pre.textContent = 'Não foi possível ler o arquivo.'; });
  }
  $('qlOpen').onclick = () => { closePreview(); openItem(it); };
  $('qlReveal').onclick = () => api.showInExplorer(it.path);
  $('qlClose').onclick = closePreview;
}

function closePreview() {
  const box = $('ql');
  box.querySelectorAll('video, audio').forEach((m) => m.pause());
  box.hidden = true;
  box.innerHTML = '';
  ql.index = -1;
  $('content').focus({ preventScroll: true });
}

function previewKey(e) {
  if (!isPreviewOpen()) return false;
  if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); closePreview(); return true; }
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); openPreview(Math.min(state.shown.length - 1, ql.index + 1)); return true; }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); openPreview(Math.max(0, ql.index - 1)); return true; }
  if (e.key === 'Enter') { const it = state.shown[ql.index]; closePreview(); if (it) openItem(it); return true; }
  return true; // outras teclas não mexem na lista por trás
}
