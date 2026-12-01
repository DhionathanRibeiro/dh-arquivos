// Personalização: fundo, cor de destaque, cores dos ícones, transparência e tema

const WALLPAPERS = {
  aurora:   { name: 'Aurora',      light: ['#a7c8ff', '#ffc3dd', '#ffe0b8', '#b9f0e3', '#eef1f8'], dark: ['#2b3f9e', '#7a2a72', '#1f6a7a', '#4b2a9a', '#101018'] },
  sunset:   { name: 'Pôr do sol',  light: ['#ffb38a', '#ff8fab', '#ffd36e', '#c9a7ff', '#fbefe9'], dark: ['#a8432a', '#9c2a5a', '#a86b12', '#4b2a7a', '#170f12'] },
  ocean:    { name: 'Oceano',      light: ['#8fd3ff', '#7fe0d6', '#b5c8ff', '#d6f5ff', '#eaf4f8'], dark: ['#0f4c81', '#0d6b6b', '#1e2f7a', '#0a3b55', '#08121a'] },
  forest:   { name: 'Floresta',    light: ['#a8e6a1', '#d9f2b4', '#8fd1c1', '#f3f0c2', '#eef5ec'], dark: ['#1f5f3a', '#3d6b1f', '#0f4f4a', '#2e4a1f', '#0b130e'] },
  lavender: { name: 'Lavanda',     light: ['#d7c2ff', '#ffc2ea', '#c2d4ff', '#f1d9ff', '#f4f0fb'], dark: ['#4b2a9a', '#7a2a72', '#2b3f9e', '#5e2a7a', '#120e1a'] },
  neon:     { name: 'Neon',        light: ['#7af0ff', '#ff7ae0', '#b28cff', '#7affc0', '#eef0fb'], dark: ['#00a6c8', '#c8009c', '#5a2ad0', '#00b878', '#07070f'] },
  ember:    { name: 'Brasa',       light: ['#ff9f7a', '#ffcf7a', '#ff7a8a', '#ffe2c2', '#fbf0ea'], dark: ['#9e2a1f', '#a8641a', '#7a1f3d', '#5a2a1a', '#140a08'] },
  graphite: { name: 'Grafite',     light: ['#d5d7de', '#c4c8d2', '#e6e7ec', '#b9bcc6', '#eff0f3'], dark: ['#3a3d46', '#2b2e36', '#4a4d57', '#24262d', '#0e0f12'] },
};


const look = () => state.settings.look || {};
const currentTheme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

function resolveTheme() {
  const t = state.settings.theme;
  return t === 'light' || t === 'dark' ? t : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (state.settings.theme !== 'light' && state.settings.theme !== 'dark') applyLook();
});

function applyLook() {
  const L = look();
  const theme = resolveTheme();
  const root = document.documentElement;
  root.dataset.theme = theme;
  const st = root.style;

  // Fundo
  const wall = document.querySelector('.wallpaper');
  const w = L.wallpaper || { type: 'preset', id: 'aurora' };
  wall.classList.toggle('has-image', w.type === 'image' && !!w.url);
  wall.classList.toggle('still', L.motion === false);
  let colors;
  if (w.type === 'custom' && w.colors) colors = [...w.colors, theme === 'dark' ? '#0f0f14' : '#f2f2f5'];
  else colors = (WALLPAPERS[w.id] || WALLPAPERS.aurora)[theme];
  ['--blob1', '--blob2', '--blob3', '--blob4', '--base'].forEach((v, i) => st.setProperty(v, colors[i]));
  if (w.type === 'image' && w.url) {
    st.setProperty('--wall-img', `url("${w.url}")`);
    st.setProperty('--wall-shade', theme === 'dark' ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.18)');
  }

  // Cor de destaque
  const acc = ACCENTS[L.accent] || ACCENTS.blue;
  st.setProperty('--accent', acc[theme]);

  // Ícones da barra lateral
  if (L.sideIcons && FOLDER_COLORS[L.sideIcons]) st.setProperty('--side-ic-default', FOLDER_COLORS[L.sideIcons].dot);
  else st.removeProperty('--side-ic-default');

  // Transparência do vidro
  st.setProperty('--glass-k', String(L.glass ?? 1));

  api.setTitleBar(theme);
  if (typeof paintSidebarIcons === 'function') paintSidebarIcons();
}

async function saveLook(patch) {
  state.settings = await api.setSettings({ look: { ...look(), ...patch } });
  applyLook();
}

// Cor de cada ícone da barra lateral (botão direito no item)
function paintSidebarIcons() {
  const custom = look().iconColors || {};
  document.querySelectorAll('.side-item[data-path]').forEach((li) => {
    const key = li.dataset.path.toLowerCase();
    let tint = custom[key];
    if (!tint && li.closest('#favList')) {
      const f = colorOf(li.dataset.path);
      if (f !== (state.settings.look?.folderDefault || 'blue')) tint = f;
    }
    if (tint && FOLDER_COLORS[tint]) li.style.setProperty('--side-ic', FOLDER_COLORS[tint].dot);
    else li.style.removeProperty('--side-ic');
  });
}

async function setSideIconColor(p, tint) {
  const colors = { ...(look().iconColors || {}) };
  if (tint) colors[p.toLowerCase()] = tint; else delete colors[p.toLowerCase()];
  await saveLook({ iconColors: colors });
}

function sidebarMenu(e, li) {
  const p = li.dataset.path;
  const current = (look().iconColors || {})[p.toLowerCase()];
  const entries = [
    { label: 'Cor do ícone' },
    { colors: true, current, run: (tint) => setSideIconColor(p, tint) },
  ];
  if (current) entries.push({ text: 'Voltar à cor padrão', icon: 'undo', run: () => setSideIconColor(p, null) });
  entries.push('-', { text: 'Personalizar o app…', icon: 'palette', run: openCustomize });
  showMenu(e.clientX, e.clientY, entries);
}

// ---------- Janela Personalizar ----------

const swatchBg = (c) => `radial-gradient(circle at 20% 25%, ${c[0]} 0, transparent 60%), radial-gradient(circle at 80% 30%, ${c[1]} 0, transparent 55%), radial-gradient(circle at 60% 85%, ${c[2]} 0, transparent 60%), radial-gradient(circle at 15% 90%, ${c[3]} 0, transparent 50%), ${c[4]}`;

function openCustomize() {
  const L = look();
  const theme = currentTheme();
  const w = L.wallpaper || { type: 'preset', id: 'aurora' };
  const custom = (w.type === 'custom' && w.colors) || L.customColors || ['#a7c8ff', '#ffc3dd', '#ffe0b8', '#b9f0e3'];
  const themePref = state.settings.theme === 'light' || state.settings.theme === 'dark' ? state.settings.theme : 'auto';
  const dots = (map, cur, attr, colorKey) => Object.entries(map).map(([k, v]) =>
    `<button class="dot${cur === k ? ' on' : ''}" ${attr}="${k}" title="${v.name}" style="--dot:${colorKey(v)}"></button>`).join('');

  openModal(`
    <div class="cz-head"><h2>Personalizar</h2><button class="icon-btn" data-close title="Fechar">${ic('close', 16)}</button></div>
    <div class="cz-body">
      <section class="cz-sec">
        <h4>Tema</h4>
        <div class="pill segmented cz-seg" id="czTheme">
          <button class="seg wide${themePref === 'auto' ? ' on' : ''}" data-theme="auto">Automático</button>
          <button class="seg wide${themePref === 'light' ? ' on' : ''}" data-theme="light">${ic('sun', 14)}Claro</button>
          <button class="seg wide${themePref === 'dark' ? ' on' : ''}" data-theme="dark">${ic('moon', 14)}Escuro</button>
        </div>
      </section>

      <section class="cz-sec">
        <h4>Fundo</h4>
        <div class="cz-walls" id="czWalls">
          ${Object.entries(WALLPAPERS).map(([k, v]) => `
            <button class="cz-wall${w.type === 'preset' && (w.id || 'aurora') === k ? ' on' : ''}" data-wall="${k}">
              <span class="cz-swatch" style="background:${swatchBg(v[theme])}"></span><span>${v.name}</span>
            </button>`).join('')}
          <button class="cz-wall${w.type === 'custom' ? ' on' : ''}" data-wall="custom">
            <span class="cz-swatch" id="czCustomSwatch" style="background:${swatchBg([...custom, theme === 'dark' ? '#0f0f14' : '#f2f2f5'])}"></span><span>Minhas cores</span>
          </button>
          <button class="cz-wall${w.type === 'image' ? ' on' : ''}" data-wall="image">
            <span class="cz-swatch cz-img" style="${w.type === 'image' && w.url ? `background-image:url('${w.url}')` : ''}">${w.type === 'image' && w.url ? '' : ic('image', 22)}</span><span>Minha imagem</span>
          </button>
        </div>
        <div class="cz-custom" id="czCustom" ${w.type === 'custom' ? '' : 'hidden'}>
          <span>Escolha 4 cores:</span>
          ${custom.map((c, i) => `<label class="cz-color" style="--c:${c}"><input type="color" value="${c}" data-ci="${i}"></label>`).join('')}
        </div>
        <label class="cz-switch"><input type="checkbox" class="toggle" id="czMotion" ${L.motion === false ? '' : 'checked'}><span>Fundo em movimento</span></label>
      </section>

      <section class="cz-sec">
        <h4>Cor de destaque</h4>
        <p class="cz-note">Botões, seleção e ícones</p>
        <div class="color-row cz-dots">${dots(ACCENTS, L.accent || 'blue', 'data-accent', (v) => v[theme])}</div>
      </section>

      <section class="cz-sec">
        <h4>Cor padrão das pastas</h4>
        <p class="cz-note">Para mudar uma pasta só, clique nela com o botão direito</p>
        <div class="color-row cz-dots">${dots(FOLDER_COLORS, L.folderDefault || 'blue', 'data-folder', (v) => v.dot)}</div>
      </section>

      <section class="cz-sec">
        <h4>Ícones da barra lateral</h4>
        <p class="cz-note">Início, Favoritos, Locais e Discos. Para mudar um ícone só, clique nele com o botão direito</p>
        <div class="color-row cz-dots">
          <button class="dot dot-auto${!L.sideIcons ? ' on' : ''}" data-side="" title="Mesma cor do destaque"></button>
          ${dots(FOLDER_COLORS, L.sideIcons, 'data-side', (v) => v.dot)}
        </div>
      </section>

      <section class="cz-sec">
        <h4>Vidro</h4>
        <div class="cz-range"><span>Mais transparente</span><input type="range" id="czGlass" min="0.3" max="1.9" step="0.1" value="${L.glass ?? 1}"><span>Mais sólido</span></div>
      </section>
    </div>
    <div class="modal-actions"><button class="ghost-btn" id="czReset">Restaurar padrão</button><button class="primary-btn" data-close>Pronto</button></div>`);
  $('modal').classList.add('cz-modal');

  const reopen = () => { const y = $('modal').querySelector('.cz-body').scrollTop; openCustomize(); $('modal').querySelector('.cz-body').scrollTop = y; };

  $('czTheme').onclick = async (e) => {
    const b = e.target.closest('[data-theme]');
    if (!b) return;
    state.settings = await api.setSettings({ theme: b.dataset.theme });
    applyLook();
    reopen();
  };
  $('czWalls').onclick = async (e) => {
    const b = e.target.closest('[data-wall]');
    if (!b) return;
    const k = b.dataset.wall;
    if (k === 'image') {
      const url = await api.pickWallpaper();
      if (!url) return;
      await saveLook({ wallpaper: { type: 'image', url } });
    } else if (k === 'custom') {
      await saveLook({ wallpaper: { type: 'custom', colors: custom } });
    } else {
      await saveLook({ wallpaper: { type: 'preset', id: k } });
    }
    reopen();
  };
  $('czCustom').querySelectorAll('input[type=color]').forEach((inp) => {
    inp.oninput = () => {
      const colors = [...$('czCustom').querySelectorAll('input[type=color]')].map((x) => x.value);
      inp.parentElement.style.setProperty('--c', inp.value);
      $('czCustomSwatch').style.background = swatchBg([...colors, currentTheme() === 'dark' ? '#0f0f14' : '#f2f2f5']);
      ['--blob1', '--blob2', '--blob3', '--blob4'].forEach((v, i) => document.documentElement.style.setProperty(v, colors[i]));
    };
    inp.onchange = () => {
      const colors = [...$('czCustom').querySelectorAll('input[type=color]')].map((x) => x.value);
      saveLook({ wallpaper: { type: 'custom', colors }, customColors: colors });
    };
  });
  $('czMotion').onchange = (e) => saveLook({ motion: e.target.checked });
  $('modal').querySelectorAll('[data-accent]').forEach((b) => (b.onclick = async () => { await saveLook({ accent: b.dataset.accent }); reopen(); }));
  $('modal').querySelectorAll('[data-folder]').forEach((b) => (b.onclick = async () => {
    await saveLook({ folderDefault: b.dataset.folder });
    if (state.cur !== HOME) render();
    renderSidebar();
    reopen();
  }));
  $('modal').querySelectorAll('[data-side]').forEach((b) => (b.onclick = async () => { await saveLook({ sideIcons: b.dataset.side || null }); reopen(); }));
  $('czGlass').oninput = (e) => document.documentElement.style.setProperty('--glass-k', e.target.value);
  $('czGlass').onchange = (e) => saveLook({ glass: +e.target.value });
  $('czReset').onclick = async () => {
    state.settings = await api.setSettings({ look: {}, theme: 'auto' });
    applyLook();
    if (state.cur !== HOME) render();
    renderSidebar();
    reopen();
  };
}
