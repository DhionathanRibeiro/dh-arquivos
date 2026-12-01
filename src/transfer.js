// Copiar, recortar, colar e arrastar e soltar

const clip = { mode: null, paths: [] }; // mode: 'copy' ou 'move'

function copySelection(mode) {
  const sel = selectedItems();
  if (!sel.length) return;
  clip.mode = mode;
  clip.paths = sel.map((s) => s.path);
  markCut();
  toast(mode === 'move'
    ? `${sel.length} ${sel.length > 1 ? 'itens recortados' : 'item recortado'}. Abra a pasta de destino e aperte Ctrl+V`
    : `${sel.length} ${sel.length > 1 ? 'itens copiados' : 'item copiado'}. Abra a pasta de destino e aperte Ctrl+V`);
}

// Deixa apagados os itens recortados, como no Explorador
function markCut() {
  const cut = clip.mode === 'move' ? new Set(clip.paths.map((p) => p.toLowerCase())) : new Set();
  $('items').querySelectorAll('[data-i]').forEach((el) => {
    const it = state.shown[+el.dataset.i];
    el.classList.toggle('cut', !!it && cut.has(it.path.toLowerCase()));
  });
}

async function pasteInto(dir = state.cur) {
  if (!clip.paths.length || !dir || dir === HOME) return;
  const mode = clip.mode;
  const res = await transfer(clip.paths, dir, mode);
  if (mode === 'move' && res) { clip.mode = null; clip.paths = []; }
}

// Faz a cópia ou a movimentação e avisa o resultado
async function transfer(paths, dir, mode) {
  const n = paths.length;
  toast(`${mode === 'move' ? 'Movendo' : 'Copiando'} ${n} ${n > 1 ? 'itens' : 'item'}…`, null, 600000);
  let res;
  try { res = await api.paste(paths, dir, mode); } catch (err) { toast(`Não foi possível ${mode === 'move' ? 'mover' : 'copiar'}.`); return null; }
  if (mode === 'move' && res.moves.length) await moveFolderMeta(res.moves);
  await forgetSizes(dir);
  for (const p of paths) await forgetSizes(p.replace(/\\[^\\]+$/, ''));
  if (state.cur !== HOME) {
    state.sel = new Set(res.moves.filter((m) => m.to.toLowerCase().startsWith(state.cur.toLowerCase())).map((m) => m.to));
    await refresh();
  }
  const verb = mode === 'move' ? 'movido' : 'copiado';
  const msg = res.done
    ? `${res.done} ${res.done > 1 ? `itens ${verb}s` : `item ${verb}`} para “${labelFor(dir, baseName(dir))}”`
    : 'Nada foi alterado';
  toast(`${msg}${res.errors.length ? ` · ${res.errors.length} com erro: ${res.errors[0]}` : ''}`,
    mode === 'move' && res.done ? { text: 'Desfazer', run: undoOrganize } : null, res.errors.length ? 9000 : 6000);
  return res;
}

// ---------- Arrastar e soltar ----------

const sameDrive = (a, b) => a.slice(0, 2).toLowerCase() === b.slice(0, 2).toLowerCase();

function bindDragAndDrop() {
  const items = $('items');

  // Arrastar itens: o Windows cuida do arrasto, então dá para soltar no Explorer, no Premiere, no CapCut…
  items.addEventListener('dragstart', (e) => {
    const el = e.target.closest('[data-i]');
    if (!el) return;
    const it = state.shown[+el.dataset.i];
    if (!state.sel.has(it.path)) selectIndex(+el.dataset.i);
    e.preventDefault();
    api.startDrag(selectedItems().map((s) => s.path));
  });

  const targetOf = (e) => {
    const side = e.target.closest('.side-item[data-path]');
    if (side && side.dataset.path !== HOME) return { el: side, dir: side.dataset.path };
    const el = e.target.closest('[data-i]');
    if (el) {
      const it = state.shown[+el.dataset.i];
      if (it?.isDir) return { el, dir: it.path };
    }
    if (e.target.closest('#content') && state.cur && state.cur !== HOME && !state.deep) return { el: $('content'), dir: state.cur };
    return null;
  };
  let lastEl = null;
  const clear = () => { if (lastEl) lastEl.classList.remove('drop-target'); lastEl = null; };

  document.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    const t = targetOf(e);
    e.preventDefault();
    if (!t) { e.dataTransfer.dropEffect = 'none'; clear(); return; }
    e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
    if (lastEl !== t.el) { clear(); lastEl = t.el; lastEl.classList.add('drop-target'); }
  });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) clear(); });
  document.addEventListener('drop', async (e) => {
    e.preventDefault();
    clear();
    const t = targetOf(e);
    if (!t) return;
    const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    // Como no Explorador: no mesmo disco move, em outro disco copia. Ctrl força copiar.
    const mode = e.ctrlKey || !paths.every((p) => sameDrive(p, t.dir)) ? 'copy' : 'move';
    const outside = paths.filter((p) => p.toLowerCase() !== t.dir.toLowerCase() && p.replace(/\\[^\\]+$/, '').toLowerCase() !== t.dir.toLowerCase());
    if (!outside.length) return;
    await transfer(outside, t.dir, mode);
  });
}
