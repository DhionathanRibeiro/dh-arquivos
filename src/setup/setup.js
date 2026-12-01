// Etapas do instalador: boas-vindas → termos → local → instalando → pronto
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mode = new URLSearchParams(location.search).get('mode') || 'setup';
document.title = mode === 'uninstall' ? 'Remover DH Arquivos' : 'Instalar DH Arquivos';
const fmt = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB').replace('.', ',');

$('btnMin').innerHTML = `<svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 6h8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
$('btnClose').innerHTML = ic('close', 12);
$('btnMin').onclick = () => setup.minimize();
let busy = false;
$('btnClose').onclick = () => { if (!busy) setup.close(); };

const state = { info: null, accepted: false, dir: '', free: null, desktop: true, startMenu: true, startup: true, openAfter: true, wipeData: false };

// Troca de etapa: a atual sai para a esquerda desfocando, a nova entra
let current = null;
let stepIndex = -1;
function show(html, { index, back = false, center = false } = {}) {
  const stage = $('stage');
  if (current) {
    const old = current;
    old.classList.add('out');
    setTimeout(() => old.remove(), 280);
  }
  const el = document.createElement('section');
  el.className = `step${center ? ' center' : ''}${back ? ' back' : ''}`;
  el.innerHTML = html;
  stage.appendChild(el);
  current = el;
  if (index !== undefined) stepIndex = index;
  renderDots();
  return el;
}
function renderDots() {
  const total = mode === 'uninstall' ? 0 : 4;
  $('dots').innerHTML = Array.from({ length: total }, (_, i) => `<i class="${i === stepIndex ? 'on' : ''}"></i>`).join('');
}
const rise = (i, extra = '') => `class="rise" style="animation-delay:${0.08 + i * 0.12}s;${extra}"`;

// ---------- Instalar ----------

function welcome(back) {
  const v = state.info?.version || '';
  const el = show(`
    <span class="logo rise" style="animation-delay:.08s"></span>
    <h1 ${rise(1, 'margin-top:20px')}>DH Arquivos</h1>
    <p class="sub" ${rise(2, 'margin-top:8px')}>Suas pastas organizadas, e tudo a um Ctrl+Shift+F.</p>
    <p class="small" ${rise(3, 'margin-top:6px')}>${state.info?.updating ? 'Atualizar para a versão' : 'Versão'} ${esc(v)}</p>
    <div class="actions" style="position:absolute;left:56px;right:56px;bottom:0"><span class="spacer"></span><button class="btn primary" id="go">${state.info?.updating ? 'Atualizar' : 'Começar'}</button></div>`,
    { index: 0, back, center: true });
  el.querySelector('#go').onclick = terms;
}

function terms(back) {
  const el = show(`
    <h2 style="margin-top:6px">Termos de uso</h2>
    <p class="sub">Leia com atenção antes de continuar.</p>
    <div class="terms">${TERMS.replace('__VERSION__', esc(state.info?.version || ''))}</div>
    <label class="check"><input type="checkbox" class="toggle" id="ok" ${state.accepted ? 'checked' : ''}><span>Li e aceito os termos de uso</span></label>
    <div class="actions" style="padding-top:18px"><button class="link" id="back">Voltar</button><span class="spacer"></span><button class="btn primary" id="go" ${state.accepted ? '' : 'disabled'}>Continuar</button></div>`,
    { index: 1, back: back === true });
  const ok = el.querySelector('#ok');
  const go = el.querySelector('#go');
  ok.onchange = () => { state.accepted = ok.checked; go.disabled = !ok.checked; };
  el.querySelector('#back').onclick = () => welcome(true);
  go.onclick = () => state.accepted && where();
}

function spaceText() {
  const need = state.info.size;
  if (state.free == null) return { text: `Precisa de ${fmt(need)}`, low: false };
  const low = state.free < need * 1.1;
  return { text: `Precisa de ${fmt(need)} · ${fmt(state.free)} livres${low ? ' — espaço insuficiente' : ''}`, low };
}

function where(back) {
  const sp = spaceText();
  const el = show(`
    <h2 style="margin-top:6px">Onde instalar</h2>
    <p class="sub">Só para a sua conta do Windows. Não precisa de administrador.</p>
    <div class="path">${ic('folder', 15)}<span id="dir" title="${esc(state.dir)}">${esc(state.dir)}</span><button class="btn" id="change">Alterar</button></div>
    <p class="small space${sp.low ? ' low' : ''}" id="space">${esc(sp.text)}</p>
    <div class="opts">
      <label class="check"><input type="checkbox" class="toggle" id="desk" ${state.desktop ? 'checked' : ''}><span>Atalho na área de trabalho</span></label>
      <label class="check"><input type="checkbox" class="toggle" id="start" ${state.startMenu ? 'checked' : ''}><span>Atalho no menu Iniciar</span></label>
      <label class="check"><input type="checkbox" class="toggle" id="boot" ${state.startup ? 'checked' : ''}><span>Iniciar com o Windows, na bandeja (busca no Ctrl+Shift+F)</span></label>
    </div>
    <div class="actions"><button class="link" id="back">Voltar</button><span class="spacer"></span><button class="btn primary" id="go" ${sp.low ? 'disabled' : ''}>Instalar</button></div>`,
    { index: 2, back: back === true });
  el.querySelector('#change').onclick = async () => {
    const r = await setup.pick(state.dir);
    if (!r) return;
    state.dir = r.dir;
    state.free = r.free;
    el.querySelector('#dir').textContent = r.dir;
    el.querySelector('#dir').title = r.dir;
    const s = spaceText();
    el.querySelector('#space').textContent = s.text;
    el.querySelector('#space').classList.toggle('low', s.low);
    el.querySelector('#go').disabled = s.low;
  };
  el.querySelector('#desk').onchange = (e) => (state.desktop = e.target.checked);
  el.querySelector('#start').onchange = (e) => (state.startMenu = e.target.checked);
  el.querySelector('#boot').onchange = (e) => (state.startup = e.target.checked);
  el.querySelector('#back').onclick = () => terms(true);
  el.querySelector('#go').onclick = install;
}

async function install() {
  busy = true;
  const el = show(`
    <span class="logo rise" style="width:56px;height:56px"></span>
    <h2 ${rise(1, 'margin-top:18px')}>Instalando…</h2>
    <div class="bar" ${rise(2)}><i id="bar"></i></div>
    <p class="small pct" id="pct">0%</p>
    <p class="small file" id="file"></p>`,
    { index: 3, center: true });
  setup.onProgress((p) => {
    const pct = p.total ? Math.min(100, Math.round((100 * p.done) / p.total)) : 0;
    el.querySelector('#bar').style.width = pct + '%';
    el.querySelector('#pct').textContent = pct + '%';
    el.querySelector('#file').textContent = p.file ? p.file.split(/[\\/]/).pop() : '';
  });
  const r = await setup.install({ dir: state.dir, desktop: state.desktop, startMenu: state.startMenu, startup: state.startup });
  busy = false;
  if (!r.ok) return failed(r.error);
  setTimeout(done, 450);
}

function failed(msg) {
  const el = show(`
    <h2>Não deu certo</h2>
    <p class="err">${esc(msg)}</p>
    <div class="actions" style="position:absolute;left:56px;right:56px;bottom:0"><button class="link" id="close">Fechar</button><span class="spacer"></span><button class="btn primary" id="retry">Tentar de novo</button></div>`,
    { index: 3, center: true });
  el.querySelector('#retry').onclick = install;
  el.querySelector('#close').onclick = () => setup.close();
}

function done() {
  const el = show(`
    <span class="done-ic"><svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
    <h2 ${rise(1)}>Tudo pronto</h2>
    <p class="sub" ${rise(2)}>O DH Arquivos foi ${state.info.updating ? 'atualizado' : 'instalado'}.</p>
    <label class="check" ${rise(3, 'margin-top:22px')}><input type="checkbox" class="toggle" id="open" checked><span>Abrir agora</span></label>
    <div class="actions" style="position:absolute;left:56px;right:56px;bottom:0"><span class="spacer"></span><button class="btn primary" id="finish">Concluir</button></div>`,
    { index: 3, center: true });
  el.querySelector('#open').onchange = (e) => (state.openAfter = e.target.checked);
  el.querySelector('#finish').onclick = () => (state.openAfter ? setup.launch(state.dir) : setup.close());
}

// ---------- Desinstalar ----------

function uninstallAsk() {
  const el = show(`
    <span class="logo rise"></span>
    <h2 ${rise(1, 'margin-top:20px')}>Remover o DH Arquivos?</h2>
    <p class="sub" ${rise(2)}>O app e os atalhos serão removidos deste computador.</p>
    <label class="check" ${rise(3, 'margin-top:22px')}><input type="checkbox" class="toggle" id="wipe"><span>Apagar também cores de pastas, favoritos e preferências</span></label>
    <div class="actions" style="position:absolute;left:56px;right:56px;bottom:0"><span class="spacer"></span><button class="btn" id="cancel">Cancelar</button><button class="btn danger" id="go">Remover</button></div>`,
    { center: true });
  el.querySelector('#wipe').onchange = (e) => (state.wipeData = e.target.checked);
  el.querySelector('#cancel').onclick = () => setup.close();
  el.querySelector('#go').onclick = async () => {
    busy = true;
    show(`<span class="logo rise" style="width:56px;height:56px"></span><h2 ${rise(1, 'margin-top:18px')}>Removendo…</h2>`, { center: true });
    const r = await setup.uninstall({ wipeData: state.wipeData });
    busy = false;
    const end = show(`
      <span class="done-ic"><svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      <h2 ${rise(1)}>Removido</h2>
      <p class="sub" ${rise(2)}>Obrigado por usar o DH Arquivos.</p>
      <div class="actions" style="position:absolute;left:56px;right:56px;bottom:0"><span class="spacer"></span><button class="btn primary" id="finish">Fechar</button></div>`,
      { center: true });
    end.querySelector('#finish').onclick = () => setup.uninstallFinish(r.dir);
  };
}

(async () => {
  state.info = await setup.info();
  state.dir = state.info.dir;
  state.free = state.info.free;
  if (mode === 'uninstall') uninstallAsk(); else welcome();
})();
