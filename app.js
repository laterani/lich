import {
  ORDER_INFO,
  DAILY_THEMES,
  FESTIVE_THEMES,
  THEMES,
  THEME_MAP,
  getAutoThemeForDay,
  getFestiveGreeting,
  getQuoteForDay,
} from './data/content.js';
import {
  CAPUCHIN_SAINTS,
  CALENDAR_SAINTS,
  EXTRA_OFMCAP_SAINTS,
  EXTRA_CAPUCHIN_FAMILY_SAINTS,
  FEATURED_SAINTS,
  getSaintsForIso,
} from './data/saints.js';
import {
  applyAnnualCapuchinFeast,
  getCapuchinFeastForDate,
} from './data/capuchin-feasts.js';
import {
  extractDailyLinksFromHome,
  parseDailyArticleHtml,
} from './utils/loichua-parser.js';
import {
  countFeastsInScope,
  disableCapuchinNotifications,
  downloadCapuchinIcs,
  enableCapuchinNotifications,
  getNotificationCapabilities,
  getUpcomingCapuchinFeasts,
  initCapuchinNotifications,
  loadNotifyPrefs,
  saveNotifyPrefs,
  sendTestCapuchinNotification,
} from './utils/notifications.js';

/* ============================================================================
   1. Modern Web Helpers (Temporal + Fallback, View Transitions, Top-Layer Dialogs)
   ============================================================================ */

async function ensureTemporal() {
  if (typeof globalThis.Temporal !== 'undefined') return true;
  try {
    const mod = await Promise.race([
      import('https://esm.sh/temporal-polyfill@0.3.0'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1800)),
    ]);
    if (mod?.Temporal) {
      globalThis.Temporal = mod.Temporal;
      return true;
    }
  } catch {
    // Graceful fallback when offline or blocked CDN
  }
  return false;
}

function getVietnamTodayParts() {
  if (typeof globalThis.Temporal !== 'undefined') {
    try {
      const pd = globalThis.Temporal.Now.zonedDateTimeISO('Asia/Ho_Chi_Minh').toPlainDate();
      return { year: pd.year, month: pd.month, day: pd.day };
    } catch {
      // Fallback below
    }
  }
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [y, m, d] = formatted.split('-').map(Number);
  return { year: y, month: m, day: d };
}

function toIso(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function navigateWithTransition(updateDOM, direction = 'none') {
  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || prefersReduced || direction === 'none') {
    updateDOM();
    return;
  }
  try {
    document.startViewTransition({
      update: updateDOM,
      types: [direction],
    });
  } catch {
    // Fallback for browsers supporting startViewTransition(cb) without options object
    document.startViewTransition(updateDOM);
  }
}

// Top-layer discrete display transition probe (Modern Web Guidance fallback for Firefox/Safari)
let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

async function closeTopLayer(dialog) {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 450)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  dialog.close();
}

function setupModalDialog(dialog) {
  // Route Esc / cancel through animated close helper
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeTopLayer(dialog);
  });

  // Safari fallback for closedby="any" light-dismiss
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        closeTopLayer(dialog);
      }
    });
  }
}

/* ============================================================================
   2. Liturgical & Text Formatting Utilities (100% Faithful to Canva Calendar)
   ============================================================================ */

const DOW_SHORT = {
  'Chúa Nhật': 'CN',
  'Thứ Hai': 'T2',
  'Thứ Ba': 'T3',
  'Thứ Tư': 'T4',
  'Thứ Năm': 'T5',
  'Thứ Sáu': 'T6',
  'Thứ Bảy': 'T7',
};

const DOW_INDEX_MON_FIRST = {
  'Thứ Hai': 0,
  'Thứ Ba': 1,
  'Thứ Tư': 2,
  'Thứ Năm': 3,
  'Thứ Sáu': 4,
  'Thứ Bảy': 5,
  'Chúa Nhật': 6,
};

const THEME_ICONS = {
  tau: '<path d="M5 6h14M12 6v13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  bird: '<path d="M3 15c4-1 7-4 9-9 2 3 5 4 9 3-2 4-5 7-10 8-3 .5-6 0-8-2z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>',
  leaf: '<path d="M5 19C5 10 11 5 19 5c0 8-5 14-14 14zM5 19c4-4 8-7 12-10" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  sun: '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v2.5M12 19v2.5M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M2.5 12H5M19 12h2.5M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  cross: '<path d="M12 3v18M6.5 8.5h11" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>',
  dove: '<path d="M4 17c4-1 7-4 8-9 2 3 5 4 8 3-2 4-5 7-10 8-2.5.4-4.5 0-6-2zM17 11l3-2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  heart: '<path d="M12 20s-7-4.5-8.5-8.8C2.4 8.2 4.6 5.5 7.5 5.5c1.8 0 3.3 1 4.5 2.4 1.2-1.4 2.7-2.4 4.5-2.4 2.9 0 5.1 2.7 4 5.7C19 15.5 12 20 12 20z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>',
  candle: '<path d="M12 3c1.5 2 2 3.3 2 4.3a2 2 0 1 1-4 0C10 6.3 10.5 5 12 3zM9 11h6v9H9zM7 20h10" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  star: '<path d="M12 2.5l2.4 6.2 6.6.6-5 4.3 1.5 6.4L12 16.6 6.5 20 8 13.6 3 9.3l6.6-.6L12 2.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  blossom: '<circle cx="12" cy="12" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 4.2c1.8 0 2.6 2 1.6 3.7M19.4 9.6c.6 1.7-1 3.1-2.9 2.7M16.6 18.4c-1.5 1-3.3 0-3.5-1.9M7.4 18.4c-1.5-1-1.2-3 .5-3.8M4.6 9.6c.6-1.7 2.7-2 4-.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  sunrise: '<path d="M3 17h18M6.5 17a5.5 5.5 0 0 1 11 0M12 4v4M5.6 7.6l2.4 2.4M18.4 7.6L16 10M3 20.5h18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  lily: '<path d="M12 20V7M12 7c-2.5-3-6-2.5-6.5.5-.4 2.5 2 4.5 6.5 5.5M12 7c2.5-3 6-2.5 6.5.5.4 2.5-2 4.5-6.5 5.5M12 4l1.2 3h-2.4L12 4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  chalice: '<path d="M7 4h10v3.5a5 5 0 0 1-10 0V4zM12 12.5V19M8 19.5h8M12 1.5v2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeVi(str) {
  return String(str ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/ł/g, 'l')
    .replace(/\s+/g, ' ')
    .trim();
}

function getDayFlags(d) {
  const isSunday = d.rank === 'Chúa nhật' || d.dow === 'Chúa Nhật';
  const isSolemn = d.rank === 'Lễ trọng';
  const isCapSolemn = d.capRank === 'Lễ trọng';
  const isKinh = d.rank === 'Lễ kính';
  const isOblig = d.rank === 'Lễ nhớ buộc';
  const isMemory = d.rank === 'Lễ nhớ';
  const isRed = isSunday || isSolemn || isCapSolemn;
  const isLunarFirst = Boolean(d.lunar && d.lunar.startsWith('01/'));
  const isLunarFull = Boolean(d.lunar && d.lunar.startsWith('15/'));
  const isLunarHL = isLunarFirst || isLunarFull;
  const hasCap = Boolean(d.capFeast && d.capFeast.trim());
  const capItems = hasCap
    ? d.capFeast
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  let rankVisual = 'regular';
  if (isRed) rankVisual = 'red';
  else if (isOblig) rankVisual = 'blue';
  else if (isKinh) rankVisual = 'kinh';
  else if (hasCap) rankVisual = 'cap-only';

  return {
    isSunday,
    isSolemn,
    isCapSolemn,
    isKinh,
    isOblig,
    isMemory,
    isRed,
    isLunarFirst,
    isLunarFull,
    isLunarHL,
    hasCap,
    capItems,
    rankVisual,
  };
}

function getQuarterNum(month) {
  return Math.ceil(month / 3);
}

/* ============================================================================
   3. Application State
   ============================================================================ */

const PREBUILT_CALENDAR_YEARS = [2027, 2028, 2029, 2030];

const state = {
  days: [],
  byIso: new Map(),
  loadedCalendarKeys: new Set(),
  availableMonths: [],
  searchIndex: [],
  view: 'daily',            // 'daily' | 'loichua' | 'monthly' | 'about'
  monthlyMode: 'grid',      // 'grid' | 'list'
  monthlyFilter: 'all',     // 'all' | 'major' | 'capuchin'
  selectedIso: '2026-12-15',
  selectedYearMonth: '2026-12',
  vnToday: { year: 2026, month: 12, day: 15 },
  autoTheme: true,
  pinnedThemeId: null,
  festiveMotionPaused: false,
  searchQuery: '',
  searchFilter: 'all',
  colorScheme: 'system',    // 'system' | 'light' | 'dark'
  textScale: 'normal',      // 'normal' | 'large' | 'xlarge'
  loichuaManifest: null,
  loichuaCache: new Map(),
  loadedLoiChuaMonths: new Set(),
  loadingLoiChuaMonths: new Map(),
  loichuaIso: null,
  loichuaTab: 'all',        // 'all' | 'readings' | 'gospel' | 'reflections'
  loichuaRefreshing: false,
  saintsFilter: 'all',      // 'all' | 'ofmcap' | 'franciscan' | 'saint' | 'blessed'
  saintsMonth: 0,           // 0 = all months
  saintsQuery: '',
  notifyPrefs: loadNotifyPrefs(),
};

const els = {
  stage: document.getElementById('calendarStage'),
  festiveAtmosphere: document.getElementById('festiveAtmosphere'),
  brandYear: document.querySelector('.brand-year'),
  headerThemeTag: document.getElementById('headerThemeTag'),
  brandHomeBtn: document.getElementById('brandHomeBtn'),
  openSearchBtn: document.getElementById('openSearchBtn'),
  openNotifyBtn: document.getElementById('openNotifyBtn'),
  headerNotifyDot: document.getElementById('headerNotifyDot'),
  openThemeBtn: document.getElementById('openThemeBtn'),
  mobileSearchTrigger: document.getElementById('mobileSearchTrigger'),
  searchDialog: document.getElementById('searchDialog'),
  settingsDialog: document.getElementById('settingsDialog'),
  notifyDialog: document.getElementById('notifyDialog'),
  settingsNotifySummary: document.getElementById('settingsNotifySummary'),
  openNotifyFromSettingsBtn: document.getElementById('openNotifyFromSettingsBtn'),
  notifyStatusBanner: document.getElementById('notifyStatusBanner'),
  notifyEnabledToggle: document.getElementById('notifyEnabledToggle'),
  notifyScheduleSection: document.getElementById('notifyScheduleSection'),
  notifyTimeInput: document.getElementById('notifyTimeInput'),
  notifyEveToggle: document.getElementById('notifyEveToggle'),
  notifyEveTimeInput: document.getElementById('notifyEveTimeInput'),
  notifyScopeControl: document.getElementById('notifyScopeControl'),
  notifyScopeAllBtn: document.getElementById('notifyScopeAllBtn'),
  notifyScopeMajorBtn: document.getElementById('notifyScopeMajorBtn'),
  sendTestNotifyBtn: document.getElementById('sendTestNotifyBtn'),
  downloadIcsBtn: document.getElementById('downloadIcsBtn'),
  notifyUpcomingList: document.getElementById('notifyUpcomingList'),
  searchInput: document.getElementById('searchInput'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  searchFilterChips: document.getElementById('searchFilterChips'),
  searchMeta: document.getElementById('searchMeta'),
  searchResults: document.getElementById('searchResults'),
  autoThemeToggle: document.getElementById('autoThemeToggle'),
  themePickerGrid: document.getElementById('themePickerGrid'),
  colorSchemeControl: document.getElementById('colorSchemeControl'),
  textScaleControl: document.getElementById('textScaleControl'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2400);
}

/* ============================================================================
   4. Theme & Color-Scheme Management
   ============================================================================ */

function loadSavedPreferences() {
  try {
    const scheme = localStorage.getItem('capuchin-color-scheme');
    state.colorScheme = scheme === 'light' || scheme === 'dark' ? scheme : 'system';

    const scale = localStorage.getItem('capuchin-text-scale');
    state.textScale = scale === 'large' || scale === 'xlarge' ? scale : 'normal';

    const auto = localStorage.getItem('capuchin-auto-theme');
    state.autoTheme = auto !== 'false';

    const pinned = localStorage.getItem('capuchin-pinned-theme');
    if (pinned && THEME_MAP[pinned]) state.pinnedThemeId = pinned;

    const mMode = localStorage.getItem('capuchin-monthly-mode');
    if (mMode === 'grid' || mMode === 'list') state.monthlyMode = mMode;

    state.festiveMotionPaused = localStorage.getItem('capuchin-festive-motion') === 'paused';
    document.documentElement.dataset.festiveMotion = state.festiveMotionPaused ? 'paused' : 'running';
  } catch {
    // Storage unavailable; keep safe defaults
  }
}

function applyColorScheme(scheme) {
  state.colorScheme = scheme;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.content = scheme === 'system' ? 'light dark' : scheme;
  }
  try {
    if (scheme === 'system') localStorage.removeItem('capuchin-color-scheme');
    else localStorage.setItem('capuchin-color-scheme', scheme);
  } catch {}
  syncSettingsUI();
}

function applyTextScale(scale) {
  state.textScale = scale;
  document.documentElement.dataset.textScale = scale;
  try {
    localStorage.setItem('capuchin-text-scale', scale);
  } catch {}
  syncSettingsUI();
}

function getActiveTheme(dayObj) {
  if (!state.autoTheme && state.pinnedThemeId && THEME_MAP[state.pinnedThemeId]) {
    return THEME_MAP[state.pinnedThemeId];
  }
  return getAutoThemeForDay(dayObj);
}

function applyFestiveMotionPreference(paused) {
  state.festiveMotionPaused = Boolean(paused);
  document.documentElement.dataset.festiveMotion = state.festiveMotionPaused ? 'paused' : 'running';
  try {
    if (state.festiveMotionPaused) localStorage.setItem('capuchin-festive-motion', 'paused');
    else localStorage.removeItem('capuchin-festive-motion');
  } catch {}
}

let renderedAtmosphereThemeId = null;

function syncFestiveAtmosphere(theme) {
  const isFestive = Boolean(theme?.festive);
  document.documentElement.dataset.festive = isFestive ? 'true' : 'false';
  const container = els.festiveAtmosphere;
  if (!container) return;

  if (!isFestive) {
    if (renderedAtmosphereThemeId !== null) {
      container.innerHTML = '';
      renderedAtmosphereThemeId = null;
    }
    return;
  }

  if (renderedAtmosphereThemeId === theme.id) return;
  renderedAtmosphereThemeId = theme.id;

  const PRESETS = {
    christmas: {
      cls: 'is-fall',
      count: 16,
      glyphs: ['❄', '✦', '•', '✧'],
      colors: ['light-dark(#c99632, #f5d27a)', 'light-dark(#92a8c8, #e6effc)', 'light-dark(#b84852, #f5b3b8)'],
      baseDur: 15,
      baseSize: 13,
      op: 0.46,
    },
    newyear: {
      cls: 'is-fall',
      count: 14,
      glyphs: ['❀', '✿', '✦', '❁'],
      colors: ['light-dark(#d99416, #f8cf5c)', 'light-dark(#d65766, #f79aa4)', 'light-dark(#c87f24, #f4c16a)'],
      baseDur: 14,
      baseSize: 14,
      op: 0.48,
    },
    easter: {
      cls: 'is-rise',
      count: 12,
      glyphs: ['✦', '✧', '•'],
      colors: ['light-dark(#c98e14, #f8d87a)', 'light-dark(#dfb246, #fff0ba)'],
      baseDur: 16,
      baseSize: 12,
      op: 0.42,
    },
    marian: {
      cls: 'is-twinkle',
      count: 12,
      glyphs: ['✦', '✧'],
      colors: ['light-dark(#2e6bb0, #9bcaff)', 'light-dark(#c5963e, #f2cf7e)'],
      baseDur: 6,
      baseSize: 13,
      op: 0.5,
    },
    solemnity: {
      cls: 'is-rise',
      count: 10,
      glyphs: ['✦', '•', '✧'],
      colors: ['light-dark(#c68d28, #f2c86b)', 'light-dark(#a4333c, #f0959c)'],
      baseDur: 17,
      baseSize: 12,
      op: 0.4,
    },
  };

  const preset = PRESETS[theme.id] || PRESETS.solemnity;
  const parts = [];
  for (let i = 0; i < preset.count; i += 1) {
    // Concentrate particles gently along left & right edges so center text stays serene
    const side = i % 2 === 0 ? 2 + ((i * 7) % 19) : 79 + ((i * 11) % 18);
    const x = preset.cls === 'is-twinkle' ? 4 + ((i * 19 + 5) % 91) : side;
    const y = 5 + ((i * 17) % 24);
    const dur = (preset.baseDur + (i % 5) * 2.4).toFixed(1);
    const delay = (-((i * 1.9) % preset.baseDur)).toFixed(1);
    const drift = ((i % 2 === 0 ? 1 : -1) * (14 + (i % 4) * 8));
    const rot = (i % 2 === 0 ? 1 : -1) * (120 + (i % 4) * 45);
    const sz = preset.baseSize + (i % 3) * 3;
    const glyph = preset.glyphs[i % preset.glyphs.length];
    const color = preset.colors[i % preset.colors.length];
    const style = `--x:${x}%;--y:${y}%;--dur:${dur}s;--delay:${delay}s;--drift:${drift}px;--rot:${rot}deg;--sz:${sz}px;--p-color:${color};--op:${preset.op}`;
    parts.push(`<span class="festive-particle ${preset.cls}" style="${style}">${glyph}</span>`);
  }
  container.innerHTML = parts.join('');
}

function applyActiveTheme(dayObj) {
  const theme = getActiveTheme(dayObj);
  document.documentElement.dataset.theme = theme.id;
  els.headerThemeTag.textContent = theme.tag;
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) themeColorMeta.content = theme.swatch;
  syncFestiveAtmosphere(theme);
  return theme;
}

function preloadAdjacentThemeImages(dayIndex) {
  for (const delta of [-1, 1]) {
    const adj = state.days[dayIndex + delta];
    if (!adj) continue;
    const t = getActiveTheme(adj);
    const img = new Image();
    img.src = t.image;
  }
}

/* ============================================================================
   5. URL Hash State Sync
   ============================================================================ */

function getMinIso() {
  return state.days[0]?.iso || '2026-12-01';
}

function getMaxIso() {
  return state.days[state.days.length - 1]?.iso || '2027-12-31';
}

function getActiveRangeLabel() {
  const minIso = getMinIso();
  const maxIso = getMaxIso();
  const minY = minIso.slice(0, 4);
  const maxY = maxIso.slice(0, 4);
  const minM = minIso.slice(5, 7);
  const maxM = maxIso.slice(5, 7);
  if (minY === maxY && minM === '01' && maxM === '12') return `Năm ${minY}`;
  return `${minM}/${minY} – ${maxM}/${maxY}`;
}

function getActiveCalendarKeysForDate(vnToday) {
  const { year, month } = vnToday;
  // Tháng 12/2026: kích hoạt 12/2026 + năm 2027 (không tải 2028–2030)
  if (year < 2027) return ['2026-12', '2027'];

  const maxPrebuilt = PREBUILT_CALENDAR_YEARS[PREBUILT_CALENDAR_YEARS.length - 1];
  if (year > maxPrebuilt) return [String(maxPrebuilt)];

  const keys = [String(year)];
  // Tháng 12 hằng năm: tự động mở sẵn năm kế tiếp (nếu đã có dữ liệu) để xem trước Mùa Vọng & năm mới
  if (month === 12 && PREBUILT_CALENDAR_YEARS.includes(year + 1)) {
    keys.push(String(year + 1));
  }
  return keys;
}

function getKeyForRequestedDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  if (iso.startsWith('2026-12-')) return '2026-12';
  const y = Number(iso.slice(0, 4));
  if (PREBUILT_CALENDAR_YEARS.includes(y)) return String(y);
  return null;
}

async function loadCalendarKeys(keys) {
  const uniqueKeys = [...new Set(keys)].filter((k) => k && !state.loadedCalendarKeys.has(k));
  if (!uniqueKeys.length) return false;

  const responses = await Promise.all(
    uniqueKeys.map(async (key) => {
      try {
        const resp = await fetch(`./data/calendar-${key}.json`);
        if (!resp.ok) return { key, rows: [] };
        const rows = await resp.json();
        return { key, rows: Array.isArray(rows) ? rows : [] };
      } catch {
        return { key, rows: [] };
      }
    }),
  );

  let added = 0;
  for (const { key, rows } of responses) {
    if (!rows.length) continue;
    state.loadedCalendarKeys.add(key);
    for (const raw of rows) {
      const normalized = applyAnnualCapuchinFeast({
        ...raw,
        year: raw.year || Number(raw.iso.slice(0, 4)),
      });
      state.byIso.set(normalized.iso, normalized);
      added += 1;
    }
  }

  if (added > 0) {
    state.days = Array.from(state.byIso.values()).sort((a, b) => a.iso.localeCompare(b.iso));
    state.availableMonths = [...new Set(state.days.map((d) => d.iso.slice(0, 7)))];
    buildSearchIndex();
  }
  return added > 0;
}

function syncBrandYearUI() {
  const viewedYear = Number(state.selectedIso?.slice(0, 4)) || state.vnToday.year;
  // Trong tháng 12/2026 giữ nhãn 2027 (năm lịch chính); sang 2028, 2029, 2030 tự động hiển thị đúng năm
  const displayYear = viewedYear === 2026 ? 2027 : viewedYear;
  if (els.brandYear) els.brandYear.textContent = String(displayYear);
  document.title = `Lịch Phụng Vụ & Dòng Capuchin Việt Nam ${displayYear} — Pace e Bene`;
}

function getMappedTodayIso() {
  const { year, month, day } = state.vnToday;
  // 1. Exact real-world date match (works seamlessly for Dec 2026 and all prebuilt years 2027–2030!)
  const exactIso = toIso(year, month, day);
  if (state.byIso.has(exactIso)) return exactIso;

  // 2. Fallback onto the latest loaded year if real-world date is outside loaded range
  const fallbackYear = Number(getMaxIso().slice(0, 4)) || 2027;
  const isLeap = (fallbackYear % 4 === 0 && fallbackYear % 100 !== 0) || fallbackYear % 400 === 0;
  const maxDay = month === 2 ? (isLeap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
  const clampedDay = Math.min(day, maxDay);
  const mappedIso = toIso(fallbackYear, month, clampedDay);
  return state.byIso.has(mappedIso) ? mappedIso : getMinIso();
}

function parseInitialLocation() {
  const params = new URLSearchParams(window.location.search);
  const hashDate = window.location.hash.replace('#', '').trim();
  const requestedDate = params.get('date') || hashDate;
  const requestedView = params.get('view');

  if (requestedView === 'daily' || requestedView === 'loichua' || requestedView === 'monthly' || requestedView === 'about') {
    state.view = requestedView;
  }

  if (requestedDate && state.byIso.has(requestedDate)) {
    state.selectedIso = requestedDate;
    state.selectedYearMonth = requestedDate.slice(0, 7);
    return;
  }

  // Always auto-detect exact today's date in Vietnam timezone (Asia/Ho_Chi_Minh)
  const todayIso = getMappedTodayIso();
  state.selectedIso = todayIso;
  state.selectedYearMonth = todayIso.slice(0, 7);
}

function syncUrlState() {
  try {
    const url = new URL(window.location.href);
    const todayIso = getMappedTodayIso();
    // Keep URL clean on default today view so reloads/bookmarks always auto-detect the new today
    if (state.selectedIso === todayIso) {
      url.searchParams.delete('date');
    } else {
      url.searchParams.set('date', state.selectedIso);
    }
    if (state.view === 'daily') {
      url.searchParams.delete('view');
    } else {
      url.searchParams.set('view', state.view);
    }
    url.hash = '';
    window.history.replaceState(null, '', url.toString());
  } catch {}
}

/* ============================================================================
   6. Navigation Helpers
   ============================================================================ */

function updateNavActiveStates() {
  document.querySelectorAll('[data-view]').forEach((btn) => {
    const active = btn.dataset.view === state.view;
    btn.classList.toggle('is-active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

function resolveTargetIsoForMd(feastIso) {
  if (!feastIso || typeof feastIso !== 'string' || feastIso.length < 10) return feastIso;
  const md = feastIso.slice(5, 10);
  const curYear = state.selectedIso?.slice(0, 4);
  if (curYear) {
    const sameYearIso = `${curYear}-${md}`;
    if (state.byIso.has(sameYearIso)) return sameYearIso;
  }
  const todayYear = state.vnToday?.year ? String(state.vnToday.year) : '';
  if (todayYear) {
    const thisYearIso = `${todayYear}-${md}`;
    if (state.byIso.has(thisYearIso)) return thisYearIso;
  }
  if (state.byIso.has(feastIso)) return feastIso;
  return state.days.find((d) => d.iso.slice(5, 10) === md)?.iso || feastIso;
}

function selectDayByIso(iso, { switchToDaily = false, direction = 'none' } = {}) {
  const target = state.byIso.get(iso);
  if (!target) return;
  const oldIdx = state.days.findIndex((d) => d.iso === state.selectedIso);
  const newIdx = state.days.findIndex((d) => d.iso === iso);
  let dir = direction;
  if (dir === 'auto' && oldIdx !== -1 && newIdx !== -1 && oldIdx !== newIdx) {
    dir = newIdx > oldIdx ? 'forward' : 'backward';
  }

  navigateWithTransition(() => {
    state.selectedIso = iso;
    state.selectedYearMonth = iso.slice(0, 7);
    state.loichuaIso = iso;
    if (switchToDaily) state.view = 'daily';
    render();
  }, dir);
}

function stepDay(delta) {
  const idx = state.days.findIndex((d) => d.iso === state.selectedIso);
  if (idx === -1) return;
  const next = state.days[idx + delta];
  if (!next) {
    showToast(
      delta < 0
        ? `Đây là ngày đầu tiên trong lịch đang mở (${formatIsoVi(getMinIso())})`
        : `Đây là ngày cuối cùng trong lịch đang mở (${formatIsoVi(getMaxIso())})`,
    );
    return;
  }
  selectDayByIso(next.iso, { direction: delta > 0 ? 'forward' : 'backward' });
}

function jumpToTodayOrSameDay() {
  state.vnToday = getVietnamTodayParts();
  const targetIso = getMappedTodayIso();
  const targetDay = state.byIso.get(targetIso);
  const { year, month, day } = state.vnToday;
  selectDayByIso(targetIso, { switchToDaily: true, direction: 'auto' });
  const ddmm = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
  if (targetDay && targetDay.year === year) {
    showToast(`Đang xem hôm nay (${ddmm}/${year})`);
  } else {
    showToast(`Hôm nay ${ddmm}/${year} • Đang mở ngày ${ddmm} trên Lịch ${targetDay?.year || ''}`);
  }
}

function switchView(nextView) {
  if (state.view === nextView) return;
  navigateWithTransition(() => {
    state.view = nextView;
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, 'none');
}

function selectYearMonth(ym) {
  const curIdx = state.availableMonths.indexOf(state.selectedYearMonth);
  const nextIdx = state.availableMonths.indexOf(ym);
  if (nextIdx === -1 || ym === state.selectedYearMonth) return;
  const dir = nextIdx > curIdx ? 'forward' : 'backward';
  navigateWithTransition(() => {
    state.selectedYearMonth = ym;
    // Keep selectedIso inside the viewed month for seamless mobile preview & Lời Chúa sync
    if (!state.selectedIso.startsWith(`${ym}-`)) {
      const todayIso = getMappedTodayIso();
      if (todayIso.startsWith(`${ym}-`)) {
        state.selectedIso = todayIso;
      } else {
        const firstOfMonth = `${ym}-01`;
        if (state.byIso.has(firstOfMonth)) state.selectedIso = firstOfMonth;
      }
      state.loichuaIso = state.selectedIso;
    }
    render();
  }, dir);
}

function stepMonth(delta) {
  const curIdx = state.availableMonths.indexOf(state.selectedYearMonth);
  if (curIdx === -1) return;
  const nextYm = state.availableMonths[curIdx + delta];
  if (nextYm) selectYearMonth(nextYm);
}

/* ============================================================================
   7. Render: Daily Tear-Off Calendar View ("Tờ Lịch Ngày")
   ============================================================================ */

function renderDailyView() {
  const idx = state.days.findIndex((d) => d.iso === state.selectedIso);
  const d = state.days[idx] || state.days[0];
  const flags = getDayFlags(d);
  const theme = applyActiveTheme(d);
  const quote = getQuoteForDay(d, theme);
  const quarter = getQuarterNum(d.month);
  const iconSvg = THEME_ICONS[theme.symbol] || THEME_ICONS.tau;

  preloadAdjacentThemeImages(idx);

  const isFirstDay = idx <= 0;
  const isLastDay = idx >= state.days.length - 1;

  const dYear = d.year || Number(d.iso.slice(0, 4));
  const { year: realY, month: realM, day: realD } = state.vnToday;
  const todayIso = getMappedTodayIso();
  const isViewingToday = d.iso === todayIso;
  const realDdMm = `${String(realD).padStart(2, '0')}/${String(realM).padStart(2, '0')}`;
  const todayLabel = `Hôm nay (${realDdMm})`;

  // Liturgical card styling & badge
  let litCardCls = 'info-card';
  let rankBadgeCls = 'rank-badge';
  if (flags.isSunday || flags.isSolemn) {
    litCardCls += ' is-red';
    rankBadgeCls += ' badge-red';
  } else if (flags.isKinh) {
    litCardCls += ' is-kinh';
    rankBadgeCls += ' badge-kinh';
  } else if (flags.isOblig) {
    litCardCls += ' is-blue';
    rankBadgeCls += ' badge-blue';
  }

  const rankDisplay = d.rank || (flags.isSunday ? 'Chúa nhật' : 'Ngày thường');
  const feastHeading = d.feast
    ? esc(d.feast)
    : `Ngày thường — ${esc(d.dow)}, ${String(d.day).padStart(2, '0')}/${String(d.month).padStart(2, '0')}/${dYear}`;

  // Lunar special tag
  let lunarTag = 'Âm lịch';
  if (d.lunar === '01/01') lunarTag = 'Mùng 1 Tết';
  else if (flags.isLunarFirst) lunarTag = 'Mùng 1 ÂL';
  else if (flags.isLunarFull) lunarTag = 'Ngày Rằm';

  // Capuchin section
  let capSectionHtml = '';
  if (flags.hasCap) {
    const capCls = flags.isCapSolemn ? 'info-card is-capuchin is-cap-solemn' : 'info-card is-capuchin';
    const capBadgeHtml = d.capRank
      ? `<span class="rank-badge ${flags.isCapSolemn ? 'badge-red' : 'badge-cap'}">${esc(d.capRank)}</span>`
      : `<span class="rank-badge badge-cap">Kỷ niệm Dòng</span>`;
    capSectionHtml = `
      <section class="${capCls}" aria-label="Lễ và kỷ niệm Dòng Capuchin Việt Nam">
        <div class="card-kicker-row">
          <span class="card-kicker">✦ Lễ &amp; Kỷ niệm Dòng Capuchin Việt Nam</span>
          ${capBadgeHtml}
        </div>
        <ul class="cap-list">
          ${flags.capItems.map((item) => `<li class="cap-item"><span class="cap-star" aria-hidden="true">✦</span><span>${esc(item)}</span></li>`).join('')}
        </ul>
        ${buildDailySaintsStripHtml(d.iso)}
      </section>
    `;
  }

  // Surrounding 7 days strip (centered around selected day)
  const stripStart = Math.max(0, Math.min(idx - 3, state.days.length - 7));
  const stripDays = state.days.slice(stripStart, stripStart + 7);
  const weekStripHtml = stripDays
    .map((sd) => {
      const sf = getDayFlags(sd);
      const cls = [
        'week-pill',
        sd.iso === d.iso ? 'is-selected' : '',
        sf.isRed ? 'is-red' : sf.isOblig ? 'is-blue' : sf.isKinh ? 'is-kinh' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `
        <button type="button" class="${cls}" data-pick-iso="${sd.iso}" aria-label="Ngày ${sd.day} tháng ${sd.month}">
          <span class="wp-dow">${DOW_SHORT[sd.dow] || sd.dow}</span>
          <span class="wp-num">${String(sd.day).padStart(2, '0')}</span>
          <span class="wp-lunar">${esc(sd.lunar)}</span>
          <span class="wp-dots">${sf.hasCap ? '<span class="wp-dot" title="Có lễ Dòng Capuchin"></span>' : ''}</span>
        </button>
      `;
    })
    .join('');

  const festiveGreeting = getFestiveGreeting(d, theme);
  const festiveRibbonHtml = festiveGreeting
    ? `
      <div class="festive-ribbon" role="status">
        <div class="festive-ribbon-main">
          <span class="festive-ribbon-icon" aria-hidden="true">${festiveGreeting.icon}</span>
          <div class="festive-ribbon-text">
            <span class="festive-ribbon-title">${esc(festiveGreeting.title)}</span>
            <span class="festive-ribbon-sub">${esc(festiveGreeting.subtitle)}</span>
          </div>
        </div>
        <button type="button" class="festive-motion-btn" id="toggleFestiveMotionBtn">
          ${state.festiveMotionPaused ? '▶ Bật hiệu ứng' : '⏸ Tạm dừng hiệu ứng'}
        </button>
      </div>
    `
    : '';

  els.stage.innerHTML = `
    <div class="daily-shell">
      ${festiveRibbonHtml}
      <div class="daily-toolbar">
        <div class="date-nav-group">
          <button type="button" class="btn-nav-day" id="prevDayBtn" ${isFirstDay ? 'disabled' : ''} aria-label="Xem ngày hôm trước">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>Hôm trước</span>
          </button>
          <button type="button" class="btn-nav-day btn-today" id="todayBtn">${esc(todayLabel)}</button>
          <button type="button" class="btn-nav-day" id="nextDayBtn" ${isLastDay ? 'disabled' : ''} aria-label="Xem ngày hôm sau">
            <span>Ngày mai</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>

        <div class="daily-tools-right">
          <label class="date-picker-pill" title="Chọn nhanh ngày bất kỳ (${esc(getActiveRangeLabel())})">
            <span>Chọn ngày:</span>
            <input type="date" id="quickDateInput" value="${d.iso}" min="${getMinIso()}" max="${getMaxIso()}" aria-label="Chọn ngày xem lịch">
          </label>
        </div>
      </div>

      <article class="daily-sheet-layout" id="swipeSurface">
        <!-- Left / Top: Daily Rotating Theme Artwork + Daily Quote -->
        <aside class="theme-panel">
          <div class="theme-hero">
            <img
              src="${theme.image}"
              alt="Tranh minh họa chủ đề ${esc(theme.name)}"
              class="theme-hero-img"
              width="1200"
              height="675"
              fetchpriority="high"
              decoding="async"
            >
            <div class="theme-hero-top">
              <span class="theme-pill">
                <svg viewBox="0 0 24 24" aria-hidden="true">${iconSvg}</svg>
                <span>${theme.festive ? 'Lễ đặc biệt' : 'Chủ đề ngày'} • ${esc(theme.tag)}</span>
              </span>
              <span class="hero-motto">Pace e Bene</span>
            </div>
            <div class="theme-hero-caption">
              <h2 class="theme-hero-name">${esc(theme.name)}</h2>
              <p class="theme-hero-sub">${esc(theme.subtitle)}</p>
            </div>
            <svg class="theme-wave" viewBox="0 0 1200 60" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0,14 C320,62 760,54 1200,8 L1200,60 L0,60 Z" fill="currentColor"/>
            </svg>
          </div>

          <div class="quote-block">
            <blockquote class="quote-card">
              <span class="quote-mark" aria-hidden="true">“</span>
              <p class="quote-text">${esc(quote.text)}</p>
              <footer class="quote-author">${esc(quote.author)}</footer>
            </blockquote>

            <div class="theme-panel-footer">
              <div class="emblem-pair">
                <img src="assets/logos/logo-capuchin-vn.png?v=2" alt="Capuchin VN" class="emblem-mini" width="32" height="32" loading="lazy">
                <img src="assets/logos/logo-medan.png" alt="Tỉnh dòng Medan" class="emblem-mini" width="32" height="32" loading="lazy">
                <div class="emblem-caption">
                  <strong>Capuchin Việt Nam</strong>
                  Tỉnh dòng Medan • 1528–2028
                </div>
              </div>
              <button type="button" class="theme-cycle-btn" id="openThemeFromSheetBtn">
                ${state.autoTheme ? 'Đổi mỗi ngày ✦' : 'Đổi chủ đề'}
              </button>
            </div>
          </div>
        </aside>

        <!-- Right / Main: Tactile Tear-Off Daily Calendar Sheet -->
        <div class="sheet-panel rank-${flags.rankVisual}">
          <div class="sheet-binder">
            <span class="binder-month">Tháng ${d.month} • Năm ${dYear}</span>
            <div class="binder-rings" aria-hidden="true">
              <span class="binder-ring"></span>
              <span class="binder-ring"></span>
            </div>
            <span class="binder-quarter">Quý ${['I', 'II', 'III', 'IV'][quarter - 1]}</span>
          </div>
          <div class="sheet-perforation" aria-hidden="true"></div>

          <div class="sheet-body">
            <div class="date-hero-row">
              <div class="solar-block">
                <div class="solar-number">${String(d.day).padStart(2, '0')}</div>
                <div class="solar-meta">
                  <div class="solar-dow-row">
                    <span class="solar-dow">${esc(d.dow)}</span>
                    ${isViewingToday ? '<span class="today-pill-badge">Hôm nay</span>' : ''}
                  </div>
                  <div class="solar-full">Ngày ${d.day} tháng ${d.month} năm ${dYear}</div>
                  ${
                    isViewingToday && realY !== dYear
                      ? `<div class="today-year-note">Hôm nay thực tế: ${realDdMm}/${realY} (hiển thị theo ngày ${realDdMm} Lịch ${dYear})</div>`
                      : ''
                  }
                </div>
              </div>

              <div class="lunar-box ${flags.isLunarHL ? 'is-lunar-hl' : ''}" title="Ngày Âm lịch tương ứng">
                <span class="lunar-label">Âm lịch</span>
                <span class="lunar-value">${esc(d.lunar)}</span>
                <span class="lunar-tag">${esc(lunarTag)}</span>
              </div>
            </div>

            <section class="${litCardCls}" aria-label="Lễ phụng vụ và Tin Mừng">
              <div class="card-kicker-row">
                <span class="card-kicker">Lễ Phụng Vụ Công Giáo</span>
                <span class="${rankBadgeCls}">${esc(rankDisplay)}</span>
              </div>
              <h1 class="feast-title">${feastHeading}</h1>
              ${
                d.gospel
                  ? `<div class="gospel-actions-row">
                      <div class="gospel-row">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16.5H6.5A2.5 2.5 0 0 0 4 22V5.5z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>
                        <span>Tin Mừng: <span class="gospel-ref">${esc(d.gospel)}</span></span>
                      </div>
                      ${buildGospelJumpButtonHtml(d.iso)}
                    </div>`
                  : ''
              }
              ${buildDailyThemeVerseSlotHtml(d.iso)}
            </section>

            ${capSectionHtml}

            <div class="sheet-footer-actions">
              <span class="swipe-hint">
                <span aria-hidden="true">⇄</span> Vuốt ngang hoặc phím ← → để lật tờ lịch
              </span>
              <div class="sheet-btn-row">
                <button type="button" class="btn-ghost ${isNotifyActiveNow() ? 'is-notify-active' : ''}" id="openNotifyFromSheetBtn">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8.5-3 8.5h18s-3-1.5-3-8.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 20a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>
                  <span>${isNotifyActiveNow() ? 'Đang nhắc lễ' : 'Nhắc lễ'}</span>
                </button>
                <a class="btn-ghost" href="https://laterani.github.io/rosa/" target="_blank" rel="noopener noreferrer" style="text-decoration:none">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-dasharray="1.5 2.7" stroke-linecap="round"/><path d="M12 14.5v6.5M9.5 18.2h5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>
                  <span>Lần Hạt</span>
                </a>
                <button type="button" class="btn-ghost" id="shareDayBtn">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="6" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="18" cy="19" r="3" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="m8.6 10.7 6.8-4.4M8.6 13.3l6.8 4.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
                  <span>Chia sẻ</span>
                </button>
                <button type="button" class="btn-ghost" id="viewMonthBtn">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="16" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M3.5 9.5h17" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
                  <span>Xem tháng ${d.month}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </article>

      <section class="week-strip-wrap" aria-label="Chuyển nhanh các ngày lân cận">
        <div class="week-strip-head">
          <span>Các ngày quanh ${String(d.day).padStart(2, '0')}/${String(d.month).padStart(2, '0')}/${dYear}</span>
          <span>✦ Có lễ Dòng Capuchin</span>
        </div>
        <div class="week-strip">
          ${weekStripHtml}
        </div>
      </section>
    </div>
  `;

  // Bind daily interactions
  document.getElementById('toggleFestiveMotionBtn')?.addEventListener('click', (e) => {
    const nextPaused = !state.festiveMotionPaused;
    applyFestiveMotionPreference(nextPaused);
    e.currentTarget.textContent = nextPaused ? '▶ Bật hiệu ứng' : '⏸ Tạm dừng hiệu ứng';
    showToast(nextPaused ? 'Đã tạm dừng hiệu ứng lễ hội' : 'Đã bật lại hiệu ứng lễ hội');
  });
  document.getElementById('prevDayBtn')?.addEventListener('click', () => stepDay(-1));
  document.getElementById('nextDayBtn')?.addEventListener('click', () => stepDay(1));
  document.getElementById('todayBtn')?.addEventListener('click', jumpToTodayOrSameDay);
  document.getElementById('quickDateInput')?.addEventListener('change', (e) => {
    if (e.target.value && state.byIso.has(e.target.value)) {
      selectDayByIso(e.target.value, { direction: 'auto' });
    }
  });
  document.getElementById('openThemeFromSheetBtn')?.addEventListener('click', () => openSettingsDialog());
  document.getElementById('openNotifyFromSheetBtn')?.addEventListener('click', () => openNotifyDialog());
  document.getElementById('viewMonthBtn')?.addEventListener('click', () => {
    state.selectedYearMonth = d.iso.slice(0, 7);
    switchView('monthly');
  });
  document.getElementById('shareDayBtn')?.addEventListener('click', () => shareCurrentDay(d, quote));

  els.stage.querySelectorAll('[data-pick-iso]').forEach((btn) => {
    btn.addEventListener('click', () => selectDayByIso(btn.dataset.pickIso, { direction: 'auto' }));
  });
  bindSaintOpeners(els.stage);

  bindLoiChuaInlineEvents(d.iso);
  bindTouchSwipe(document.getElementById('swipeSurface'));
}

function bindTouchSwipe(surface) {
  if (!surface) return;
  let startX = 0;
  let startY = 0;
  surface.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    },
    { passive: true },
  );
  surface.addEventListener(
    'touchend',
    (e) => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy) * 1.45) {
        stepDay(dx < 0 ? 1 : -1);
      }
    },
    { passive: true },
  );
}

async function shareCurrentDay(d, quote) {
  const dYear = d.year || Number(d.iso.slice(0, 4));
  const capLine = d.capFeast
    ? `\n✦ Lễ Dòng Capuchin: ${d.capFeast.split(/\n+/).map((s) => s.trim()).filter(Boolean).join(' • ')}${d.capRank ? ` (${d.capRank})` : ''}`
    : '';
  const summary = [
    `📅 ${d.dow}, ${String(d.day).padStart(2, '0')}/${String(d.month).padStart(2, '0')}/${dYear} (ÂL: ${d.lunar})`,
    d.feast ? `⛪ ${d.feast}${d.rank ? ` [${d.rank}]` : ''}` : '⛪ Ngày thường',
    d.gospel ? `📖 Tin Mừng: ${d.gospel}` : '',
    capLine.trim(),
    `🕊️ “${quote.text}” — ${quote.author}`,
    `— Lịch Capuchin Việt Nam (Pace e Bene)`,
  ]
    .filter(Boolean)
    .join('\n');

  if (navigator.share) {
    try {
      await navigator.share({
        title: `Lịch Capuchin VN — ${String(d.day).padStart(2, '0')}/${String(d.month).padStart(2, '0')}/${dYear}`,
        text: summary,
        url: window.location.href,
      });
      return;
    } catch {
      // User dismissed or unsupported; fall through to clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(summary);
    showToast('Đã sao chép nội dung tờ lịch ngày!');
  } catch {
    showToast('Không thể sao chép tự động trên trình duyệt này');
  }
}

/* ============================================================================
   7B. Lời Chúa Hôm Nay Integration (loichuahomnay.vn Auto-Sync + Live Refresh)
   ============================================================================ */

function formatIsoVi(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function getVnTodayIso() {
  return toIso(state.vnToday.year, state.vnToday.month, state.vnToday.day);
}

function getPreferredLoiChuaIso() {
  const avail = state.loichuaManifest?.available || [];
  if (!avail.length) return null;
  const todayIso = getVnTodayIso();
  if (avail.some((a) => a.dateIso === todayIso)) return todayIso;
  // Prefer the newest date <= today, else newest available
  const onOrBefore = avail.find((a) => a.dateIso <= todayIso);
  return onOrBefore ? onOrBefore.dateIso : avail[0].dateIso;
}

function hasArchivedLoiChua(iso) {
  if (!iso) return false;
  if (state.loichuaCache.has(iso)) return true;
  if (state.byIso.has(iso)) return true;
  return Boolean(state.loichuaManifest?.available?.some((a) => a.dateIso === iso));
}

async function loadLoiChuaMonthBundle(monthKey) {
  if (state.loadedLoiChuaMonths.has(monthKey)) return;
  if (state.loadingLoiChuaMonths.has(monthKey)) {
    return state.loadingLoiChuaMonths.get(monthKey);
  }
  const p = (async () => {
    try {
      const resp = await fetch(`./data/loichua/${monthKey}.json`);
      if (!resp.ok) return;
      const bundle = await resp.json();
      for (const [iso, doc] of Object.entries(bundle)) {
        // Do not overwrite an already-loaded exact-year reading with a cycle-mapped one
        const existing = state.loichuaCache.get(iso);
        if (!existing || (!existing.isExactYear && doc.isExactYear)) {
          state.loichuaCache.set(iso, doc);
        }
      }
      state.loadedLoiChuaMonths.add(monthKey);
    } catch {
      // Ignore network errors gracefully
    } finally {
      state.loadingLoiChuaMonths.delete(monthKey);
    }
  })();
  state.loadingLoiChuaMonths.set(monthKey, p);
  return p;
}

async function ensureLoiChuaDoc(iso) {
  if (!iso) return null;
  if (state.loichuaCache.has(iso)) return state.loichuaCache.get(iso);

  // 1. For any prebuilt calendar date (2026-12 or 2027–2030), load its monthly bundle on demand
  if (/^(2026-12|20(27|28|29|30)-\d{2})-\d{2}$/.test(iso) || state.byIso.has(iso)) {
    const monthKey = iso.slice(0, 7);
    await loadLoiChuaMonthBundle(monthKey);
    if (state.loichuaCache.has(iso)) return state.loichuaCache.get(iso);
  }

  // 2. Fallback to individual YYYY-MM-DD.json file (live-synced daily article)
  try {
    const resp = await fetch(`./data/loichua/${iso}.json`);
    if (!resp.ok) return null;
    const doc = await resp.json();
    state.loichuaCache.set(iso, { ...doc, isExactYear: true });
    return state.loichuaCache.get(iso);
  } catch {
    return null;
  }
}

async function fetchViaCorsProxy(targetUrl) {
  const proxies = [
    (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
    (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`,
  ];
  for (const makeUrl of proxies) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 14000);
    try {
      const r = await fetch(makeUrl(targetUrl), { signal: ctrl.signal });
      clearTimeout(timer);
      if (r.ok) {
        const text = await r.text();
        if (text && text.length > 1200) return text;
      }
    } catch {
      clearTimeout(timer);
    }
  }
  throw new Error('proxy-failed');
}

async function refreshLoiChuaLive() {
  if (state.loichuaRefreshing) return;
  state.loichuaRefreshing = true;
  render();

  try {
    // 1. Check latest GitHub-Actions synced manifest first (fast, zero CORS)
    const manifestResp = await fetch(`./data/loichua/latest.json?t=${Date.now()}`, { cache: 'no-store' });
    if (manifestResp.ok) {
      const freshManifest = await manifestResp.json();
      hydrateLoiChuaManifest(freshManifest);
    }

    const todayIso = getVnTodayIso();
    const hasExactTodaySynced = Boolean(state.loichuaManifest?.available?.some((a) => a.dateIso === todayIso));
    // 2. If today's exact Vietnam reading isn't yet in synced archive, try live browser fetch from loichuahomnay.vn
    if (!hasExactTodaySynced) {
      const homeHtml = await fetchViaCorsProxy('https://loichuahomnay.vn/');
      const links = extractDailyLinksFromHome(homeHtml);
      const target = links.find((l) => l.dateIso === todayIso) || links[0];
      if (target) {
        const articleHtml = await fetchViaCorsProxy(target.url);
        const doc = parseDailyArticleHtml(articleHtml, {
          dateIso: target.dateIso,
          sourceUrl: target.url,
        });
        if (doc.gospel || doc.readings.length) {
          state.loichuaCache.set(doc.dateIso, { ...doc, sourceDateIso: doc.dateIso, isExactYear: true });
          if (!state.loichuaManifest) {
            state.loichuaManifest = { available: [], featured: {}, updatedAt: new Date().toISOString() };
          }
          if (!state.loichuaManifest.available.some((a) => a.dateIso === doc.dateIso)) {
            state.loichuaManifest.available.unshift({
              dateIso: doc.dateIso,
              title: doc.title,
              shortTitle: doc.shortTitle,
              sourceUrl: doc.sourceUrl,
              leadQuote: doc.leadQuote,
              reflectionCount: doc.reflections.length,
            });
          }
          if ((state.loichuaIso || state.selectedIso) === todayIso) {
            state.loichuaIso = doc.dateIso;
          }
          showToast(`Đã tải trực tiếp Lời Chúa ${formatIsoVi(doc.dateIso)} từ loichuahomnay.vn`);
          return;
        }
      }
    }
    showToast('Đã cập nhật Lời Chúa mới nhất từ loichuahomnay.vn');
  } catch {
    showToast('Đang hiển thị bản Lời Chúa đã đồng bộ gần nhất');
  } finally {
    state.loichuaRefreshing = false;
    render();
  }
}

function hydrateLoiChuaManifest(manifest) {
  if (!manifest) return;
  state.loichuaManifest = manifest;
  if (manifest.featured) {
    for (const [iso, doc] of Object.entries(manifest.featured)) {
      state.loichuaCache.set(iso, { ...doc, isExactYear: true });
    }
  }
}

function buildGospelJumpButtonHtml(selectedIso) {
  const shortDate = formatIsoVi(selectedIso).slice(0, 5);
  return `<button type="button" class="btn-read-word" data-open-loichua="${selectedIso}" data-loichua-tab="all">📖 Đọc trọn bài ngày ${shortDate} →</button>`;
}

function getDailyThemeVerse(doc) {
  if (!doc) return '';
  const lead = (doc.leadQuote || '').trim();
  if (lead) return lead;
  const paras = doc.gospel?.paragraphs || [];
  for (const raw of paras) {
    const p = (raw || '').trim();
    if (!p || /^(Bài trích|Tin [Mm]ừng|Phúc âm|Đó là lời Chúa)/i.test(p)) continue;
    const cleaned = p.replace(/^\d+\s+/, '').trim();
    if (cleaned.length >= 20) {
      return cleaned.length > 220 ? `${cleaned.slice(0, 217).trimEnd()}…` : cleaned;
    }
  }
  return '';
}

function buildDailyThemeVerseInnerHtml(cachedDoc) {
  if (!cachedDoc) {
    return `<div class="daily-theme-verse is-loading">Đang tải Lời Chúa…</div>`;
  }
  const verse = getDailyThemeVerse(cachedDoc);
  if (!verse) return '';
  return `
    <blockquote class="daily-theme-verse">
      <p class="daily-theme-verse-text">${esc(verse)}</p>
    </blockquote>
  `;
}

function buildDailyThemeVerseSlotHtml(selectedIso) {
  const cachedDoc = state.loichuaCache.get(selectedIso) || null;
  return `<div class="daily-theme-verse-slot" id="dailyThemeVerseSlot" data-lc-iso="${selectedIso}">${buildDailyThemeVerseInnerHtml(cachedDoc)}</div>`;
}

function renderScriptureParagraph(p) {
  let cls = 'scripture-p';
  if (/^(Đáp:|Đ\.)/i.test(p)) cls += ' is-response';
  else if (/^(Đó là lời Chúa|Trích sách|Trích thư|Tin Mừng Chúa Giêsu|Alleluia)/i.test(p)) cls += ' is-acclamation';
  return `<p class="${cls}">${esc(p)}</p>`;
}

function renderScriptureSectionsHtml(doc, tab = 'all') {
  const blocks = [];

  if (doc.leadQuote && (tab === 'all' || tab === 'gospel')) {
    blocks.push(`<blockquote class="loichua-lead-quote">${esc(doc.leadQuote)}</blockquote>`);
  }

  if (tab === 'all' || tab === 'readings') {
    for (const sec of doc.readings || []) {
      blocks.push(`
        <section class="scripture-section">
          <h3 class="scripture-heading">${esc(sec.heading)}</h3>
          ${sec.paragraphs.map(renderScriptureParagraph).join('')}
        </section>
      `);
    }
  }

  if ((tab === 'all' || tab === 'gospel') && doc.gospel) {
    blocks.push(`
      <section class="scripture-section is-gospel">
        <h3 class="scripture-heading">📖 ${esc(doc.gospel.heading)}</h3>
        ${doc.gospel.paragraphs.map(renderScriptureParagraph).join('')}
      </section>
    `);
  }

  if ((tab === 'all' || tab === 'reflections') && doc.reflections?.length) {
    doc.reflections.forEach((ref, i) => {
      blocks.push(`
        <details class="reflection-details" ${i === 0 ? 'open' : ''}>
          <summary class="reflection-summary">${esc(ref.heading)}</summary>
          <div class="reflection-body">
            ${ref.paragraphs.map((p) => `<p class="scripture-p">${esc(p)}</p>`).join('')}
          </div>
        </details>
      `);
    });
  }

  return blocks.join('');
}

function bindLoiChuaInlineEvents(selectedIso) {
  els.stage.querySelectorAll('[data-open-loichua]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.loichuaIso = btn.dataset.openLoichua;
      state.loichuaTab = btn.dataset.loichuaTab || 'all';
      switchView('loichua');
    });
  });

  // If this selected date's monthly bundle isn't loaded yet, load it asynchronously and hydrate ONLY this exact date's verse slot!
  if (selectedIso && !state.loichuaCache.has(selectedIso)) {
    ensureLoiChuaDoc(selectedIso).then((doc) => {
      if (state.view !== 'daily' || state.selectedIso !== selectedIso) return;
      const verseSlot = document.getElementById('dailyThemeVerseSlot');
      if (verseSlot && verseSlot.dataset.lcIso === selectedIso) {
        verseSlot.innerHTML = doc ? buildDailyThemeVerseInnerHtml(doc) : '';
      }
    });
  }
}

async function copyLoiChuaDoc(doc) {
  const parts = [doc.title];
  if (doc.leadQuote) parts.push(doc.leadQuote);
  for (const r of doc.readings || []) {
    parts.push(`\n${r.heading}\n${r.paragraphs.join('\n')}`);
  }
  if (doc.gospel) {
    parts.push(`\n${doc.gospel.heading}\n${doc.gospel.paragraphs.join('\n')}`);
  }
  parts.push(`\nNguồn: ${doc.sourceUrl || 'https://loichuahomnay.vn/'}`);
  try {
    await navigator.clipboard.writeText(parts.join('\n'));
    showToast('Đã sao chép Bài Đọc & Tin Mừng!');
  } catch {
    showToast('Không thể sao chép tự động trên trình duyệt này');
  }
}

async function renderLoiChuaView() {
  // Always follow the currently selected calendar date unless explicitly viewing a live 2026 date
  const targetIso = state.loichuaIso || state.selectedIso;
  const calDay = state.byIso.get(targetIso) || state.byIso.get(state.selectedIso) || state.days[0];
  applyActiveTheme(calDay);

  let doc = state.loichuaCache.get(targetIso);
  if (!doc) {
    els.stage.innerHTML = `<div class="loading-shell"><div class="loading-spinner" aria-hidden="true"></div><p>Đang tải Lời Chúa ngày ${formatIsoVi(targetIso)}...</p></div>`;
    doc = await ensureLoiChuaDoc(targetIso);
    if (state.view !== 'loichua' || (state.loichuaIso || state.selectedIso) !== targetIso) return;
  }

  if (!doc) {
    els.stage.innerHTML = `
      <div class="loichua-shell">
        <section class="loichua-hero-card">
          <div class="loichua-hero-top">
            <span class="loichua-kicker">Nguồn: loichuahomnay.vn</span>
            <h1>Lời Chúa ngày ${formatIsoVi(targetIso)}</h1>
            <div class="loichua-hero-actions">
              <button type="button" class="btn-hero-light" id="refreshLoiChuaBtn">↻ Thử tải lại</button>
              <a class="btn-hero-light" href="https://loichuahomnay.vn/" target="_blank" rel="noopener noreferrer">Mở trang gốc ↗</a>
            </div>
          </div>
          <div class="loichua-content-area">
            <p class="muted">Không tải được bài đọc cho ngày ${formatIsoVi(targetIso)}. Vui lòng thử lại hoặc mở trang gốc loichuahomnay.vn.</p>
          </div>
        </section>
      </div>
    `;
    document.getElementById('refreshLoiChuaBtn')?.addEventListener('click', refreshLoiChuaLive);
    return;
  }

  const todayIso = getMappedTodayIso();
  const realTodayIso = getVnTodayIso();
  const idx = state.days.findIndex((x) => x.iso === targetIso);
  const isFirstDay = idx === 0;
  const isLastDay = idx === state.days.length - 1;
  const isInCalendar = idx !== -1;

  // Build surrounding 7-day quick pills around the selected date
  let datePillsHtml = '';
  if (isInCalendar) {
    const start = Math.max(0, Math.min(idx - 3, state.days.length - 7));
    datePillsHtml = state.days.slice(start, start + 7).map((sd) => {
      const ddmm = `${String(sd.day).padStart(2, '0')}/${String(sd.month).padStart(2, '0')}`;
      const label = sd.iso === todayIso ? `Hôm nay (${ddmm})` : `${DOW_SHORT[sd.dow]} ${ddmm}`;
      return `<button type="button" class="chip ${sd.iso === targetIso ? 'is-active' : ''}" data-pick-lc="${sd.iso}">${esc(label)}</button>`;
    }).join('');
  }

  // If real-world date is outside the Dec 2026–Dec 2027 calendar range and has a live-synced reading, offer quick chip
  const hasExternalLiveToday = realTodayIso !== todayIso && state.loichuaManifest?.available?.some((a) => a.dateIso === realTodayIso);
  if (hasExternalLiveToday) {
    datePillsHtml += `<button type="button" class="chip ${targetIso === realTodayIso ? 'is-active' : ''}" data-pick-lc="${realTodayIso}">Trực tiếp ${formatIsoVi(realTodayIso)}</button>`;
  }

  const reflCount = doc.reflections?.length || 0;
  const tabsHtml = [
    { id: 'all', label: 'Trọn bộ' },
    { id: 'readings', label: `Bài Đọc & Đáp Ca (${doc.readings?.length || 0})` },
    { id: 'gospel', label: '📖 Tin Mừng' },
    { id: 'reflections', label: `✨ Suy Niệm (${reflCount})` },
  ]
    .map(
      (t) => `<button type="button" class="chip ${state.loichuaTab === t.id ? 'is-active' : ''}" data-lc-tab="${t.id}">${t.label}</button>`,
    )
    .join('');

  const fallbackDocTitle = doc.shortTitle || doc.title;
  const calHeaderTitle = isInCalendar && calDay?.feast
    ? `${calDay.feast}${calDay.gospel ? ` (${calDay.gospel})` : ''}`
    : `${fallbackDocTitle}${isInCalendar && calDay?.gospel && !fallbackDocTitle.includes(calDay.gospel) ? ` (${calDay.gospel})` : ''}`;

  const cycleBadge = doc.isExactYear
    ? 'Đồng bộ trực tiếp từ loichuahomnay.vn'
    : 'Đúng bài đọc chu kỳ Phụng vụ • loichuahomnay.vn';

  const capForTarget = getCapuchinFeastForDate(targetIso);
  const loichuaCapHtml = capForTarget
    ? `<div class="loichua-cap-banner">
        <span class="loichua-cap-tag">✦ Lễ &amp; Kỷ niệm Dòng Capuchin Việt Nam${capForTarget.capRank ? ` (${esc(capForTarget.capRank)})` : ''}:</span>
        <span class="loichua-cap-text">${esc(capForTarget.items.join(' • '))}</span>
      </div>`
    : '';

  els.stage.innerHTML = `
    <div class="loichua-shell">
      <div class="daily-toolbar">
        <div class="date-nav-group">
          <button type="button" class="btn-nav-day" id="lcPrevDayBtn" ${!isInCalendar || isFirstDay ? 'disabled' : ''} aria-label="Bài đọc ngày hôm trước">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>Ngày trước</span>
          </button>
          <button type="button" class="btn-nav-day btn-today" id="lcTodayBtn">Hôm nay (${formatIsoVi(todayIso).slice(0, 5)})</button>
          <button type="button" class="btn-nav-day" id="lcNextDayBtn" ${!isInCalendar || isLastDay ? 'disabled' : ''} aria-label="Bài đọc ngày hôm sau">
            <span>Ngày sau</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
        <div class="daily-tools-right">
          <label class="date-picker-pill" title="Chọn ngày bất kỳ để đọc Lời Chúa (${esc(getActiveRangeLabel())})">
            <span>Chọn ngày:</span>
            <input type="date" id="lcDateInput" value="${isInCalendar ? targetIso : todayIso}" min="${getMinIso()}" max="${getMaxIso()}" aria-label="Chọn ngày xem Lời Chúa">
          </label>
        </div>
      </div>

      <article class="loichua-hero-card">
        <header class="loichua-hero-top">
          <div class="loichua-hero-meta">
            <span class="loichua-kicker">📖 Lời Chúa ngày ${formatIsoVi(targetIso)}${isInCalendar && calDay ? ` • ${esc(calDay.dow)}` : ''}</span>
            <span class="loichua-kicker">${esc(cycleBadge)}</span>
          </div>
          <h1>${esc(calHeaderTitle)}</h1>
          ${loichuaCapHtml}
          <div class="loichua-hero-actions">
            <button type="button" class="btn-hero-light" id="refreshLoiChuaBtn" ${state.loichuaRefreshing ? 'disabled' : ''}>
              ${state.loichuaRefreshing ? '⏳ Đang cập nhật...' : '↻ Cập nhật mới nhất'}
            </button>
            <button type="button" class="btn-hero-light" id="copyLoiChuaBtn">📋 Sao chép bài đọc</button>
            ${
              isInCalendar
                ? `<button type="button" class="btn-hero-light" id="jumpCalFromLcBtn">📅 Xem tờ lịch ${formatIsoVi(targetIso)}</button>`
                : ''
            }
            <a class="btn-hero-light" href="https://laterani.github.io/rosa/" target="_blank" rel="noopener noreferrer">📿 Lần Hạt Mân Côi ↗</a>
            <a class="btn-hero-light" href="${esc(doc.sourceUrl || 'https://loichuahomnay.vn/')}" target="_blank" rel="noopener noreferrer">Nguồn loichuahomnay.vn ↗</a>
          </div>
        </header>

        <div class="loichua-date-bar">
          <div class="loichua-date-pills" role="group" aria-label="Chọn nhanh ngày Lời Chúa">
            ${datePillsHtml}
          </div>
        </div>

        <div class="loichua-tabs" role="tablist" aria-label="Phần bài đọc">
          ${tabsHtml}
        </div>

        <div class="loichua-content-area">
          ${renderScriptureSectionsHtml(doc, state.loichuaTab)}

          <footer class="loichua-attribution">
            <span>Nguồn nội dung từ <a href="${esc(doc.sourceUrl || 'https://loichuahomnay.vn/')}" target="_blank" rel="noopener noreferrer">loichuahomnay.vn</a></span>
            <span>Tự động cập nhật hằng ngày lúc 00:10 &amp; 06:15 (giờ VN)</span>
          </footer>
        </div>
      </article>
    </div>
  `;

  document.getElementById('lcPrevDayBtn')?.addEventListener('click', () => stepDay(-1));
  document.getElementById('lcNextDayBtn')?.addEventListener('click', () => stepDay(1));
  document.getElementById('lcTodayBtn')?.addEventListener('click', () => {
    state.vnToday = getVietnamTodayParts();
    const mapped = getMappedTodayIso();
    state.loichuaIso = mapped;
    selectDayByIso(mapped, { direction: 'auto' });
  });
  document.getElementById('lcDateInput')?.addEventListener('change', (e) => {
    if (e.target.value && state.byIso.has(e.target.value)) {
      selectDayByIso(e.target.value, { direction: 'auto' });
    }
  });
  document.getElementById('refreshLoiChuaBtn')?.addEventListener('click', refreshLoiChuaLive);
  document.getElementById('copyLoiChuaBtn')?.addEventListener('click', () => copyLoiChuaDoc(doc));
  document.getElementById('jumpCalFromLcBtn')?.addEventListener('click', () => {
    selectDayByIso(targetIso, { switchToDaily: true, direction: 'none' });
  });

  els.stage.querySelectorAll('[data-pick-lc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const picked = btn.dataset.pickLc;
      if (state.byIso.has(picked)) {
        selectDayByIso(picked, { direction: 'auto' });
      } else {
        state.loichuaIso = picked;
        renderLoiChuaView();
      }
    });
  });

  els.stage.querySelectorAll('[data-lc-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.loichuaTab = btn.dataset.lcTab;
      renderLoiChuaView();
    });
  });
}

/* ============================================================================
   8. Render: Monthly View ("Lịch Tháng" — 7-Column Grid + Canva Print List)
   ============================================================================ */

function matchesMonthFilter(d, filter) {
  const f = getDayFlags(d);
  if (filter === 'major') return f.isRed || f.isKinh;
  if (filter === 'capuchin') return f.hasCap;
  return true;
}

function renderMonthlyView() {
  const ym = state.availableMonths.includes(state.selectedYearMonth)
    ? state.selectedYearMonth
    : state.availableMonths[0];
  const [y, m] = ym.split('-').map(Number);
  const ymIdx = state.availableMonths.indexOf(ym);
  const monthDays = state.days.filter((x) => x.iso.startsWith(`${ym}-`));
  const selectedDay = state.byIso.get(state.selectedIso)?.iso.startsWith(`${ym}-`)
    ? state.byIso.get(state.selectedIso)
    : monthDays[0];

  applyActiveTheme(selectedDay);

  const capCount = monthDays.filter((x) => x.capFeast).length;
  const solemnCount = monthDays.filter((x) => x.rank === 'Lễ trọng' || x.capRank === 'Lễ trọng').length;

  const loadedYears = [...new Set(state.availableMonths.map((itemYm) => Number(itemYm.slice(0, 4))))];
  const showYearPills = state.availableMonths.length > 13 && loadedYears.length > 1;
  const stripMonths = showYearPills
    ? state.availableMonths.filter((itemYm) => Number(itemYm.slice(0, 4)) === y)
    : state.availableMonths;
  const yearSwitchHtml = showYearPills
    ? loadedYears
        .map((yr) => {
          const targetYm = state.availableMonths.includes(`${yr}-${String(m).padStart(2, '0')}`)
            ? `${yr}-${String(m).padStart(2, '0')}`
            : state.availableMonths.find((itemYm) => itemYm.startsWith(`${yr}-`));
          return `<button type="button" class="month-pill ${yr === y ? 'is-active' : 'is-prev-year'}" data-pick-ym="${targetYm}" title="Chuyển sang lịch năm ${yr}">${yr}</button>`;
        })
        .join('')
    : '';
  const monthsStripHtml =
    yearSwitchHtml +
    stripMonths
      .map((itemYm) => {
        const [iy, im] = itemYm.split('-').map(Number);
        const isOtherYear = !showYearPills && loadedYears.length > 1 && iy !== loadedYears[loadedYears.length - 1];
        const label = isOtherYear ? `T${im}/${String(iy).slice(-2)}` : `T${im}`;
        const cls = ['month-pill', itemYm === ym ? 'is-active' : '', isOtherYear ? 'is-prev-year' : '']
          .filter(Boolean)
          .join(' ');
        return `<button type="button" class="${cls}" data-pick-ym="${itemYm}" title="Tháng ${im} năm ${iy}">${label}</button>`;
      })
      .join('');

  let bodyHtml = '';

  const todayIso = getMappedTodayIso();

  if (state.monthlyMode === 'grid') {
    const leadingBlanks = DOW_INDEX_MON_FIRST[monthDays[0].dow] ?? 0;
    const cells = [];

    for (let i = 0; i < leadingBlanks; i++) {
      cells.push('<div class="day-cell is-empty" aria-hidden="true"></div>');
    }

    for (const d of monthDays) {
      const f = getDayFlags(d);
      const visible = matchesMonthFilter(d, state.monthlyFilter);
      const cls = [
        'day-cell',
        f.rankVisual !== 'regular' ? `is-${f.rankVisual}` : '',
        f.isCapSolemn ? 'is-cap-solemn' : '',
        d.iso === selectedDay.iso ? 'is-selected' : '',
        !visible ? 'is-dimmed' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const dots = [];
      if (f.isRed) dots.push('<span class="c-dot dot-red"></span>');
      else if (f.isKinh) dots.push('<span class="c-dot dot-kinh"></span>');
      else if (f.isOblig) dots.push('<span class="c-dot dot-blue"></span>');
      if (f.hasCap) dots.push('<span class="c-dot dot-cap"></span>');

      const capShort = f.capItems.join(' • ');

      cells.push(`
        <button type="button" class="${cls}" data-grid-iso="${d.iso}" aria-label="${esc(d.dow)} ngày ${d.day} tháng ${d.month} năm ${y}, âm lịch ${esc(d.lunar)}${d.feast ? ', ' + esc(d.feast) : ''}">
          <div class="cell-top">
            <span class="cell-solar">${String(d.day).padStart(2, '0')}${d.iso === todayIso ? '<span class="cell-today-dot" title="Hôm nay"></span>' : ''}</span>
            <span class="cell-lunar ${f.isLunarHL ? 'is-lunar-hl' : ''}">${esc(d.lunar)}</span>
          </div>
          <div class="cell-details">
            ${d.feast ? `<span class="cell-feast">${esc(d.feast)}</span>` : ''}
            ${d.gospel ? `<span class="cell-gospel">${esc(d.gospel)}</span>` : ''}
            ${capShort ? `<span class="cell-cap">✦ ${esc(capShort)}</span>` : ''}
          </div>
          <div class="cell-dots" aria-hidden="true">${dots.join('')}</div>
        </button>
      `);
    }

    const totalCells = cells.length;
    const trailingBlanks = (7 - (totalCells % 7)) % 7;
    for (let i = 0; i < trailingBlanks; i++) {
      cells.push('<div class="day-cell is-empty" aria-hidden="true"></div>');
    }

    // Selected-day quick detail preview below compact grid on mobile
    const sf = getDayFlags(selectedDay);
    const mobilePreviewHtml = `
      <section class="mobile-selected-preview" aria-label="Chi tiết ngày đang chọn">
        <div class="card-kicker-row">
          <strong style="color: ${sf.isRed ? 'var(--lit-red)' : sf.isKinh ? 'var(--lit-kinh)' : sf.isOblig ? 'var(--lit-blue)' : 'var(--theme-accent)'}">
            ${esc(selectedDay.dow)}, ${String(selectedDay.day).padStart(2, '0')}/${String(selectedDay.month).padStart(2, '0')}/${y} • ÂL ${esc(selectedDay.lunar)}
          </strong>
          ${selectedDay.rank ? `<span class="rank-badge">${esc(selectedDay.rank)}</span>` : ''}
        </div>
        ${selectedDay.feast ? `<div style="font-weight:700;font-size:0.96rem">${esc(selectedDay.feast)}</div>` : '<div class="muted">Ngày thường</div>'}
        ${selectedDay.gospel ? `<div class="pr-gospel">📖 Tin Mừng: ${esc(selectedDay.gospel)}</div>` : ''}
        ${
          sf.hasCap
            ? `<div class="pr-cap">✦ ${esc(sf.capItems.join(' • '))}${selectedDay.capRank ? ` [${esc(selectedDay.capRank)}]` : ''}</div>`
            : ''
        }
        <button type="button" class="btn-nav-day btn-today" id="openSelectedDaySheetBtn" style="width:fit-content;margin-top:4px">
          Mở tờ lịch ngày ${String(selectedDay.day).padStart(2, '0')}/${String(selectedDay.month).padStart(2, '0')} →
        </button>
      </section>
    `;

    bodyHtml = `
      <section class="cal-grid-card" aria-label="Bảng lịch tháng ${m} năm ${y}">
        <div class="cal-weekdays" aria-hidden="true">
          <div class="cal-weekday">T2</div>
          <div class="cal-weekday">T3</div>
          <div class="cal-weekday">T4</div>
          <div class="cal-weekday">T5</div>
          <div class="cal-weekday">T6</div>
          <div class="cal-weekday">T7</div>
          <div class="cal-weekday is-sun">CN</div>
        </div>
        <div class="cal-grid">
          ${cells.join('')}
        </div>
      </section>
      ${mobilePreviewHtml}
    `;
  } else {
    // Canva print-style full detailed list view
    const filteredDays = monthDays.filter((d) => matchesMonthFilter(d, state.monthlyFilter));
    const rowsHtml = filteredDays.length
      ? filteredDays
          .map((d) => {
            const f = getDayFlags(d);
            const cls = [
              'print-row',
              f.rankVisual !== 'regular' ? `is-${f.rankVisual}` : '',
              f.isCapSolemn ? 'is-cap-solemn' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const capClean = f.capItems.join(' • ');
            const capRankTag = d.capRank === 'Lễ trọng' || d.capRank === 'Lễ kính' ? ` [${d.capRank}]` : '';

            return `
              <button type="button" class="${cls}" data-open-daily-iso="${d.iso}">
                <div class="pr-date">
                  <span class="pr-num">${String(d.day).padStart(2, '0')}</span>
                  <span class="pr-dow">${DOW_SHORT[d.dow] || d.dow}</span>
                </div>
                <div class="pr-lunar ${f.isLunarHL ? 'is-lunar-hl' : ''}">${esc(d.lunar)}</div>
                <div class="pr-info">
                  <div class="pr-feast">
                    ${d.feast ? `<span class="pr-feast-name">${esc(d.feast)}</span>` : ''}
                    ${d.feast && d.gospel ? ' <span class="muted">•</span> ' : ''}
                    ${d.gospel ? `<span class="pr-gospel">${esc(d.gospel)}</span>` : ''}
                  </div>
                  ${capClean ? `<div class="pr-cap">✦ ${esc(capClean)}${esc(capRankTag)}</div>` : ''}
                </div>
              </button>
            `;
          })
          .join('')
      : '<div style="padding:28px;text-align:center" class="muted">Không có ngày nào khớp bộ lọc trong tháng này.</div>';

    bodyHtml = `
      <section class="print-list-card" aria-label="Danh sách lịch tháng ${m} năm ${y}">
        <div class="print-list-head">
          <span>DL</span>
          <span>ÂL</span>
          <span>Lễ Phụng Vụ • Bài đọc Tin Mừng • ✦ Lễ Dòng OFMCap</span>
        </div>
        ${rowsHtml}
      </section>
    `;
  }

  els.stage.innerHTML = `
    <div class="monthly-shell">
      <section class="monthly-header-card">
        <div class="monthly-top-bar">
          <div class="month-heading-wrap">
            <button type="button" class="btn-nav-day" id="prevMonthBtn" ${ymIdx <= 0 ? 'disabled' : ''} aria-label="Tháng trước">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <div>
              <h1 class="month-heading">Tháng ${m} • Năm ${y}</h1>
              <div class="month-stats">Quý ${['I', 'II', 'III', 'IV'][getQuarterNum(m) - 1]} • ${monthDays.length} ngày • ${solemnCount} Lễ trọng • ${capCount} ngày lễ/kỷ niệm Dòng</div>
            </div>
            <button type="button" class="btn-nav-day" id="nextMonthBtn" ${ymIdx >= state.availableMonths.length - 1 ? 'disabled' : ''} aria-label="Tháng sau">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          </div>

          <div class="month-controls-right">
            <div class="view-mode-switch" role="group" aria-label="Kiểu hiển thị lịch tháng">
              <button type="button" class="mode-btn ${state.monthlyMode === 'grid' ? 'is-active' : ''}" data-month-mode="grid">Lưới tháng</button>
              <button type="button" class="mode-btn ${state.monthlyMode === 'list' ? 'is-active' : ''}" data-month-mode="list">Bảng in Canva</button>
            </div>
          </div>
        </div>

        <div class="months-strip" role="navigation" aria-label="Chọn nhanh tháng (${esc(getActiveRangeLabel())})">
          ${monthsStripHtml}
        </div>

        <div class="month-filter-row">
          <div class="filter-chips" role="group" aria-label="Lọc ngày trong tháng">
            <button type="button" class="chip ${state.monthlyFilter === 'all' ? 'is-active' : ''}" data-mfilter="all">Tất cả</button>
            <button type="button" class="chip ${state.monthlyFilter === 'major' ? 'is-active' : ''}" data-mfilter="major">Chúa Nhật • Lễ trọng • Lễ kính</button>
            <button type="button" class="chip ${state.monthlyFilter === 'capuchin' ? 'is-active' : ''}" data-mfilter="capuchin">✦ Lễ Dòng Capuchin (${capCount})</button>
            <button type="button" class="chip" id="openNotifyFromMonthBtn">${isNotifyActiveNow() ? '🔔 Đang nhắc lễ' : '🔔 Nhắc lễ'}</button>
          </div>
          <span class="muted" style="font-size:0.78rem">Nhấn vào ngày bất kỳ để mở tờ lịch chi tiết</span>
        </div>
      </section>

      ${bodyHtml}

      <div class="legend-bar" aria-label="Chú thích màu sắc phụng vụ">
        <span class="legend-item"><span class="legend-swatch sw-red"></span><strong>Đỏ đậm:</strong> Chúa Nhật / Lễ trọng</span>
        <span class="legend-item"><span class="legend-swatch sw-kinh"></span><strong>Đỏ trầm:</strong> Lễ kính</span>
        <span class="legend-item"><span class="legend-swatch sw-blue"></span><strong>Xanh đậm:</strong> Lễ nhớ buộc</span>
        <span class="legend-item"><span class="legend-swatch sw-cap"></span><strong>✦ Nâu:</strong> Lễ &amp; Kỷ niệm Dòng Capuchin Việt Nam</span>
        <span class="legend-item"><strong style="color:var(--lunar-red)">Âm lịch đỏ:</strong> Mùng 1 &amp; Rằm</span>
      </div>
    </div>
  `;

  // Bind monthly events
  document.getElementById('prevMonthBtn')?.addEventListener('click', () => stepMonth(-1));
  document.getElementById('nextMonthBtn')?.addEventListener('click', () => stepMonth(1));

  els.stage.querySelectorAll('[data-pick-ym]').forEach((btn) => {
    btn.addEventListener('click', () => selectYearMonth(btn.dataset.pickYm));
  });

  els.stage.querySelectorAll('[data-month-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.monthMode;
      if (state.monthlyMode === mode) return;
      state.monthlyMode = mode;
      try { localStorage.setItem('capuchin-monthly-mode', mode); } catch {}
      renderMonthlyView();
    });
  });

  els.stage.querySelectorAll('[data-mfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.monthlyFilter = btn.dataset.mfilter;
      renderMonthlyView();
    });
  });

  document.getElementById('openNotifyFromMonthBtn')?.addEventListener('click', () => openNotifyDialog());

  els.stage.querySelectorAll('[data-grid-iso]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const iso = btn.dataset.gridIso;
      const isCompact = window.innerWidth < 780;
      if (isCompact && state.selectedIso !== iso) {
        // First tap on mobile selects & updates inline preview card; second tap opens full daily sheet
        state.selectedIso = iso;
        state.loichuaIso = iso;
        renderMonthlyView();
      } else {
        selectDayByIso(iso, { switchToDaily: true, direction: 'none' });
      }
    });
  });

  document.getElementById('openSelectedDaySheetBtn')?.addEventListener('click', () => {
    selectDayByIso(selectedDay.iso, { switchToDaily: true, direction: 'none' });
  });

  els.stage.querySelectorAll('[data-open-daily-iso]').forEach((btn) => {
    btn.addEventListener('click', () => selectDayByIso(btn.dataset.openDailyIso, { switchToDaily: true, direction: 'none' }));
  });
}

/* ============================================================================
   9. Render: About Order & Patron Saints View (Full Canva Print Content)
   ============================================================================ */

function renderAboutView() {
  const curDay = state.byIso.get(state.selectedIso) || state.days[0];
  applyActiveTheme(curDay);

  const pillarsHtml = ORDER_INFO.intro.pillars
    .map(
      (p) => `
      <article class="pillar-card">
        <h3>${esc(p.title)}</h3>
        <p>${esc(p.text)}</p>
      </article>
    `,
    )
    .join('');

  const saintsSectionHtml = buildSaintsSectionHtml();

  els.stage.innerHTML = `
    <div class="about-shell">
      <section class="about-hero">
        <div class="about-banner">
          <div class="about-banner-copy">
            <span class="about-kicker">${esc(ORDER_INFO.province)} • ${esc(ORDER_INFO.motto)}</span>
            <h1>${esc(ORDER_INFO.name)}</h1>
            <p class="about-lead"><strong>${esc(ORDER_INFO.intro.heading)}</strong> ${esc(ORDER_INFO.intro.lead)}</p>
          </div>
          <div class="about-logos">
            <img src="assets/logos/logo-capuchin-vn.png?v=2" alt="Logo Dòng Capuchin Việt Nam" class="about-logo-card" width="78" height="78" loading="lazy">
            <img src="assets/logos/logo-medan.png" alt="Logo Tỉnh dòng Capuchin Medan" class="about-logo-card" width="78" height="78" loading="lazy">
          </div>
        </div>
        <div class="pillars-grid">
          ${pillarsHtml}
        </div>
      </section>

      <section class="reform-card" aria-label="Hướng về 500 năm Cải cách Capuchino">
        <div>
          <span class="reform-badge">✦ ${esc(ORDER_INFO.reform500.milestoneDate)}</span>
          <h2>${esc(ORDER_INFO.reform500.title)}</h2>
          <p class="reform-latin">${esc(ORDER_INFO.reform500.latinMotto)}</p>
          <p class="reform-desc">${esc(ORDER_INFO.reform500.description)}</p>
        </div>
        <button type="button" class="btn-nav-day btn-today" data-jump-saint="2027-07-03">
          Xem ngày 03/07/2027 →
        </button>
      </section>

      ${saintsSectionHtml}

      <section class="contact-card" aria-label="Thông tin liên hệ cộng đoàn">
        <h2>${esc(ORDER_INFO.community)} — Liên hệ</h2>
        <div class="contact-grid">
          <div class="contact-item">
            <span>Địa chỉ</span>
            ${esc(ORDER_INFO.contact.address)}
          </div>
          <div class="contact-item">
            <span>Điện thoại</span>
            <a href="${ORDER_INFO.contact.phoneHref}">${esc(ORDER_INFO.contact.phone)}</a>
          </div>
          <div class="contact-item">
            <span>Email</span>
            <a href="mailto:${ORDER_INFO.contact.email}">${esc(ORDER_INFO.contact.email)}</a>
          </div>
          <div class="contact-item">
            <span>Mạng xã hội</span>
            <a href="${ORDER_INFO.contact.fanpageUrl}" target="_blank" rel="noopener noreferrer">${esc(ORDER_INFO.contact.fanpageLabel)}</a><br>
            <a href="${ORDER_INFO.contact.groupUrl}" target="_blank" rel="noopener noreferrer">${esc(ORDER_INFO.contact.groupLabel)}</a>
          </div>
        </div>
      </section>
    </div>
  `;

  els.stage.querySelectorAll('[data-jump-saint]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectDayByIso(resolveTargetIsoForMd(btn.dataset.jumpSaint), { switchToDaily: true, direction: 'none' });
    });
  });
  bindSaintsDirectoryEvents();
}

/* ============================================================================
   9B. Capuchin Saints Gallery (In-Calendar First + Complete Capuchin Roster)
   ============================================================================ */

const SAINT_BRANCH_LABEL = {
  ofmcap: 'OFMCap',
  'capuchin-family': 'Gia đình Capuchin',
  franciscan: 'Gia đình Phan Sinh',
};

function getSaintRankCls(rank) {
  if (rank === 'Lễ trọng') return 'is-solemn';
  if (rank === 'Lễ kính' || rank.startsWith('Lễ kính')) return 'is-kinh';
  if (rank === 'Lễ nhớ buộc') return 'is-oblig';
  return 'is-mem';
}

function getSaintById(id) {
  return CAPUCHIN_SAINTS.find((s) => s.id === id);
}

function getSaintLeadParagraph(bio) {
  return (bio || '').split(/\n\n+/)[0] || '';
}

function buildSaintPortraitImg(s, cls, { lazy = true, width = 400, height = 500 } = {}) {
  if (!s.image) {
    return `<span class="saint-empty-avatar ${cls}" aria-hidden="true">✝</span>`;
  }
  return `<img src="${s.image}" alt="Chân dung ${esc(s.name)}" class="${cls}" width="${width}" height="${height}" ${lazy ? 'loading="lazy"' : ''} decoding="async">`;
}

function buildFeaturedSaintCardHtml(s, vertical) {
  return `
    <article class="featured-saint-card ${vertical ? 'is-vertical' : ''}">
      <button type="button" class="saint-portrait-frame" data-open-saint="${s.id}" aria-label="Xem tiểu sử ${esc(s.name)}">
        ${buildSaintPortraitImg(s, 'saint-portrait-img')}
      </button>
      <div class="featured-saint-body">
        <div class="saint-top">
          <h3 class="saint-name"><button type="button" class="saint-name-btn" data-open-saint="${s.id}">${esc(s.name)}</button></h3>
          <span class="saint-years">${esc(s.years)}</span>
        </div>
        <div class="saint-role">${esc(s.role)}</div>
        <p class="saint-bio">${esc(getSaintLeadParagraph(s.bio))}</p>
        <div class="saint-card-actions">
          <button type="button" class="saint-jump-btn" data-jump-saint="${s.feastIso}">✦ Lễ ${esc(s.feastDate)} • ${esc(s.liturgicalRank)} →</button>
          <button type="button" class="saint-detail-link" data-open-saint="${s.id}">Đọc tiểu sử đầy đủ ↗</button>
        </div>
      </div>
    </article>
  `;
}

function buildSaintDirCardHtml(s) {
  const ribbonHtml = s.featured
    ? '<span class="saint-featured-ribbon">✦ Thánh tiêu biểu</span>'
    : s.branch === 'capuchin-family'
      ? '<span class="saint-family-ribbon">🕊️ Gia đình Capuchin</span>'
      : !s.inCalendar
        ? '<span class="saint-extra-ribbon">✦ OFMCap ngoài Lịch</span>'
        : '';
  const actionsHtml = s.inCalendar
    ? `
        <button type="button" class="saint-jump-btn" data-jump-saint="${s.feastIso}">📅 Ngày ${esc(s.feastDate)} →</button>
        <button type="button" class="saint-detail-link" data-open-saint="${s.id}">Tiểu sử chi tiết ↗</button>
      `
    : `
        <button type="button" class="saint-jump-btn" data-open-saint="${s.id}">📖 Tiểu sử chi tiết ↗</button>
        <button type="button" class="saint-detail-link" data-jump-saint="${s.feastIso}" title="Xem ngày ${esc(s.feastDate)} trên Lịch">📅 ${esc(s.feastDate)}</button>
      `;
  const mediaInnerHtml = s.image
    ? buildSaintPortraitImg(s, '', { width: 500, height: 400 })
    : `<div class="saint-no-photo" aria-hidden="true">
        <svg viewBox="0 0 24 24" class="saint-tau-mark"><path d="M5 6h14M12 6v13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        <span>Chưa có tư liệu ảnh</span>
      </div>`;
  return `
    <article class="saint-card saint-dir-card ${s.image ? '' : 'is-no-photo'}" data-saint-card="${s.id}">
      <button type="button" class="saint-card-media ${s.image ? '' : 'is-empty'}" data-open-saint="${s.id}" aria-label="Xem tiểu sử ${esc(s.name)}">
        ${mediaInnerHtml}
        <span class="saint-feast-pill">${esc(s.feastDate)}</span>
        <span class="saint-rank-pill ${getSaintRankCls(s.liturgicalRank)}">${esc(s.liturgicalRank)}</span>
        ${ribbonHtml}
      </button>
      <div class="saint-card-content">
        <div class="saint-top">
          <h3 class="saint-name"><button type="button" class="saint-name-btn" data-open-saint="${s.id}">${esc(s.name)}</button></h3>
          <span class="saint-years">${esc(s.years)}</span>
        </div>
        <div class="saint-role">${esc(s.role)}</div>
        <p class="saint-bio saint-bio-clamp">${esc(getSaintLeadParagraph(s.bio))}</p>
        <div class="saint-card-actions">
          ${actionsHtml}
        </div>
      </div>
    </article>
  `;
}

function getFilteredSaints() {
  const q = normalizeVi(state.saintsQuery);
  return CAPUCHIN_SAINTS.filter((s) => {
    if (state.saintsFilter === 'calendar' && !s.inCalendar) return false;
    if (state.saintsFilter === 'extra-ofmcap' && (s.inCalendar || s.branch !== 'ofmcap')) return false;
    if (state.saintsFilter === 'extra-family' && (s.inCalendar || s.branch !== 'capuchin-family')) return false;
    if (state.saintsFilter === 'ofmcap' && s.branch !== 'ofmcap') return false;
    if (state.saintsFilter === 'capuchin-family' && s.branch !== 'capuchin-family') return false;
    if (state.saintsFilter === 'franciscan' && s.branch !== 'franciscan') return false;
    if (state.saintsFilter === 'saint' && s.titleRank !== 'Thánh') return false;
    if (state.saintsFilter === 'blessed' && s.titleRank !== 'Chân phước') return false;
    if (state.saintsMonth && s.month !== state.saintsMonth) return false;
    if (q) {
      const branchLabel = SAINT_BRANCH_LABEL[s.branch] || '';
      const hay = normalizeVi(`${s.name} ${s.role} ${s.feastDate} ${s.years} ${s.bio} ${s.titleRank} ${s.liturgicalRank} ${branchLabel} ${s.inCalendar ? 'trong lich' : 'ngoai lich'}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function buildSaintsGridInnerHtml() {
  const list = getFilteredSaints();
  if (!list.length) {
    return '<p class="muted" style="grid-column:1/-1;text-align:center;padding:24px">Không tìm thấy vị Thánh phù hợp.</p>';
  }
  const calList = list.filter((s) => s.inCalendar);
  const extraOfmcapList = list.filter((s) => !s.inCalendar && s.branch === 'ofmcap');
  const extraFamilyList = list.filter((s) => !s.inCalendar && s.branch === 'capuchin-family');
  const activeBuckets = [calList, extraOfmcapList, extraFamilyList].filter((g) => g.length > 0).length;

  if (activeBuckets >= 2) {
    const parts = [];
    if (calList.length) {
      parts.push(`
        <div class="saints-group-divider is-calendar">
          <div>
            <h4>📅 Có trong Lịch Dòng Capuchin Việt Nam (hằng năm)</h4>
            <p>Ưu tiên xếp trước theo thứ tự lễ phụng vụ từ Tháng 1 đến Tháng 12, áp dụng cố định hằng năm</p>
          </div>
          <span class="saints-group-count">${calList.length} vị</span>
        </div>
        ${calList.map(buildSaintDirCardHtml).join('')}
      `);
    }
    if (extraOfmcapList.length) {
      parts.push(`
        <div class="saints-group-divider">
          <div>
            <h4>✦ Dòng Anh Em Hèn Mọn Capuchin (OFMCap) ngoài Lịch</h4>
            <p>Các nam tu sĩ (linh mục, tu huynh, học viên) thuộc chính Dòng Nhất OFMCap không có trong Lịch in 2027</p>
          </div>
          <span class="saints-group-count">${extraOfmcapList.length} vị</span>
        </div>
        ${extraOfmcapList.map(buildSaintDirCardHtml).join('')}
      `);
    }
    if (extraFamilyList.length) {
      parts.push(`
        <div class="saints-group-divider is-family">
          <div>
            <h4>🕊️ Gia đình Capuchin ngoài Lịch (Clara Capuchin • Dòng Ba • Liên kết)</h4>
            <p>Tách riêng khỏi OFMCap: Nữ tu Clara Khó Nghèo Capuchin (OSCCap), Nữ tu &amp; Nam tu Dòng Ba Capuchin và Thành viên Liên kết</p>
          </div>
          <span class="saints-group-count">${extraFamilyList.length} vị</span>
        </div>
        ${extraFamilyList.map(buildSaintDirCardHtml).join('')}
      `);
    }
    return parts.join('');
  }
  return list.map(buildSaintDirCardHtml).join('');
}

function buildSaintsSectionHtml() {
  const [f1, f2, ...fRest] = FEATURED_SAINTS;
  const monthsWithSaints = new Set(CAPUCHIN_SAINTS.map((s) => s.month));
  const calCount = CALENDAR_SAINTS.length;
  const extraOfmcapCount = EXTRA_OFMCAP_SAINTS.length;
  const extraFamilyCount = EXTRA_CAPUCHIN_FAMILY_SAINTS.length;
  const saintCount = CAPUCHIN_SAINTS.filter((s) => s.titleRank === 'Thánh').length;
  const blessedCount = CAPUCHIN_SAINTS.length - saintCount;
  const ofmcapCount = CAPUCHIN_SAINTS.filter((s) => s.branch === 'ofmcap').length;
  const capFamilyCount = CAPUCHIN_SAINTS.filter((s) => s.branch === 'capuchin-family').length;
  const franciscanCount = CAPUCHIN_SAINTS.filter((s) => s.branch === 'franciscan').length;

  const filterChips = [
    { id: 'all', label: `Tất cả (${CAPUCHIN_SAINTS.length})` },
    { id: 'calendar', label: `📅 Trong Lịch Dòng (${calCount})` },
    { id: 'extra-ofmcap', label: `✦ OFMCap ngoài Lịch (${extraOfmcapCount})` },
    { id: 'extra-family', label: `🕊️ Gia đình Capuchin ngoài Lịch (${extraFamilyCount})` },
    { id: 'ofmcap', label: `OFMCap (${ofmcapCount})` },
    { id: 'capuchin-family', label: `Gia đình Capuchin (${capFamilyCount})` },
    { id: 'franciscan', label: `Gia đình Phan Sinh (${franciscanCount})` },
    { id: 'saint', label: `Các Thánh (${saintCount})` },
    { id: 'blessed', label: `Các Chân phước (${blessedCount})` },
  ]
    .map(
      (c) => `<button type="button" class="chip ${state.saintsFilter === c.id ? 'is-active' : ''}" data-saints-filter="${c.id}">${c.label}</button>`,
    )
    .join('');

  const monthPills = [
    `<button type="button" class="s-month-btn ${state.saintsMonth === 0 ? 'is-active' : ''}" data-saints-month="0">Cả năm</button>`,
    ...Array.from({ length: 12 }, (_, i) => {
      const m = i + 1;
      const has = monthsWithSaints.has(m);
      return `<button type="button" class="s-month-btn ${state.saintsMonth === m ? 'is-active' : ''}" data-saints-month="${m}" ${has ? '' : 'disabled'}>T${m}</button>`;
    }),
  ].join('');

  return `
    <section class="saints-section" aria-label="Các vị Thánh tiêu biểu của Dòng Capuchin">
      <div class="saints-head-row">
        <div>
          <h2>Các vị Thánh tiêu biểu của Dòng</h2>
          <p class="saints-intro">${esc(ORDER_INFO.saintsIntro)}</p>
        </div>
        <span class="saints-count-pill">✦ ${CAPUCHIN_SAINTS.length} vị • ${calCount} trong lịch • ${extraOfmcapCount} OFMCap ngoài lịch • ${extraFamilyCount} Gia đình Capuchin</span>
      </div>

      <div class="featured-saints-wrap">
        <div class="saints-subhead">
          <h3>✦ 5 Vị Thánh tiêu biểu</h3>
          <span class="saints-subhead-note">Theo bản in Lịch Capuchin 2027</span>
        </div>
        <div class="featured-saints-top2">
          ${[f1, f2].filter(Boolean).map((s) => buildFeaturedSaintCardHtml(s, false)).join('')}
        </div>
        <div class="featured-saints-bottom3">
          ${fRest.map((s) => buildFeaturedSaintCardHtml(s, true)).join('')}
        </div>
      </div>

      <div class="saints-subhead">
        <h3>📿 Trọn bộ Các Thánh &amp; Chân phước Capuchin</h3>
        <span class="saints-subhead-note" id="saintsResultCount">${getFilteredSaints().length} vị (${saintCount} Thánh • ${blessedCount} Chân phước)</span>
      </div>

      <div class="saints-toolbar">
        <div class="saints-search-row">
          <label class="saints-search-box">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.8" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16.2 16.2 4.2 4.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
            <input type="search" id="saintsSearchInput" placeholder="Tìm tên Thánh, ngày lễ, tu huynh, nữ tu Clara, tử đạo..." value="${esc(state.saintsQuery)}" autocomplete="off" aria-label="Tìm vị Thánh">
          </label>
        </div>
        <div class="filter-chips" role="group" aria-label="Lọc nhóm Thánh">
          ${filterChips}
        </div>
        <div class="saints-month-pills" role="group" aria-label="Lọc theo tháng">
          ${monthPills}
        </div>
      </div>

      <div class="saints-grid" id="saintsGrid">
        ${buildSaintsGridInnerHtml()}
      </div>
    </section>
  `;
}

function refreshSaintsGrid() {
  const grid = document.getElementById('saintsGrid');
  if (!grid) return;
  grid.innerHTML = buildSaintsGridInnerHtml();
  const countEl = document.getElementById('saintsResultCount');
  if (countEl) countEl.textContent = `${getFilteredSaints().length} vị`;
  document.querySelectorAll('[data-saints-filter]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.saintsFilter === state.saintsFilter);
  });
  document.querySelectorAll('[data-saints-month]').forEach((b) => {
    b.classList.toggle('is-active', Number(b.dataset.saintsMonth) === state.saintsMonth);
  });
  bindSaintGridActions(grid);
}

function bindSaintGridActions(root) {
  bindSaintOpeners(root);
  root.querySelectorAll('[data-jump-saint]').forEach((btn) => {
    if (btn.dataset.boundJump) return;
    btn.dataset.boundJump = '1';
    btn.addEventListener('click', () => {
      selectDayByIso(resolveTargetIsoForMd(btn.dataset.jumpSaint), { switchToDaily: true, direction: 'none' });
    });
  });
}

function bindSaintOpeners(root) {
  root.querySelectorAll('[data-open-saint]').forEach((btn) => {
    if (btn.dataset.boundSaint) return;
    btn.dataset.boundSaint = '1';
    btn.addEventListener('click', () => openSaintDialog(btn.dataset.openSaint));
  });
}

function bindSaintsDirectoryEvents() {
  bindSaintOpeners(els.stage);
  const input = document.getElementById('saintsSearchInput');
  input?.addEventListener('input', (e) => {
    state.saintsQuery = e.target.value;
    refreshSaintsGrid();
  });
  els.stage.querySelectorAll('[data-saints-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.saintsFilter = btn.dataset.saintsFilter;
      refreshSaintsGrid();
    });
  });
  els.stage.querySelectorAll('[data-saints-month]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.saintsMonth = Number(btn.dataset.saintsMonth);
      refreshSaintsGrid();
    });
  });
  const grid = document.getElementById('saintsGrid');
  if (grid) {
    grid.querySelectorAll('[data-jump-saint]').forEach((b) => { b.dataset.boundJump = '1'; });
  }
}

function buildDailySaintsStripHtml(iso) {
  const saints = getSaintsForIso(iso);
  if (!saints || !saints.length) return '';
  return `
    <div class="daily-saints-strip">
      ${saints
        .map(
          (s) => `
        <button type="button" class="daily-saint-chip" data-open-saint="${s.id}" aria-label="Xem tiểu sử ${esc(s.name)}">
          ${buildSaintPortraitImg(s, 'daily-saint-avatar', { width: 96, height: 96 })}
          <span class="daily-saint-meta">
            <strong>${esc(s.name)}</strong>
            <span>${esc(s.years)} • Xem tiểu sử ↗</span>
          </span>
        </button>`,
        )
        .join('')}
    </div>
  `;
}

function openSaintDialog(id) {
  const s = getSaintById(id);
  const dlg = document.getElementById('saintDialog');
  const body = document.getElementById('saintDialogBody');
  if (!s || !dlg || !body) return;
  const idx = CAPUCHIN_SAINTS.findIndex((item) => item.id === s.id);
  const prevSaint = CAPUCHIN_SAINTS[(idx - 1 + CAPUCHIN_SAINTS.length) % CAPUCHIN_SAINTS.length];
  const nextSaint = CAPUCHIN_SAINTS[(idx + 1) % CAPUCHIN_SAINTS.length];

  body.innerHTML = `
    <div class="dialog-header">
      <div>
        <h2 id="saintDialogTitle">${esc(s.name)}</h2>
        <p class="dialog-sub">${esc(s.role)}</p>
      </div>
      <button type="button" class="dialog-close" data-close-saint aria-label="Đóng">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
    </div>
    <div class="saint-modal-body">
      ${
        s.image
          ? `<div class="saint-modal-stage">
              <img src="${s.image}" alt="Chân dung ${esc(s.name)}" class="saint-modal-portrait" decoding="async">
            </div>`
          : ''
      }
      <div class="saint-modal-meta-bar">
        <div class="saint-modal-badges">
          <span class="rank-badge badge-cap">${esc(s.titleRank)}</span>
          <span class="rank-badge ${s.liturgicalRank === 'Lễ trọng' ? 'badge-red' : s.liturgicalRank.startsWith('Lễ kính') ? 'badge-kinh' : s.liturgicalRank === 'Lễ nhớ buộc' ? 'badge-blue' : ''}">${esc(s.liturgicalRank)}</span>
          <span class="rank-badge">${esc(SAINT_BRANCH_LABEL[s.branch] || '')}</span>
          <span class="rank-badge">${
            s.inCalendar
              ? '📅 Có trong Lịch Dòng (hằng năm)'
              : s.branch === 'ofmcap'
                ? '✦ OFMCap ngoài Lịch'
                : '🕊️ Gia đình Capuchin ngoài Lịch'
          }</span>
        </div>
        <div class="saint-modal-dates">
          <span class="saint-years" style="font-size:0.92rem">🕊️ ${esc(s.years)}</span>
          <span class="saint-role" style="font-size:0.9rem">📅 ${s.inCalendar ? 'Ngày lễ' : 'Ngày nhớ'}: ${esc(s.feastDate)}</span>
        </div>
      </div>
      <div class="saint-modal-bio">
        ${s.bio
          .split(/\n\n+/)
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => `<p>${esc(p)}</p>`)
          .join('')}
      </div>
      <div class="saint-modal-actions">
        <div class="saint-modal-nav">
          <button type="button" class="btn-nav-day" data-saint-step="${prevSaint.id}" title="${esc(prevSaint.name)}">← Vị trước</button>
          <button type="button" class="btn-nav-day" data-saint-step="${nextSaint.id}" title="${esc(nextSaint.name)}">Vị sau →</button>
        </div>
        <div class="saint-modal-cta">
          <button type="button" class="btn-nav-day" data-saint-lc="${s.feastIso}">📖 Lời Chúa ngày ${esc(s.feastDate)}</button>
          <button type="button" class="btn-nav-day btn-today" data-saint-goto="${s.feastIso}">📅 Mở tờ lịch ngày ${esc(s.feastDate)} →</button>
        </div>
      </div>
    </div>
  `;
  body.querySelector('[data-close-saint]')?.addEventListener('click', () => closeTopLayer(dlg));
  body.querySelectorAll('[data-saint-step]').forEach((btn) => {
    btn.addEventListener('click', () => openSaintDialog(btn.dataset.saintStep));
  });
  body.querySelector('[data-saint-lc]')?.addEventListener('click', async (e) => {
    const iso = resolveTargetIsoForMd(e.currentTarget.dataset.saintLc);
    await closeTopLayer(dlg);
    state.selectedIso = iso;
    state.selectedYearMonth = iso.slice(0, 7);
    state.loichuaIso = iso;
    state.loichuaTab = 'all';
    switchView('loichua');
  });
  body.querySelector('[data-saint-goto]')?.addEventListener('click', async (e) => {
    const iso = resolveTargetIsoForMd(e.currentTarget.dataset.saintGoto);
    await closeTopLayer(dlg);
    selectDayByIso(iso, { switchToDaily: true, direction: 'none' });
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  if (!dlg.open) dlg.showModal();
}

/* ============================================================================
   10. Search Modal & Settings / Theme Studio Modal
   ============================================================================ */

function buildSearchIndex() {
  state.searchIndex = state.days.map((d) => {
    const f = getDayFlags(d);
    const y = d.year || Number(d.iso.slice(0, 4));
    const haystack = normalizeVi(
      `${String(d.day).padStart(2, '0')}/${String(d.month).padStart(2, '0')}/${y} ${String(d.day).padStart(2, '0')}/${String(d.month).padStart(2, '0')} ${d.day}/${d.month} ${y} ${d.lunar} ${d.dow} ${d.feast} ${d.rank} ${d.gospel} ${d.capFeast} ${d.capRank}`,
    );
    return { d, f, haystack };
  });
}

function renderSearchResults() {
  const q = normalizeVi(state.searchQuery);
  els.clearSearchBtn.hidden = !state.searchQuery;

  const matched = state.searchIndex.filter(({ d, f, haystack }) => {
    if (state.searchFilter === 'capuchin' && !f.hasCap) return false;
    if (state.searchFilter === 'solemn' && !f.isSolemn && !f.isCapSolemn) return false;
    if (state.searchFilter === 'feast' && !f.isKinh && d.capRank !== 'Lễ kính') return false;
    if (state.searchFilter === 'sunday' && !f.isSunday) return false;
    if (state.searchFilter === 'lunar' && !f.isLunarHL) return false;
    if (q && !haystack.includes(q)) return false;
    return true;
  });

  const shown = matched.slice(0, 80);
  els.searchMeta.textContent =
    matched.length === 0
      ? 'Không tìm thấy ngày lễ phù hợp.'
      : `Tìm thấy ${matched.length} ngày (${getActiveRangeLabel()})${matched.length > shown.length ? ` (hiển thị ${shown.length} kết quả đầu tiên)` : ''}`;

  els.searchResults.innerHTML = shown
    .map(({ d, f }) => {
      const cls = ['search-item', f.isRed ? 'is-red' : f.isOblig ? 'is-blue' : ''].filter(Boolean).join(' ');
      const capLine = f.capItems.join(' • ');
      const dateStr = `${String(d.day).padStart(2, '0')}/${String(d.month).padStart(2, '0')}/${String(d.year).slice(-2)}`;
      return `
        <button type="button" class="${cls}" role="listitem" data-search-iso="${d.iso}">
          <div class="si-date">
            <strong>${dateStr}</strong>
            <span>${DOW_SHORT[d.dow]} • ÂL ${esc(d.lunar)}</span>
          </div>
          <div class="si-body">
            <div class="si-feast">${d.feast ? esc(d.feast) : 'Ngày thường'}</div>
            ${d.gospel ? `<div class="si-gospel">📖 ${esc(d.gospel)}</div>` : ''}
            ${capLine ? `<div class="si-cap">✦ ${esc(capLine)}</div>` : ''}
          </div>
        </button>
      `;
    })
    .join('');

  els.searchResults.querySelectorAll('[data-search-iso]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const iso = btn.dataset.searchIso;
      closeTopLayer(els.searchDialog);
      selectDayByIso(iso, { switchToDaily: true, direction: 'none' });
    });
  });
}

function openSearchDialog() {
  renderSearchResults();
  els.searchDialog.showModal();
  requestAnimationFrame(() => els.searchInput.focus());
}

function renderThemePicker() {
  const curDay = state.byIso.get(state.selectedIso) || state.days[0];
  const activeTheme = getActiveTheme(curDay);

  const renderCard = (t) => {
    const isActive = activeTheme.id === t.id;
    return `
      <button type="button" class="theme-card-btn ${isActive ? 'is-active' : ''}" data-select-theme="${t.id}" role="radio" aria-checked="${isActive}">
        <div class="theme-thumb-wrap">
          <img src="${t.image}" alt="${esc(t.name)}" class="theme-thumb" width="320" height="180" loading="lazy" decoding="async">
          ${t.festive ? '<span class="theme-card-badge">✦ Lễ đặc biệt</span>' : ''}
        </div>
        <div class="theme-card-meta">
          <div class="theme-card-title">
            <span class="theme-swatch-mini" style="background:${t.swatch}"></span>
            <span>${esc(t.tag)}</span>
          </div>
          <div class="theme-card-sub">${esc(t.name)}</div>
        </div>
      </button>
    `;
  };

  els.themePickerGrid.innerHTML = `
    <div class="theme-group-heading">
      <span>✦ Mùa Lễ &amp; Lễ Đặc Biệt (tự động đúng ngày)</span>
      <span>${FESTIVE_THEMES.length}</span>
    </div>
    ${FESTIVE_THEMES.map(renderCard).join('')}
    <div class="theme-group-heading">
      <span>☀️ Chủ đề đổi mỗi ngày</span>
      <span>${DAILY_THEMES.length}</span>
    </div>
    ${DAILY_THEMES.map(renderCard).join('')}
  `;

  els.themePickerGrid.querySelectorAll('[data-select-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.selectTheme;
      state.autoTheme = false;
      state.pinnedThemeId = id;
      try {
        localStorage.setItem('capuchin-auto-theme', 'false');
        localStorage.setItem('capuchin-pinned-theme', id);
      } catch {}
      render();
      syncSettingsUI();
      showToast(`Đang xem chủ đề: ${THEME_MAP[id].name}`);
    });
  });
}

function isNotifyActiveNow() {
  const caps = getNotificationCapabilities();
  return Boolean(state.notifyPrefs?.enabled && caps.permission === 'granted');
}

function syncNotifyUI() {
  const prefs = state.notifyPrefs || loadNotifyPrefs();
  state.notifyPrefs = prefs;
  const caps = getNotificationCapabilities();
  const active = Boolean(prefs.enabled && caps.permission === 'granted');
  const totalInScope = countFeastsInScope(prefs.scope);

  if (els.openNotifyBtn) {
    els.openNotifyBtn.classList.toggle('is-enabled', active);
  }
  if (els.headerNotifyDot) {
    els.headerNotifyDot.hidden = !active;
  }

  const sheetBtn = document.getElementById('openNotifyFromSheetBtn');
  if (sheetBtn) {
    sheetBtn.classList.toggle('is-notify-active', active);
    const labelSpan = sheetBtn.querySelector('span');
    if (labelSpan) labelSpan.textContent = active ? 'Đang nhắc lễ' : 'Nhắc lễ';
  }
  const monthBtn = document.getElementById('openNotifyFromMonthBtn');
  if (monthBtn) {
    monthBtn.textContent = active ? '🔔 Đang nhắc lễ' : '🔔 Nhắc lễ';
  }

  if (els.settingsNotifySummary) {
    els.settingsNotifySummary.textContent = active
      ? `Đang bật • Nhắc ${prefs.time}${prefs.eveEnabled ? ` & ${prefs.eveTime} tối hôm trước` : ''} (${totalInScope} ngày/năm).`
      : 'Chưa bật • Tự động nhắc 71 ngày Lễ & Kỷ niệm Dòng Capuchin VN hằng năm.';
  }

  if (els.notifyEnabledToggle) els.notifyEnabledToggle.checked = active;
  if (els.notifyTimeInput) els.notifyTimeInput.value = prefs.time;
  if (els.notifyEveToggle) els.notifyEveToggle.checked = prefs.eveEnabled;
  if (els.notifyEveTimeInput) {
    els.notifyEveTimeInput.value = prefs.eveTime;
    els.notifyEveTimeInput.disabled = !prefs.eveEnabled;
  }
  if (els.notifyScopeAllBtn) els.notifyScopeAllBtn.textContent = `Tất cả (${countFeastsInScope('all')} ngày)`;
  if (els.notifyScopeMajorBtn) els.notifyScopeMajorBtn.textContent = `Lễ lớn & Kỷ niệm VN (${countFeastsInScope('major')})`;

  els.notifyScopeControl?.querySelectorAll('[data-nscope]').forEach((btn) => {
    const isSel = btn.dataset.nscope === prefs.scope;
    btn.classList.toggle('is-active', isSel);
    btn.setAttribute('aria-checked', String(isSel));
  });

  document.querySelectorAll('[data-notify-preset]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.notifyPreset === prefs.time);
  });

  if (els.notifyStatusBanner) {
    els.notifyStatusBanner.classList.remove('is-active', 'is-warn');
    if (caps.iosNeedsHomeScreen) {
      els.notifyStatusBanner.classList.add('is-warn');
      els.notifyStatusBanner.innerHTML = `
        <div class="notify-status-head">📱 Cần cài đặt thành Web App trên iPhone / iPad</div>
        <div>Trên Safari iOS, hãy nhấn nút <strong>Chia sẻ (⎋)</strong> → chọn <strong>Thêm vào Màn hình chính</strong>, sau đó mở lại biểu tượng Lịch Capuchin để bật thông báo đẩy — hoặc nhấn <strong>Tải lịch nhắc (.ics)</strong> bên dưới để thêm ngay vào Lịch iPhone.</div>
      `;
    } else if (!caps.supported) {
      els.notifyStatusBanner.classList.add('is-warn');
      els.notifyStatusBanner.innerHTML = `
        <div class="notify-status-head">⚠️ Trình duyệt hiện tại chưa hỗ trợ Web Notification</div>
        <div>Bạn vẫn có thể nhấn <strong>Tải lịch nhắc hằng năm (.ics)</strong> bên dưới để đồng bộ 71 ngày lễ vào Lịch điện thoại/máy tính.</div>
      `;
    } else if (caps.permission === 'denied') {
      els.notifyStatusBanner.classList.add('is-warn');
      els.notifyStatusBanner.innerHTML = `
        <div class="notify-status-head">🔕 Thông báo đang bị trình duyệt chặn</div>
        <div>Vui lòng nhấn vào biểu tượng <strong>ổ khóa / cài đặt trang</strong> trên thanh địa chỉ, chuyển mục <strong>Thông báo (Notifications)</strong> sang <em>Cho phép</em> rồi bật lại công tắc bên dưới.</div>
      `;
    } else if (active) {
      els.notifyStatusBanner.classList.add('is-active');
      els.notifyStatusBanner.innerHTML = `
        <div class="notify-status-head">✅ Thông báo đẩy ngày lễ Capuchin VN đang hoạt động</div>
        <div>Tự động nhắc <strong>${totalInScope} ngày/năm</strong> lúc <strong>${esc(prefs.time)}</strong>${prefs.eveEnabled ? ` và nhắc trước lúc <strong>${esc(prefs.eveTime)}</strong> tối hôm trước` : ''} (giờ Việt Nam).</div>
      `;
    } else {
      els.notifyStatusBanner.innerHTML = `
        <div class="notify-status-head">🔔 Sẵn sàng bật thông báo ngày lễ Capuchin VN</div>
        <div>Bật công tắc bên dưới để tự động nhận nhắc nhở vào mỗi ngày Lễ Thánh, Lễ Dòng &amp; Kỷ niệm Linh mục / Cộng đoàn Capuchin VN hằng năm.</div>
      `;
    }
  }

  if (els.notifyUpcomingList) {
    const upcoming = getUpcomingCapuchinFeasts(4, prefs.scope);
    els.notifyUpcomingList.innerHTML = upcoming
      .map((item) => {
        const cd =
          item.daysUntil === 0
            ? 'Hôm nay'
            : item.daysUntil === 1
              ? 'Ngày mai'
              : `Còn ${item.daysUntil} ngày`;
        return `
          <button type="button" class="notify-upcoming-item" data-notify-jump="${item.iso}">
            <div class="nu-date ${item.daysUntil === 0 ? 'is-today' : ''}">
              <strong>${esc(item.ddmm)}</strong>
              <span>${esc(cd)}</span>
            </div>
            <div class="nu-body">
              <span class="nu-title">${esc(item.items.join(' • '))}</span>
              <span class="nu-rank">✦ ${esc(item.capRank || 'Kỷ niệm Dòng Capuchin VN')} • Năm ${item.year}</span>
            </div>
          </button>
        `;
      })
      .join('');

    els.notifyUpcomingList.querySelectorAll('[data-notify-jump]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const targetIso = resolveTargetIsoForMd(btn.dataset.notifyJump);
        await closeTopLayer(els.notifyDialog);
        if (state.byIso.has(targetIso)) {
          selectDayByIso(targetIso, { switchToDaily: true, direction: 'none' });
        }
      });
    });
  }
}

function openNotifyDialog() {
  syncNotifyUI();
  els.notifyDialog?.showModal();
}

function syncSettingsUI() {
  els.autoThemeToggle.checked = state.autoTheme;
  els.colorSchemeControl.querySelectorAll('[data-scheme]').forEach((btn) => {
    const active = btn.dataset.scheme === state.colorScheme;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', String(active));
  });
  els.textScaleControl.querySelectorAll('[data-scale]').forEach((btn) => {
    const active = btn.dataset.scale === state.textScale;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', String(active));
  });
  syncNotifyUI();
  if (state.days.length) renderThemePicker();
}

function openSettingsDialog() {
  syncSettingsUI();
  els.settingsDialog.showModal();
}

/* ============================================================================
   11. Master Render & Event Wiring
   ============================================================================ */

function render() {
  updateNavActiveStates();
  syncBrandYearUI();
  syncUrlState();
  if (state.view === 'daily') renderDailyView();
  else if (state.view === 'loichua') renderLoiChuaView();
  else if (state.view === 'monthly') renderMonthlyView();
  else renderAboutView();
}

function wireGlobalEvents() {
  // Primary & Mobile Navigation
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  els.brandHomeBtn.addEventListener('click', () => {
    if (state.view !== 'daily') switchView('daily');
    else jumpToTodayOrSameDay();
  });

  // Dialog Triggers & Closers
  els.openSearchBtn?.addEventListener('click', openSearchDialog);
  els.mobileSearchTrigger?.addEventListener('click', openSearchDialog);
  els.openNotifyBtn?.addEventListener('click', openNotifyDialog);
  els.openThemeBtn?.addEventListener('click', openSettingsDialog);
  els.openNotifyFromSettingsBtn?.addEventListener('click', async () => {
    await closeTopLayer(els.settingsDialog);
    openNotifyDialog();
  });

  setupModalDialog(els.searchDialog);
  setupModalDialog(els.settingsDialog);
  if (els.notifyDialog) setupModalDialog(els.notifyDialog);
  const saintDlg = document.getElementById('saintDialog');
  if (saintDlg) setupModalDialog(saintDlg);

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dlg = document.getElementById(btn.dataset.closeDialog);
      if (dlg) closeTopLayer(dlg);
    });
  });

  // Search Inputs & Filter Chips
  els.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderSearchResults();
  });
  els.clearSearchBtn.addEventListener('click', () => {
    state.searchQuery = '';
    els.searchInput.value = '';
    renderSearchResults();
    els.searchInput.focus();
  });
  els.searchFilterChips.querySelectorAll('[data-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.searchFilter = chip.dataset.filter;
      els.searchFilterChips.querySelectorAll('[data-filter]').forEach((c) => {
        c.classList.toggle('is-active', c === chip);
      });
      renderSearchResults();
    });
  });

  // Settings Controls
  els.autoThemeToggle.addEventListener('change', (e) => {
    state.autoTheme = e.target.checked;
    try {
      localStorage.setItem('capuchin-auto-theme', String(state.autoTheme));
    } catch {}
    render();
    syncSettingsUI();
    showToast(state.autoTheme ? 'Đã bật tự động đổi chủ đề mỗi ngày' : 'Đã cố định chủ đề hiện tại');
  });

  els.colorSchemeControl.querySelectorAll('[data-scheme]').forEach((btn) => {
    btn.addEventListener('click', () => applyColorScheme(btn.dataset.scheme));
  });

  els.textScaleControl.querySelectorAll('[data-scale]').forEach((btn) => {
    btn.addEventListener('click', () => applyTextScale(btn.dataset.scale));
  });

  // Capuchin Push Notification Controls
  els.notifyEnabledToggle?.addEventListener('change', async (e) => {
    if (e.target.checked) {
      const res = await enableCapuchinNotifications(state.notifyPrefs);
      if (res.ok) {
        state.notifyPrefs = res.prefs;
        showToast('🔔 Đã bật thông báo ngày lễ Dòng Capuchin VN!');
      } else {
        e.target.checked = false;
        if (res.reason === 'ios-homescreen') {
          showToast('Trên iPhone/iPad: chọn Chia sẻ → Thêm vào MH chính trước');
        } else if (res.reason === 'denied') {
          showToast('Trình duyệt đang chặn thông báo — hãy bật trong cài đặt trang');
        } else if (res.reason === 'unsupported') {
          showToast('Trình duyệt không hỗ trợ — hãy tải lịch .ics hằng năm');
        } else {
          showToast('Chưa cấp quyền thông báo');
        }
      }
    } else {
      state.notifyPrefs = await disableCapuchinNotifications(state.notifyPrefs);
      showToast('Đã tắt thông báo ngày lễ Capuchin');
    }
    syncNotifyUI();
  });

  els.notifyTimeInput?.addEventListener('change', (e) => {
    if (!e.target.value) return;
    state.notifyPrefs = saveNotifyPrefs({ ...state.notifyPrefs, time: e.target.value });
    syncNotifyUI();
    showToast(`Đã đặt giờ nhắc lễ: ${e.target.value}`);
  });

  document.querySelectorAll('[data-notify-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.notifyPreset;
      state.notifyPrefs = saveNotifyPrefs({ ...state.notifyPrefs, time: t });
      syncNotifyUI();
      showToast(`Đã đặt giờ nhắc lễ: ${t}`);
    });
  });

  els.notifyEveToggle?.addEventListener('change', (e) => {
    state.notifyPrefs = saveNotifyPrefs({ ...state.notifyPrefs, eveEnabled: e.target.checked });
    syncNotifyUI();
    showToast(e.target.checked ? `Đã bật nhắc tối hôm trước (${state.notifyPrefs.eveTime})` : 'Đã tắt nhắc tối hôm trước');
  });

  els.notifyEveTimeInput?.addEventListener('change', (e) => {
    if (!e.target.value) return;
    state.notifyPrefs = saveNotifyPrefs({ ...state.notifyPrefs, eveTime: e.target.value });
    syncNotifyUI();
    showToast(`Đã đặt giờ nhắc tối hôm trước: ${e.target.value}`);
  });

  els.notifyScopeControl?.querySelectorAll('[data-nscope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const scope = btn.dataset.nscope === 'major' ? 'major' : 'all';
      state.notifyPrefs = saveNotifyPrefs({ ...state.notifyPrefs, scope });
      syncNotifyUI();
      showToast(scope === 'all' ? 'Nhắc toàn bộ 71 ngày lễ & kỷ niệm Capuchin VN' : 'Chỉ nhắc Lễ Trọng, Lễ Kính & Kỷ niệm VN');
    });
  });

  els.sendTestNotifyBtn?.addEventListener('click', async () => {
    const res = await sendTestCapuchinNotification(state.notifyPrefs);
    syncNotifyUI();
    if (res.ok) {
      showToast('🔔 Đã gửi thông báo thử! Kiểm tra khay thông báo của máy.');
    } else if (res.reason === 'ios-homescreen') {
      showToast('Trên iPhone/iPad: thêm vào Màn hình chính trước để nhận thông báo đẩy');
    } else if (res.reason === 'denied') {
      showToast('Trình duyệt đang chặn quyền thông báo cho trang này');
    } else {
      showToast('Vui lòng cấp quyền thông báo để thử gửi');
    }
  });

  els.downloadIcsBtn?.addEventListener('click', () => {
    downloadCapuchinIcs(state.notifyPrefs);
    showToast('📅 Đã tải Lich-Capuchin-VN-Hang-Nam.ics — mở tệp để thêm vào Lịch máy!');
  });

  // Sync color-scheme changes across browser tabs (per Modern Web Guidance)
  window.addEventListener('storage', (e) => {
    if (e.key === 'capuchin-color-scheme') {
      const v = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system';
      applyColorScheme(v);
    }
  });

  // Keyboard navigation
  window.addEventListener('keydown', (e) => {
    const saintDlg = document.getElementById('saintDialog');
    if (saintDlg?.open) {
      if (e.key === 'ArrowLeft') saintDlg.querySelector('[data-saint-step]')?.click();
      else if (e.key === 'ArrowRight') saintDlg.querySelectorAll('[data-saint-step]')[1]?.click();
      return;
    }
    if (els.searchDialog.open || els.settingsDialog.open || els.notifyDialog?.open) return;
    if (e.target.matches('input, textarea, select')) return;

    if (e.key === '/') {
      e.preventDefault();
      openSearchDialog();
    } else if (e.key === 'ArrowLeft') {
      if (state.view === 'daily' || state.view === 'loichua') stepDay(-1);
      else if (state.view === 'monthly') stepMonth(-1);
    } else if (e.key === 'ArrowRight') {
      if (state.view === 'daily' || state.view === 'loichua') stepDay(1);
      else if (state.view === 'monthly') stepMonth(1);
    }
  });
}

async function checkTodayRollover() {
  if (!state.days.length) return;
  const prevMapped = getMappedTodayIso();
  const prevRealIso = getVnTodayIso();
  const fresh = getVietnamTodayParts();
  const freshRealIso = toIso(fresh.year, fresh.month, fresh.day);
  if (freshRealIso === prevRealIso) return;

  const wasOnToday = state.selectedIso === prevMapped;
  state.vnToday = fresh;

  // Nếu bước sang tháng 12 hoặc năm mới -> tự động kích hoạt dữ liệu năm kế tiếp đang nằm sẵn!
  const neededKeys = getActiveCalendarKeysForDate(fresh);
  await loadCalendarKeys(neededKeys);

  const newMapped = getMappedTodayIso();
  if (wasOnToday) {
    state.selectedIso = newMapped;
    state.selectedYearMonth = newMapped.slice(0, 7);
    state.loichuaIso = newMapped;
    await loadLoiChuaMonthBundle(newMapped.slice(0, 7));
  }
  // Silently check if new Lời Chúa was synced for the new day
  fetch(`./data/loichua/latest.json?t=${Date.now()}`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => {
      if (m) hydrateLoiChuaManifest(m);
      render();
    })
    .catch(() => render());
}

async function init() {
  loadSavedPreferences();
  wireGlobalEvents();

  await ensureTemporal();
  state.vnToday = getVietnamTodayParts();

  // Chỉ tải duy nhất năm hiện tại (+ năm kế tiếp khi bước sang tháng 12) để web luôn siêu nhẹ!
  // Các năm tiếp theo (2028, 2029, 2030) nằm sẵn trên máy chủ và chỉ tự động kích hoạt khi tới năm đó.
  const initialParams = new URLSearchParams(window.location.search);
  const requestedDate = initialParams.get('date') || window.location.hash.replace('#', '').trim();
  const keysToLoad = getActiveCalendarKeysForDate(state.vnToday);
  const reqKey = getKeyForRequestedDate(requestedDate);
  if (reqKey && !keysToLoad.includes(reqKey)) {
    keysToLoad.push(reqKey);
  }

  const [loadedAny, lcResp] = await Promise.all([
    loadCalendarKeys(keysToLoad),
    fetch('./data/loichua/latest.json').catch(() => null),
  ]);

  if (!loadedAny || !state.days.length) {
    els.stage.innerHTML = '<div class="loading-shell"><p>Không tải được dữ liệu lịch. Vui lòng tải lại trang.</p></div>';
    return;
  }

  if (lcResp && lcResp.ok) {
    try {
      hydrateLoiChuaManifest(await lcResp.json());
    } catch {}
  }

  const initialSaint = initialParams.get('saint');
  parseInitialLocation();
  state.loichuaIso = state.selectedIso;
  // Preload the active month's readings bundle immediately so day-1 inline Lời Chúa is instant
  await loadLoiChuaMonthBundle(state.selectedIso.slice(0, 7));
  render();
  syncNotifyUI();
  initCapuchinNotifications({
    onOpenDate: (iso) => {
      const resolved = resolveTargetIsoForMd(iso);
      if (state.byIso.has(resolved)) {
        selectDayByIso(resolved, { switchToDaily: true, direction: 'none' });
      }
    },
  });
  if (initialSaint && getSaintById(initialSaint)) {
    openSaintDialog(initialSaint);
  }

  // Auto-update automatically when date rolls past midnight or tab returns to focus
  setInterval(checkTodayRollover, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkTodayRollover();
  });
}

init();
