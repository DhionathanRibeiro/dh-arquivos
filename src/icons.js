// Ícones em linha no estilo SF Symbols, com traço único e cantos arredondados
const LINE = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  forward: '<path d="M9 5l7 7-7 7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.8" cy="6.5" r="1" fill="currentColor"/><circle cx="4.8" cy="12" r="1" fill="currentColor"/><circle cx="4.8" cy="17.5" r="1" fill="currentColor"/>',
  more: '<circle cx="6" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18" cy="12" r="1.3" fill="currentColor"/>',
  sparkle: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  folder: '<path d="M3.5 7.5a2 2 0 012-2h4l2 2h7a2 2 0 012 2v8a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/>',
  star: '<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
  drive: '<rect x="3.5" y="6.5" width="17" height="11" rx="2.5"/><circle cx="16.5" cy="12" r="1" fill="currentColor"/><path d="M6.5 12h5"/>',
  desktop: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
  doc: '<path d="M7 3.5h6.5L18 8v11.5a1 1 0 01-1 1H7a1 1 0 01-1-1v-15a1 1 0 011-1z"/><path d="M13.5 3.5V8H18"/>',
  photo: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l4.5-4.5 3.5 3.5 2.5-2.5L20 18"/>',
  video: '<rect x="3.5" y="6" width="12" height="12" rx="2.5"/><path d="M15.5 10.5l5-3v9l-5-3z"/>',
  music: '<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.8" cy="17.5" r="2.2"/><circle cx="16.8" cy="15.5" r="2.2"/>',
  box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  layers: '<path d="M12 4l8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4M4 16l8 4 8-4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M19.5 14.5A8 8 0 019.5 4.5a8 8 0 1010 10z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  open: '<path d="M14 4.5h5.5V10M19.5 4.5L11 13"/><path d="M18 13.5v5a1 1 0 01-1 1H5.5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
  reveal: '<path d="M3.5 7.5a2 2 0 012-2h4l2 2h7a2 2 0 012 2v8a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/><path d="M9.5 13.5h5M12.5 11l2.5 2.5-2.5 2.5"/>',
  pencil: '<path d="M15.5 5.5l3 3L8 19H5v-3z"/><path d="M13.5 7.5l3 3"/>',
  copy: '<rect x="8" y="8" width="11.5" height="11.5" rx="2"/><path d="M16 8V6a1.5 1.5 0 00-1.5-1.5h-8A1.5 1.5 0 005 6v8.5A1.5 1.5 0 006.5 16H8"/>',
  trash: '<path d="M4.5 7h15M9.5 7V5a1 1 0 011-1h3a1 1 0 011 1v2"/><path d="M6.5 7l.9 12a1.5 1.5 0 001.5 1.4h6.2a1.5 1.5 0 001.5-1.4l.9-12"/>',
  sort: '<path d="M7 5v14M4 16l3 3 3-3M17 19V5M14 8l3-3 3 3"/>',
  refresh: '<path d="M19 12a7 7 0 11-2.1-5"/><path d="M19.5 4.5V9H15"/>',
  undo: '<path d="M9 14L4.5 9.5 9 5"/><path d="M4.5 9.5H14a5.5 5.5 0 010 11h-3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  home: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6 9.5V19a1 1 0 001 1h3.5v-5h3v5H17a1 1 0 001-1V9.5"/>',
  gamepad: '<path d="M7.5 7.5h9a4.5 4.5 0 014.4 5.5l-.9 4a2.4 2.4 0 01-4.2 1l-1.6-2h-4.4l-1.6 2a2.4 2.4 0 01-4.2-1l-.9-4a4.5 4.5 0 014.4-5.5z"/><path d="M8 10.5v3M6.5 12h3"/><circle cx="15.5" cy="11" r=".9" fill="currentColor"/><circle cx="17" cy="13" r=".9" fill="currentColor"/>',
  app: '<rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M9 12h6M12 9v6"/>',
  dots: '<circle cx="6" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18" cy="12" r="1.3" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  zip: '<path d="M7 3.5h6.5L18 8v11.5a1 1 0 01-1 1H7a1 1 0 01-1-1v-15a1 1 0 011-1z"/><path d="M11 4v2h2v2h-2v2h2v2h-2"/>',
  bolt: '<path d="M13 3.5L6 13h5l-1 7.5L17 11h-5z"/>',
  chevron: '<path d="M9.5 6l6 6-6 6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M6 18l1.6-1.6M16.4 7.6L18 6"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 100 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.1-1.6-1.1-2.8 0-1 .8-1.7 1.8-1.7h2.3a3.7 3.7 0 003.7-3.7c0-3.9-3.8-7.1-8.5-7.1z"/><circle cx="7.8" cy="11.5" r="1.1" fill="currentColor"/><circle cx="10.5" cy="7.6" r="1.1" fill="currentColor"/><circle cx="15" cy="8" r="1.1" fill="currentColor"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l4.5-4.5 3.5 3.5 2.5-2.5L20 18"/>',
  cut: '<circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/><path d="M8.3 15.7L17 4.5M15.7 15.7L7 4.5"/>',
  paste: '<rect x="5" y="5" width="14" height="15.5" rx="2"/><path d="M9 5V4a1 1 0 011-1h4a1 1 0 011 1v1"/><path d="M9 11h6M9 14.5h4"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
};

function ic(name, size = 18) {
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${LINE[name] || ''}</svg>`;
}

// Cores de pasta, como as etiquetas do Finder: [frente claro, frente escuro, fundo claro, fundo escuro, cor do ponto]
const FOLDER_COLORS = {
  blue:   { name: 'Azul',      c: ['#7cc4ff', '#3a8df5', '#5aaafc', '#2f7de6'], dot: '#0a84ff' },
  teal:   { name: 'Verde-água', c: ['#7ee8e0', '#22b8b0', '#4fd6cd', '#1a9f98'], dot: '#30c8c0' },
  green:  { name: 'Verde',     c: ['#8be39b', '#34b955', '#5fd277', '#2aa149'], dot: '#34c759' },
  yellow: { name: 'Amarelo',   c: ['#ffe37a', '#f5bd1f', '#ffd24d', '#e0a910'], dot: '#ffcc00' },
  orange: { name: 'Laranja',   c: ['#ffc27a', '#f58a1f', '#ffa64d', '#e07610'], dot: '#ff9500' },
  red:    { name: 'Vermelho',  c: ['#ff9a92', '#ec4a3f', '#fb6e64', '#d53a30'], dot: '#ff3b30' },
  pink:   { name: 'Rosa',      c: ['#ffa3c4', '#ec4f8a', '#fb76a6', '#d63d77'], dot: '#ff2d55' },
  purple: { name: 'Roxo',      c: ['#d3a6ff', '#9a50e6', '#b97cf7', '#8540d0'], dot: '#af52de' },
  gray:   { name: 'Cinza',     c: ['#c9ccd3', '#8e939c', '#adb1b9', '#7b8089'], dot: '#8e8e93' },
  black:  { name: 'Grafite',   c: ['#6b6f78', '#33363c', '#55585f', '#26282c'], dot: '#3a3a3c' },
};

// Os desenhos das pastas e do documento ficam uma vez só na página (símbolos SVG).
// Cada ícone na lista só aponta para eles com <use>, o que deixa pastas com milhares de itens leves.
(function injectIconSprite() {
  const folders = Object.entries(FOLDER_COLORS).map(([tint, { c }]) => `
    <linearGradient id="fb-${tint}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[2]}"/><stop offset="1" stop-color="${c[3]}"/></linearGradient>
    <linearGradient id="ff-${tint}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>
    <symbol id="folder-${tint}" viewBox="0 0 64 52">
      <path d="M4 8a4 4 0 014-4h14.5a4 4 0 012.9 1.2L29 9h27a4 4 0 014 4v31a4 4 0 01-4 4H8a4 4 0 01-4-4z" fill="url(#fb-${tint})"/>
      <path d="M4 17a4 4 0 014-4h48a4 4 0 014 4v27a4 4 0 01-4 4H8a4 4 0 01-4-4z" fill="url(#ff-${tint})"/>
      <path d="M8 13.6h48" stroke="#fff" stroke-opacity=".45" stroke-width="1"/>
    </symbol>`).join('');
  const sprite = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${folders}
    <symbol id="doc-base" viewBox="0 0 52 64">
      <path d="M8 2h25l15 15v41a4 4 0 01-4 4H8a4 4 0 01-4-4V6a4 4 0 014-4z" fill="var(--doc-fill)" stroke="var(--doc-stroke)" stroke-width="1"/>
      <path d="M33 2v11a4 4 0 004 4h11" fill="var(--doc-fold)" stroke="var(--doc-stroke)" stroke-width="1"/>
    </symbol></defs></svg>`;
  document.body.insertAdjacentHTML('afterbegin', sprite);
})();

// Pasta grande com degradê, como no Finder
function folderIcon(tint = 'blue') {
  if (!FOLDER_COLORS[tint]) tint = 'blue';
  return `<svg class="big-ic" viewBox="0 0 64 52"><use href="#folder-${tint}"/></svg>`;
}

// Cor e símbolo de cada categoria de arquivo
const CAT_STYLE = {
  'Fotos': { color: '#ff9f0a', icon: 'photo' },
  'Vídeos': { color: '#ff375f', icon: 'video' },
  'Músicas': { color: '#bf5af2', icon: 'music' },
  'Documentos': { color: '#0a84ff', icon: 'doc' },
  'Projetos': { color: '#5e5ce6', icon: 'layers' },
  'Download': { color: '#30d158', icon: 'box' },
};

function fileIcon(item) {
  const st = CAT_STYLE[item.category] || { color: '#8e8e93' };
  const label = (item.ext || '').replace('.', '').slice(0, 4).toUpperCase();
  return `<svg class="big-ic" viewBox="0 0 52 64"><use href="#doc-base"/>${label ? `<rect x="9" y="40" width="34" height="13" rx="4" fill="${st.color}"/><text x="26" y="49.6" text-anchor="middle" font-size="8.5" font-weight="700" fill="#fff" font-family="Segoe UI, system-ui, sans-serif">${label}</text>` : ''}</svg>`;
}

// Cores de destaque (usadas no app e na busca)
const ACCENTS = {
  blue: { name: 'Azul', light: '#0a84ff', dark: '#0a84ff' },
  indigo: { name: 'Índigo', light: '#5856d6', dark: '#7d7aff' },
  purple: { name: 'Roxo', light: '#af52de', dark: '#bf5af2' },
  pink: { name: 'Rosa', light: '#ff2d55', dark: '#ff375f' },
  red: { name: 'Vermelho', light: '#ff3b30', dark: '#ff453a' },
  orange: { name: 'Laranja', light: '#ff9500', dark: '#ff9f0a' },
  yellow: { name: 'Amarelo', light: '#d9a400', dark: '#ffd60a' },
  green: { name: 'Verde', light: '#28a745', dark: '#30d158' },
  teal: { name: 'Verde-água', light: '#20a6b8', dark: '#40c8e0' },
  graphite: { name: 'Grafite', light: '#6e6e73', dark: '#98989d' },
};
