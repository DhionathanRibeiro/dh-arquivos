// Tela Início: dashboard com a análise do disco
const dash = {
  root: null,
  data: null,
  scanning: false,
  progress: null,
  hover: null,
  ro: null,
};

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Ordem fixa das categorias: a cor acompanha a categoria, nunca a posição no ranking
const DCATS = {
  'Jogos': { slot: 1, icon: 'gamepad', label: 'Jogos' },
  'Vídeos': { slot: 2, icon: 'video', label: 'Vídeos' },
  'Fotos': { slot: 3, icon: 'photo', label: 'Fotos' },
  'Aplicativos': { slot: 4, icon: 'app', label: 'Aplicativos' },
  'Músicas': { slot: 5, icon: 'music', label: 'Músicas e áudios', short: 'Músicas' },
  'Downloads': { slot: 6, icon: 'zip', label: 'Downloads e ZIPs', short: 'Downloads' },
  'Documentos': { slot: 7, icon: 'doc', label: 'Documentos e projetos', short: 'Documentos' },
  'Sistema': { slot: 8, icon: 'gear', label: 'Sistema (Windows)', short: 'Sistema' },
  'Outros': { slot: 0, icon: 'dots', label: 'Outros' },
};
const catVar = (c) => `var(--s${DCATS[c].slot})`;
const pctFmt = (x) => (x < 0.01 && x > 0 ? '<1%' : `${Math.round(x * 100)}%`);
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function fmtCount(n) {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (n >= 1e4) return `${Math.round(n / 1e3).toLocaleString('pt-BR')} mil`;
  return n.toLocaleString('pt-BR');
}
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'agora mesmo';
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return `há ${d} dia${d > 1 ? 's' : ''}`;
}
const driveLabel = (root) => labelFor(root, root);

// ---------- Entrada ----------

async function showHome(force = false) {
  if (!dash.root) dash.root = state.settings.homeDrive || (state.drives.find((d) => d.letter !== 'C') || state.drives[0])?.path || 'C:\\';
  if (!dash.data || dash.data.root !== dash.root) dash.data = await api.analyzeLast(dash.root);
  if (force || !dash.data || dash.data.version !== 3) return startScan();
  renderDash(true);
}

async function startScan() {
  dash.scanning = true;
  dash.progress = null;
  renderDash();
  const res = await api.analyzeStart(dash.root);
  dash.scanning = false;
  if (res) dash.data = res;
  if (state.cur === HOME) renderDash(true);
}

api.onAnalyzeProgress((p) => {
  if (p.root !== dash.root) return;
  dash.progress = p;
  if (state.cur === HOME && dash.scanning) updateScanView();
});

function setDrive(root) {
  if (dash.scanning) api.analyzeCancel();
  dash.scanning = false;
  dash.root = root;
  dash.data = null;
  api.setSettings({ homeDrive: root });
  showHome();
}

// ---------- Estrutura da tela ----------

function headHtml() {
  const d = dash.data;
  const sub = dash.scanning ? 'Lendo todas as pastas…'
    : d ? `Analisado ${ago(d.scannedAt)} · ${fmtCount(d.files)} arquivos em ${fmtCount(d.dirs)} pastas` : '';
  return `
    <div class="dash-head">
      <div class="dash-title">
        <h1>Seu disco ${esc(driveLabel(dash.root))}</h1>
        <p>${sub}</p>
      </div>
      <div class="pill segmented drive-switch">
        ${state.drives.map((x) => `<button class="seg wide${x.path === dash.root ? ' on' : ''}" data-drive="${esc(x.path)}" title="${esc(x.label || 'Disco')} (${x.letter}:)">${x.letter}:</button>`).join('')}
      </div>
      <button class="pill soft-btn" id="dashRescan" ${dash.scanning ? 'disabled' : ''}>${ic('refresh', 15)}Analisar de novo</button>
    </div>`;
}

function renderDash(animate = false) {
  const host = $('dash');
  if (dash.scanning) {
    host.innerHTML = `${headHtml()}
      <div class="scan">
        <svg class="scan-ring" viewBox="0 0 200 200">
          <defs><linearGradient id="scanGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5ac8fa"/><stop offset="1" stop-color="#5e5ce6"/></linearGradient></defs>
          <circle cx="100" cy="100" r="84" class="scan-track"/>
          <circle cx="100" cy="100" r="84" class="scan-bar" id="scanBar" stroke-dasharray="527.8" stroke-dashoffset="527.8"/>
        </svg>
        <div class="scan-center"><b id="scanPct">0%</b><span>analisando</span></div>
        <p class="scan-count" id="scanCount">Começando…</p>
        ${/^c:/i.test(dash.root) ? '<p class="scan-hint">O disco do Windows tem centenas de milhares de arquivos pequenos. A análise leva cerca de 1 minuto.</p>' : ''}
        <p class="scan-path" id="scanPath"></p>
        <button class="ghost-btn" id="scanCancel">Cancelar</button>
      </div>`;
    bindHead();
    $('scanCancel').onclick = () => {
      api.analyzeCancel();
      dash.scanning = false;
      if (dash.data) return renderDash();
      host.innerHTML = `${headHtml()}<div class="scan"><p class="scan-count">Análise cancelada.</p></div>`;
      bindHead();
    };
    updateScanView();
    $('status').textContent = 'Analisando o disco…';
    return;
  }
  const d = dash.data;
  if (!d) { host.innerHTML = headHtml(); bindHead(); return; }

  const recs = buildRecs(d);
  const recTotal = recs.reduce((s, r) => s + r.size, 0);
  const used = d.used ?? d.total;
  const usedPct = d.capacity ? used / d.capacity : null;

  const freePct = d.capacity ? (d.free || 0) / d.capacity : 1;
  const warn = freePct < 0.1 ? `
    <div class="disk-warn" role="alert">
      <span class="dw-ic">${ic('bolt', 18)}</span>
      <div><b>Disco quase cheio: só ${fmtSize(d.free)} livres (${pctFmt(freePct)})</b>
      <span>${/^c:/i.test(dash.root) ? 'Com menos de 10% livre, o Windows fica lento e pode falhar nas atualizações. ' : ''}Comece pelas sugestões em “Como liberar espaço”: juntas elas liberam ${fmtSize(recTotal)}.</span></div>
    </div>` : '';

  host.innerHTML = `${headHtml()}${warn}
    <div class="tiles">
      <div class="tile-card glass-soft">
        <span class="tile-k">Espaço usado</span>
        <b class="tile-v" data-count="${used}" data-fmt="size">${fmtSize(used)}</b>
        ${d.capacity ? `<div class="cap-bar"><i style="--w:${(usedPct * 100).toFixed(1)}%"></i></div><span class="tile-s">${pctFmt(usedPct)} de ${fmtSize(d.capacity)}</span>` : ''}
      </div>
      <div class="tile-card glass-soft">
        <span class="tile-k">Espaço livre</span>
        <b class="tile-v" data-count="${d.free || 0}" data-fmt="size">${fmtSize(d.free || 0)}</b>
        <span class="tile-s">${d.capacity ? `${pctFmt(d.free / d.capacity)} do disco` : ''}</span>
      </div>
      <div class="tile-card glass-soft">
        <span class="tile-k">Arquivos</span>
        <b class="tile-v" data-count="${d.files}" data-fmt="count">${fmtCount(d.files)}</b>
        <span class="tile-s">em ${fmtCount(d.dirs)} pastas</span>
      </div>
      <button class="tile-card glass-soft tile-action" id="tileFree">
        <span class="tile-k">${ic('bolt', 14)}Dá para liberar</span>
        <b class="tile-v" data-count="${recTotal}" data-fmt="size">${fmtSize(recTotal)}</b>
        <span class="tile-s">em ${recs.length} sugest${recs.length === 1 ? 'ão' : 'ões'} · ver como ${ic('chevron', 12)}</span>
      </button>
    </div>

    <div class="dash-grid">
      <section class="card glass-soft">
        <header><h3>Do que é feito o seu disco</h3><p>Clique em uma categoria para ver o resumo</p></header>
        <div class="donut-wrap">
          <div class="donut" id="donut"></div>
          <div class="legend" id="legend" role="table"></div>
        </div>
      </section>
      <section class="card glass-soft">
        <header><h3>Como liberar espaço</h3><p>Ordenado pelo que mais libera</p></header>
        <div class="recs" id="recs">
          ${recs.length ? recs.map((r, i) => `
            <button class="rec" data-rec="${i}">
              <span class="rec-ic" style="--rc:${r.color}">${ic(r.icon, 17)}</span>
              <span class="rec-txt"><b>${esc(r.title)}</b><small>${esc(r.short)}</small></span>
              <span class="rec-size">${fmtSize(r.size)}</span>
              ${ic('chevron', 14)}
            </button>`).join('') : '<p class="muted pad">Nada para limpar por aqui. Seu disco está em ordem ✨</p>'}
        </div>
      </section>
      <section class="card glass-soft">
        <header><h3>Quanto entrou por mês</h3><p>Tamanho dos arquivos pela data em que foram modificados, nos últimos 12 meses</p></header>
        <div class="area" id="area"></div>
      </section>
      <section class="card glass-soft">
        <header><h3>Maiores pastas</h3><p>Clique para abrir · a cor mostra o tipo principal</p></header>
        <div class="bars" id="bars"></div>
      </section>
    </div>
    <aside class="drawer glass" id="drawer" hidden></aside>
    <div class="dash-tip" id="dashTip" hidden></div>`;

  bindHead();
  drawDonut(d, animate);
  drawLegend(d);
  drawArea(d, animate);
  drawBars(d, animate);
  if (animate && !reduceMotion) countUp();
  host.classList.toggle('animate', animate && !reduceMotion);

  $('tileFree').onclick = () => openRecsOverview(recs);
  host.querySelectorAll('[data-rec]').forEach((b) => (b.onclick = () => openRec(recs[+b.dataset.rec])));

  if (dash.ro) dash.ro.disconnect();
  let lastW = $('area').clientWidth;
  dash.ro = new ResizeObserver(() => {
    const w = $('area')?.clientWidth;
    if (w && Math.abs(w - lastW) > 4) { lastW = w; drawArea(d, false); }
  });
  dash.ro.observe($('area'));

  $('status').textContent = `${driveLabel(dash.root)} · ${fmtSize(used)} usados${d.free != null ? ` · ${fmtSize(d.free)} livres` : ''} · análise levou ${Math.max(1, Math.round(d.durationMs / 1000))} s`;
}

function bindHead() {
  $('dash').querySelectorAll('[data-drive]').forEach((b) => (b.onclick = () => setDrive(b.dataset.drive)));
  const r = $('dashRescan');
  if (r) r.onclick = () => startScan();
}

function updateScanView() {
  const p = dash.progress;
  if (!$('scanBar') || !p) return;
  const pct = p.used ? Math.min(0.99, p.bytes / p.used) : 0;
  $('scanBar').style.strokeDashoffset = 527.8 * (1 - pct);
  $('scanPct').textContent = `${Math.round(pct * 100)}%`;
  $('scanCount').textContent = `${fmtCount(p.files)} arquivos · ${fmtSize(p.bytes)}`;
  $('scanPath').textContent = p.current;
}

function countUp() {
  $('dash').querySelectorAll('[data-count]').forEach((el) => {
    const target = +el.dataset.count, isSize = el.dataset.fmt === 'size';
    const t0 = performance.now(), dur = 1100;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = isSize ? fmtSize(target * e) : fmtCount(Math.round(target * e));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// ---------- Rosca (pizza) ----------

function catList(d) {
  return Object.keys(DCATS).map((c) => ({ cat: c, ...d.cats[c] })).filter((c) => c.size > 0);
}

function arcPath(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0} ${y0}A${r1} ${r1} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${large} 0 ${x3} ${y3}Z`;
}

function drawDonut(d, animate) {
  const list = catList(d);
  const total = list.reduce((s, c) => s + c.size, 0) || 1;
  const C = 130, R1 = 118, R0 = 86, GAP = 0.018;
  const host = $('donut');
  host.innerHTML = `
    <svg viewBox="0 0 260 260" role="img" aria-label="Divisão do espaço por categoria">
      <defs>${list.map((c) => `
        <linearGradient id="dg-${DCATS[c.cat].slot}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style="stop-color:${catVar(c.cat)};stop-opacity:.7"/>
          <stop offset="1" style="stop-color:${catVar(c.cat)}"/>
        </linearGradient>`).join('')}
      </defs>
      <circle cx="${C}" cy="${C}" r="${(R0 + R1) / 2}" class="donut-track" stroke-width="${R1 - R0}"/>
      <g id="donutSegs"></g>
    </svg>
    <div class="donut-center" id="donutCenter"></div>`;
  const segs = $('donutSegs');
  const angles = [];
  let acc = 0;
  for (const c of list) {
    const a0 = (acc / total) * Math.PI * 2;
    acc += c.size;
    angles.push({ c, a0, a1: (acc / total) * Math.PI * 2 });
  }
  const paint = (k) => {
    const lim = k * Math.PI * 2;
    segs.innerHTML = angles.map(({ c, a0, a1 }) => {
      if (a0 >= lim) return '';
      const end = Math.min(a1, lim);
      const g = Math.min(GAP, (end - a0) / 3);
      if (end - a0 - g <= 0.001) return '';
      return `<path class="seg-arc" data-cat="${c.cat}" d="${arcPath(C, C, R0, R1, a0 + g / 2, end - g / 2)}" fill="url(#dg-${DCATS[c.cat].slot})"/>`;
    }).join('');
  };
  const center = (c) => {
    const el = $('donutCenter');
    if (!el) return;
    if (!c) {
      el.innerHTML = `<b>${fmtSize(total)}</b><span>em ${list.length} categorias</span>`;
    } else {
      el.innerHTML = `<span class="dc-name">${esc(DCATS[c.cat].label)}</span><b>${pctFmt(c.size / total)}</b><span>${fmtSize(c.size)}</span>`;
    }
  };
  center(null);
  if (animate && !reduceMotion) {
    const t0 = performance.now(), dur = 1000;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      paint(1 - Math.pow(1 - k, 3));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  } else paint(1);

  const setHover = (cat) => {
    segs.querySelectorAll('.seg-arc').forEach((s) => {
      const on = s.dataset.cat === cat;
      s.classList.toggle('on', on);
      s.classList.toggle('dim', !!cat && !on);
      if (on) {
        const a = angles.find((x) => x.c.cat === cat);
        const mid = (a.a0 + a.a1) / 2;
        s.style.transform = `translate(${Math.sin(mid) * 6}px, ${-Math.cos(mid) * 6}px)`;
      } else s.style.transform = '';
    });
    $('legend').querySelectorAll('[data-cat]').forEach((r) => r.classList.toggle('on', r.dataset.cat === cat));
    center(cat ? list.find((x) => x.cat === cat) : null);
  };
  dash.setHover = setHover;
  segs.addEventListener('mouseover', (e) => { const s = e.target.closest('.seg-arc'); if (s) setHover(s.dataset.cat); });
  segs.addEventListener('mouseleave', () => setHover(null));
  segs.addEventListener('click', (e) => { const s = e.target.closest('.seg-arc'); if (s) openCategory(s.dataset.cat); });
}

function drawLegend(d) {
  const list = catList(d);
  const total = list.reduce((s, c) => s + c.size, 0) || 1;
  $('legend').innerHTML = list.map((c) => `
    <button class="lg-row" data-cat="${c.cat}" role="row">
      <span class="lg-dot" style="background:${catVar(c.cat)}"></span>
      <span class="lg-name" role="cell" title="${esc(DCATS[c.cat].label)}">${esc(DCATS[c.cat].short || DCATS[c.cat].label)}</span>
      <span class="lg-pct" role="cell">${pctFmt(c.size / total)}</span>
      <span class="lg-size" role="cell">${fmtSize(c.size)}</span>
    </button>`).join('');
  $('legend').onmouseover = (e) => { const r = e.target.closest('[data-cat]'); if (r) dash.setHover(r.dataset.cat); };
  $('legend').onmouseleave = () => dash.setHover(null);
  $('legend').onclick = (e) => { const r = e.target.closest('[data-cat]'); if (r) openCategory(r.dataset.cat); };
}

// ---------- Área por mês ----------

function smoothPath(pts) {
  // Curva monotônica (não passa do valor real entre os pontos)
  const n = pts.length;
  if (n < 2) return '';
  const dx = [], dy = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; dy[i] = pts[i + 1][1] - pts[i][1]; m[i] = dy[i] / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${pts[i][0] + h} ${pts[i][1] + t[i] * h} ${pts[i + 1][0] - h} ${pts[i + 1][1] - t[i + 1] * h} ${pts[i + 1][0]} ${pts[i + 1][1]}`;
  }
  return d;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

function drawArea(d, animate) {
  const host = $('area');
  if (!host) return;
  const W = Math.max(280, host.clientWidth), H = 210;
  const L = 54, R = 14, T = 14, B = 28;
  const GB = 1024 ** 3;
  const vals = d.months.map((m) => m.size);
  const maxV = niceMax(Math.max(...vals) / GB) * GB;
  const x = (i) => L + (i * (W - L - R)) / (vals.length - 1);
  const y = (v) => T + (1 - v / maxV) * (H - T - B);
  const pts = vals.map((v, i) => [x(i), y(v)]);
  const line = smoothPath(pts);
  const ticks = [0, 0.5, 1].map((k) => k * maxV);
  const peak = vals.indexOf(Math.max(...vals));
  host.innerHTML = `
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tamanho dos arquivos por mês">
      <defs>
        <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style="stop-color:var(--brand-2);stop-opacity:.42"/>
          <stop offset=".6" style="stop-color:var(--brand-1);stop-opacity:.12"/>
          <stop offset="1" style="stop-color:var(--brand-1);stop-opacity:0"/>
        </linearGradient>
        <linearGradient id="areaLine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" style="stop-color:var(--brand-1)"/><stop offset="1" style="stop-color:var(--brand-2)"/>
        </linearGradient>
      </defs>
      ${ticks.map((v) => `<line class="grid-l" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis-t" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${fmtSize(v)}</text>`).join('')}
      ${d.months.map((m, i) => `<text class="axis-t" x="${x(i)}" y="${H - 8}" text-anchor="middle">${MONTHS[+m.key.slice(5) - 1]}</text>`).join('')}
      <path class="area-fill" d="${line}L${x(vals.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z" fill="url(#areaFill)"/>
      <path class="area-line" d="${line}" stroke="url(#areaLine)" pathLength="1"/>
      <circle class="area-peak" cx="${pts[peak][0]}" cy="${pts[peak][1]}" r="4.5"/>
      <text class="peak-t" x="${Math.min(pts[peak][0], W - R - 4)}" y="${Math.max(pts[peak][1] - 12, 12)}" text-anchor="${pts[peak][0] > W - 80 ? 'end' : 'middle'}">${fmtSize(vals[peak])}</text>
      <line class="cross" id="cross" y1="${T}" y2="${H - B}" visibility="hidden"/>
      <circle class="cross-dot" id="crossDot" r="5" visibility="hidden"/>
      <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="areaHit"/>
    </svg>`;
  if (animate && !reduceMotion) host.classList.add('draw'); else host.classList.remove('draw');

  const hit = $('areaHit');
  hit.onmousemove = (e) => {
    const r = hit.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (vals.length - 1));
    const [px, py] = pts[i];
    const cross = $('cross'), dot = $('crossDot');
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', px); dot.setAttribute('cy', py); dot.setAttribute('visibility', 'visible');
    const [yy, mm] = d.months[i].key.split('-');
    showTip(e, `<b>${MONTHS[+mm - 1]} de ${yy}</b><span>${fmtSize(vals[i])}</span>`);
  };
  hit.onmouseleave = () => { $('cross')?.setAttribute('visibility', 'hidden'); $('crossDot')?.setAttribute('visibility', 'hidden'); hideTip(); };
}

// ---------- Barras: maiores pastas ----------

function drawBars(d, animate) {
  const list = d.folders.slice(0, 8);
  const max = list[0]?.size || 1;
  $('bars').innerHTML = list.map((f, i) => `
    <button class="bar-row" data-i="${i}" title="${esc(f.path)}">
      <span class="bar-name">${esc(f.name)}</span>
      <span class="bar-track"><i style="--w:${Math.max(1.5, (f.size / max) * 100)}%;--bc:${catVar(f.cat)};--d:${i * 70}ms"></i></span>
      <span class="bar-val">${fmtSize(f.size)}</span>
    </button>`).join('') || '<p class="muted pad">Sem pastas para mostrar.</p>';
  $('bars').querySelectorAll('.bar-row').forEach((b) => {
    const f = list[+b.dataset.i];
    b.onmousemove = (e) => showTip(e, `<b>${esc(f.name)}</b><span>${fmtSize(f.size)} · ${fmtCount(f.files)} arquivos</span><span class="tip-cat"><i style="background:${catVar(f.cat)}"></i>${esc(DCATS[f.cat].label)}</span>`);
    b.onmouseleave = hideTip;
    b.onclick = () => { hideTip(); navigate(f.path); };
  });
}

function showTip(e, html) {
  const t = $('dashTip');
  if (!t) return;
  t.innerHTML = html;
  t.hidden = false;
  const box = $('content').getBoundingClientRect();
  const w = t.offsetWidth, h = t.offsetHeight;
  let x = e.clientX - box.left + 14, y = e.clientY - box.top - h - 10;
  if (x + w > box.width - 8) x = e.clientX - box.left - w - 14;
  if (y < 4) y = e.clientY - box.top + 16;
  t.style.transform = `translate(${x}px, ${y}px)`;
}
function hideTip() { const t = $('dashTip'); if (t) t.hidden = true; }

// ---------- Sugestões para liberar espaço ----------

function buildRecs(d) {
  const recs = [];
  if (d.extractedTotal > 0) recs.push({
    id: 'extracted', icon: 'zip', color: catVar('Downloads'), size: d.extractedTotal,
    title: 'ZIPs que você já extraiu', short: `${d.extracted.length} arquivo${d.extracted.length > 1 ? 's' : ''} com a pasta já aberta ao lado`,
    text: 'Esses arquivos compactados já têm uma pasta com o mesmo nome no disco, então provavelmente você já extraiu o conteúdo. Confira a pasta e, se estiver tudo lá, o ZIP pode ir para a Lixeira.',
    files: d.extracted.map((x) => ({ path: x.path, name: x.name, size: x.size, sub: `Pasta: ${x.folder}` })),
  });
  if (d.dupWasted > 0) recs.push({
    id: 'dups', icon: 'copy', color: catVar('Fotos'), size: d.dupWasted,
    title: 'Arquivos repetidos', short: `${d.duplicates.length} arquivo${d.duplicates.length > 1 ? 's' : ''} grandes com cópia em outro lugar`,
    text: 'Arquivos com o mesmo nome e exatamente o mesmo tamanho em mais de uma pasta. Normalmente uma cópia basta. Confira antes de apagar: às vezes a cópia está em um projeto que precisa dela.',
    files: d.duplicates.flatMap((g) => g.paths.map((p, i) => ({ path: p, name: g.name, size: g.size, sub: i === 0 ? `${g.paths.length} cópias · ${p}` : p, keep: i === 0 }))),
  });
  if (d.recycle && d.recycle.size > 0) recs.push({
    id: 'recycle', icon: 'trash', color: catVar('Outros'), size: d.recycle.size,
    title: 'Lixeira deste disco', short: `${fmtCount(d.recycle.count)} arquivos esperando para ser apagados`,
    text: 'O que vai para a Lixeira continua ocupando espaço até ela ser esvaziada. Abra a Lixeira, confira se não tem nada importante e esvazie.',
    action: { text: 'Abrir a Lixeira', run: () => api.openRecycle() },
  });
  if (d.cacheTotal > 0) recs.push({
    id: 'caches', icon: 'bolt', color: catVar('Aplicativos'), size: d.cacheTotal, trash: false,
    title: 'Cache de programas', short: d.caches.slice(0, 3).map((x) => x.name.split(' › ')[0]).join(', '),
    text: 'Cache são arquivos temporários que os programas guardam para abrir mais rápido e que eles recriam sozinhos. O jeito seguro de limpar é pelo próprio programa: no CapCut, Configurações → Limpar cache; no Premiere e no After Effects, Preferências → Cache de mídia → Limpar; no navegador, Configurações → Privacidade → Limpar dados de navegação. Feche o programa antes.',
    files: d.caches.map((x) => ({ path: x.path, name: x.name, size: x.size, sub: x.path })),
  });
  if (d.tempTotal > 0) recs.push({
    id: 'temps', icon: 'clock', color: catVar('Sistema'), size: d.tempTotal, trash: false,
    title: 'Arquivos temporários do Windows', short: 'Pastas Temp que o Windows pode limpar sozinho',
    text: 'O Windows e os instaladores deixam arquivos na pasta Temp. Para limpar com segurança, abra Configurações → Sistema → Armazenamento → Arquivos temporários, marque “Arquivos temporários” e clique em Remover. Também dá para ligar o Sensor de Armazenamento, que faz isso automaticamente.',
    action: { text: 'Abrir Armazenamento do Windows', run: () => api.openSettings('ms-settings:storagesense') },
    files: d.temps.map((x) => ({ path: x.path, name: x.name, size: x.size, sub: x.path })),
  });
  if (d.installerTotal > 0) recs.push({
    id: 'installers', icon: 'download', color: catVar('Aplicativos'), size: d.installerTotal,
    title: 'Instaladores já usados', short: `${d.installers.length} instalador${d.installers.length > 1 ? 'es' : ''} (.exe, .msi)`,
    text: 'Depois que um programa foi instalado, o instalador não é mais necessário. Dá para baixar de novo no site oficial se precisar.',
    files: d.installers.map((x) => ({ path: x.path, name: x.name, size: x.size, sub: x.path })),
  });
  if (d.partialTotal > 0) recs.push({
    id: 'partials', icon: 'clock', color: catVar('Vídeos'), size: d.partialTotal,
    title: 'Downloads que não terminaram', short: `${d.partials.length} download${d.partials.length > 1 ? 's' : ''} incompleto${d.partials.length > 1 ? 's' : ''}`,
    text: 'Arquivos .crdownload e .part são pedaços de downloads que pararam no meio. Eles não abrem e podem ser apagados sem medo.',
    files: d.partials.map((x) => ({ path: x.path, name: x.name, size: x.size, sub: x.path })),
  });
  return recs.filter((r) => r.size >= 1024 * 1024).sort((a, b) => b.size - a.size);
}

// ---------- Painel lateral de detalhes ----------

function openDrawer(html) {
  const dr = $('drawer');
  dr.innerHTML = `<button class="icon-btn drawer-close" id="drawerClose" title="Fechar (Esc)">${ic('close', 16)}</button>${html}`;
  dr.hidden = false;
  dr.scrollTop = 0;
  dr.classList.remove('out');
  $('drawerClose').onclick = closeDrawer;
}
function closeDrawer() {
  const dr = $('drawer');
  if (!dr || dr.hidden) return false;
  dr.classList.add('out');
  setTimeout(() => { dr.hidden = true; dr.classList.remove('out'); }, reduceMotion ? 0 : 220);
  return true;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.cur === HOME && $('overlay').hidden) closeDrawer(); }, true);

function fileRows(files, { trash = false } = {}) {
  return `<div class="d-files">${files.map((f, i) => `
    <div class="d-file${f.keep ? ' keep' : ''}" data-f="${i}">
      <div class="d-file-txt"><b>${esc(f.name)}</b><small>${esc(f.sub || f.path)}</small></div>
      <span class="d-file-size">${fmtSize(f.size)}</span>
      <button class="icon-btn" data-act="reveal" title="Mostrar no Explorador">${ic('reveal', 15)}</button>
      ${trash && !f.keep ? `<button class="icon-btn danger-ic" data-act="trash" title="Mover para a Lixeira">${ic('trash', 15)}</button>` : ''}
    </div>`).join('')}</div>`;
}

function bindFileRows(files, onTrashed) {
  $('drawer').querySelectorAll('.d-file').forEach((row) => {
    const f = files[+row.dataset.f];
    row.querySelector('[data-act="reveal"]').onclick = () => api.showInExplorer(f.path);
    const t = row.querySelector('[data-act="trash"]');
    if (t) t.onclick = () => {
      openModal(`
        <h2>Mover para a Lixeira?</h2>
        <p>“${esc(f.name)}” (${fmtSize(f.size)}) vai para a Lixeira do Windows. Dá para recuperar de lá depois.</p>
        <div class="modal-actions"><button class="ghost-btn" data-close>Cancelar</button><button class="danger-btn" id="doTrash">Mover para a Lixeira</button></div>`);
      $('doTrash').onclick = async () => {
        closeModal();
        try {
          await api.trash([f.path]);
          row.classList.add('gone');
          row.querySelectorAll('button').forEach((b) => (b.disabled = true));
          toast(`“${f.name}” foi para a Lixeira`);
          onTrashed?.(f);
        } catch { toast('Não foi possível mover esse arquivo.'); }
      };
    };
  });
}

function openRec(r) {
  openDrawer(`
    <div class="d-head">
      <span class="d-ic" style="--rc:${r.color}">${ic(r.icon, 22)}</span>
      <div><h2>${esc(r.title)}</h2><p>${fmtSize(r.size)} que dá para liberar</p></div>
    </div>
    <p class="d-text">${esc(r.text)}</p>
    ${r.action ? `<button class="primary-btn d-action" id="recAction">${esc(r.action.text)}</button>` : ''}
    ${r.files ? `<h4>${r.trash === false ? 'Pastas' : 'Arquivos'}</h4>${fileRows(r.files, { trash: r.trash !== false })}` : ''}`);
  if (r.action) $('recAction').onclick = r.action.run;
  if (r.files) bindFileRows(r.files);
}

function openRecsOverview(recs) {
  const total = recs.reduce((s, r) => s + r.size, 0);
  openDrawer(`
    <div class="d-head">
      <span class="d-ic" style="--rc:var(--s6)">${ic('bolt', 22)}</span>
      <div><h2>Dá para liberar ${fmtSize(total)}</h2><p>Somando todas as sugestões</p></div>
    </div>
    <p class="d-text">Nada é apagado automaticamente: você confere cada item e decide. O que for para a Lixeira ainda pode ser recuperado.</p>
    <div class="recs">${recs.map((r, i) => `
      <button class="rec" data-rec2="${i}">
        <span class="rec-ic" style="--rc:${r.color}">${ic(r.icon, 17)}</span>
        <span class="rec-txt"><b>${esc(r.title)}</b><small>${esc(r.short)}</small></span>
        <span class="rec-size">${fmtSize(r.size)}</span>${ic('chevron', 14)}
      </button>`).join('')}</div>`);
  $('drawer').querySelectorAll('[data-rec2]').forEach((b) => (b.onclick = () => openRec(recs[+b.dataset.rec2])));
}

function categoryInsights(cat, c, d, share) {
  const top = c.folders[0];
  const names = c.folders.slice(0, 3).map((f) => f.name);
  const join = (arr) => arr.length > 1 ? `${arr.slice(0, -1).join(', ')} e ${arr[arr.length - 1]}` : arr[0] || '';
  const sumTop = c.folders.slice(0, 3).reduce((s, f) => s + f.size, 0);
  const pct = pctFmt(share);
  const tips = [];
  let summary = '';
  switch (cat) {
    case 'Jogos':
      summary = `Você tem ${c.items} jogo${c.items !== 1 ? 's' : ''} ocupando ${fmtSize(c.size)}, ou ${pct} do que está usado no disco.${top ? ` O maior é ${top.name}, com ${fmtSize(top.size)}.` : ''}`;
      tips.push('Desinstale pelo próprio launcher (Steam, Riot, Epic, Xbox) os jogos que você não joga há tempo. Apagar a pasta direto pode deixar restos e quebrar o launcher.');
      if (top && top.size > 50 * 1024 ** 3) tips.push(`Só ${top.name} já ocupa ${fmtSize(top.size)}. Se não estiver jogando agora, desinstalar e baixar de novo depois libera bastante espaço.`);
      if (d.cats.Downloads.size > 0) tips.push('Se você baixou algum jogo compactado (.rar/.zip) e já instalou, o arquivo original pode ir embora. Veja “ZIPs que você já extraiu” na tela Início.');
      break;
    case 'Vídeos':
      summary = `São ${fmtCount(c.count)} vídeos somando ${fmtSize(c.size)}, ou ${pct} do disco usado.${names.length ? ` As pastas ${join(names)} concentram ${fmtSize(sumTop)}.` : ''}`;
      tips.push('Projetos já entregues ao cliente podem ir para um HD externo ou para a nuvem. Deixe no PC só o que ainda está sendo editado.');
      tips.push('Reexportar arquivos brutos em H.265 (HEVC) costuma reduzir o tamanho pela metade, sem perda visível. O ffmpeg que você tem no F: faz isso.');
      tips.push('Apague exportações antigas (V1, V2, teste, prévia) depois que a versão final for aprovada.');
      break;
    case 'Fotos':
      summary = `${fmtCount(c.count)} fotos e imagens ocupando ${fmtSize(c.size)}.${top ? ` A maior parte está em ${top.name} (${fmtSize(top.size)}).` : ''}`;
      tips.push('Ative o backup no Google Fotos ou no Google Drive e mantenha no PC só as fotos dos projetos em andamento.');
      tips.push('Depois de entregar um ensaio, guarde os arquivos RAW só das fotos escolhidas, e não do cartão inteiro.');
      break;
    case 'Aplicativos':
      summary = `${c.items} programa${c.items !== 1 ? 's' : ''} ocupando ${fmtSize(c.size)}.${top ? ` O maior é ${top.name} (${fmtSize(top.size)}).` : ''}`;
      tips.push('Desinstale o que não usa em Configurações do Windows → Aplicativos → Aplicativos instalados. Assim o Windows remove tudo direito.');
      if (d.cacheTotal > 1024 ** 3) tips.push(`${fmtSize(d.cacheTotal)} disso é cache de programas. Veja a sugestão “Cache de programas” para limpar pelo próprio programa, do jeito seguro.`);
      if (c.folders.some((f) => /adobe/i.test(f.name))) tips.push('A Adobe guarda muito cache. No Premiere e no After Effects, vá em Preferências → Cache de mídia e clique em Limpar.');
      break;
    case 'Sistema':
      summary = `O Windows ocupa ${fmtSize(c.size)} neste disco. Esse espaço é usado pelo próprio sistema, por atualizações e por drivers.`;
      tips.push('Não apague nada da pasta Windows na mão, porque isso pode impedir o computador de ligar.');
      tips.push('Para liberar espaço com segurança, use Configurações → Sistema → Armazenamento → Arquivos temporários. Lá ficam também as “Limpezas de atualização do Windows”, que costumam ter vários GB.');
      break;
    case 'Músicas':
      summary = `${fmtCount(c.count)} arquivos de áudio somando ${fmtSize(c.size)}.`;
      tips.push('Arquivos WAV de projetos finalizados podem virar MP3 320 kbps: ficam cerca de 5 vezes menores e continuam com ótima qualidade.');
      break;
    case 'Downloads':
      summary = `${fmtCount(c.count)} arquivos compactados e instaladores somando ${fmtSize(c.size)}.`;
      if (d.extractedTotal) tips.push(`${fmtSize(d.extractedTotal)} são de ZIPs que você já extraiu. Veja a sugestão “ZIPs que você já extraiu”.`);
      tips.push('Depois de extrair um arquivo compactado e conferir o conteúdo, apague o ZIP original.');
      tips.push('Downloads do Google Drive (drive-download-…) costumam vir divididos em várias partes. Depois de juntar e extrair tudo, as partes podem ir para a Lixeira.');
      break;
    case 'Documentos':
      summary = `${fmtCount(c.count)} documentos, PSDs e projetos ocupando ${fmtSize(c.size)}.`;
      tips.push(c.size < 10 * 1024 ** 3 ? 'Ocupa pouco espaço, então não precisa mexer. O importante é ter backup na nuvem desses arquivos.' : 'Arquivos PSD e de projeto antigos podem ir para um HD externo depois de entregues.');
      break;
    default:
      summary = `${fmtCount(c.count)} arquivos de tipos variados (dados de programas, caches, legendas…) somando ${fmtSize(c.size)}.`;
      if (c.otherExt?.length) tips.push(`Os tipos que mais ocupam espaço são ${c.otherExt.slice(0, 4).map((x) => `${x.ext} (${fmtSize(x.size)})`).join(', ')}.`);
      tips.push('Normalmente são arquivos usados por programas e jogos. Não apague sem saber de onde vêm.');
  }
  return { summary, tips };
}

function openCategory(cat) {
  const d = dash.data;
  const c = d.cats[cat];
  const used = catList(d).reduce((s, x) => s + x.size, 0) || 1;
  const share = c.size / used;
  const { summary, tips } = categoryInsights(cat, c, d, share);
  const maxF = c.folders[0]?.size || 1;
  openDrawer(`
    <div class="d-head">
      <span class="d-ic" style="--rc:${catVar(cat)}">${ic(DCATS[cat].icon, 22)}</span>
      <div><h2>${esc(DCATS[cat].label)}</h2><p>${fmtSize(c.size)} · ${pctFmt(share)} do espaço usado · ${fmtCount(c.count)} arquivos</p></div>
    </div>
    <div class="d-share"><i style="--w:${(share * 100).toFixed(1)}%;--bc:${catVar(cat)}"></i></div>
    <h4>Resumo</h4>
    <p class="d-text">${esc(summary)}</p>
    <h4>Como melhorar</h4>
    <ul class="d-tips">${tips.map((t) => `<li>${ic('sparkle', 14)}<span>${esc(t)}</span></li>`).join('')}</ul>
    ${c.folders.length ? `<h4>Onde está</h4>
    <div class="d-folders">${c.folders.map((f, i) => `
      <button class="d-folder" data-fo="${i}" title="${esc(f.path)}">
        <span class="d-folder-name">${esc(f.name)}</span>
        <span class="d-folder-bar"><i style="--w:${Math.max(2, (f.size / maxF) * 100)}%;--bc:${catVar(cat)}"></i></span>
        <span class="d-folder-size">${fmtSize(f.size)}</span>
      </button>`).join('')}</div>` : ''}
    ${c.files.length ? `<h4>Maiores arquivos</h4>${fileRows(c.files.map((f) => ({ ...f, sub: f.path })))}` : ''}`);
  $('drawer').querySelectorAll('[data-fo]').forEach((b) => (b.onclick = () => {
    const f = c.folders[+b.dataset.fo];
    navigate(f.path);
  }));
  if (c.files.length) bindFileRows(c.files);
}
