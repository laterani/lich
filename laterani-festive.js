/**
 * LATERANI ECOSYSTEM - SEASONAL FESTIVE EFFECTS (laterani-festive.js)
 * Tự động kích hoạt và tự động tắt theo ngày giờ Việt Nam (UTC+7), không có nút tắt:
 *   - Giáng Sinh (01/12 - 26/12 dương lịch)
 *   - Năm Mới Dương Lịch (27/12 - 03/01 dương lịch)
 *   - Tết Nguyên Đán / Năm Mới Âm Lịch (23 tháng Chạp - Mùng 10 tháng Giêng âm lịch VN)
 * Hết ngày lễ hệ thống tự tắt hoàn toàn (kể cả khi treo tab xuyên nửa đêm).
 * Thích nghi sáng/tối, tự dừng vòng vẽ khi tab ẩn, chế độ trang nghiêm cho /rosa/ và /lich/.
 */
(function () {
  'use strict';

  if (window.__LATERANI_FESTIVE_INIT__) return;
  window.__LATERANI_FESTIVE_INIT__ = true;

  const LEGACY_PREF_KEY = 'laterani_festive_prefs_v1';
  const TOAST_KEY = 'laterani_festive_toast_v1';
  const VALID_THEMES = ['christmas', 'newyear', 'tet'];
  const CAN = ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý'];
  const CHI = ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi'];
  const isLich = /^\/lich(\/|$)/i.test(location.pathname || '') || /Lịch Phụng Vụ|Capuchin/i.test(document.title || '');
  const isSacred = /^\/rosa(\/|$)/i.test(location.pathname || '') || /Holy Rosary/i.test(document.title || '') || isLich;

  // =========================================================================
  // 1. THUẬT TOÁN LỊCH ÂM VIỆT NAM (UTC+7, Jean Meeus / Hồ Ngọc Đức)
  // =========================================================================
  const PI = Math.PI;
  const INT = Math.floor;

  function jdFromDate(dd, mm, yy) {
    const a = INT((14 - mm) / 12);
    const y = yy + 4800 - a;
    const m = mm + 12 * a - 3;
    let jd =
      dd +
      INT((153 * m + 2) / 5) +
      365 * y +
      INT(y / 4) -
      INT(y / 100) +
      INT(y / 400) -
      32045;
    if (jd < 2299161) {
      jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083;
    }
    return jd;
  }

  function getNewMoonDay(k, timeZone = 7) {
    const T = k / 1236.85;
    const T2 = T * T;
    const T3 = T2 * T;
    const dr = PI / 180;
    let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
    Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
    const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
    const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
    const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
    let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
    C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
    C1 -= 0.0004 * Math.sin(dr * 3 * Mpr);
    C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
    C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
    C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
    C1 = C1 + 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
    const deltat =
      T < -11
        ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
        : -0.000278 + 0.000265 * T + 0.000262 * T2;
    const JdNew = Jd1 + C1 - deltat;
    return INT(JdNew + 0.5 + timeZone / 24);
  }

  function getSunLongitude(jdn, timeZone = 7) {
    const T = (jdn - 2451545.5 - timeZone / 24) / 36525;
    const T2 = T * T;
    const dr = PI / 180;
    const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
    const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
    let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
    DL = DL + (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
    let L = (L0 + DL) * dr;
    L = L - PI * 2 * INT(L / (PI * 2));
    return INT((L / PI) * 6);
  }

  function getLunarMonth11(yy, timeZone = 7) {
    const off = jdFromDate(31, 12, yy) - 2415021;
    const k = INT(off / 29.530588853);
    let nm = getNewMoonDay(k, timeZone);
    const sunLong = getSunLongitude(nm, timeZone);
    if (sunLong >= 9) {
      nm = getNewMoonDay(k - 1, timeZone);
    }
    return nm;
  }

  function getLeapMonthOffset(a11, timeZone = 7) {
    const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
    let last = 0;
    let i = 1;
    let arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
    do {
      last = arc;
      i += 1;
      arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
    } while (arc !== last && i < 14);
    return i - 1;
  }

  function solarToLunarVN(dd, mm, yy, timeZone = 7) {
    const dayNumber = jdFromDate(dd, mm, yy);
    const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
    let monthStart = getNewMoonDay(k + 1, timeZone);
    if (monthStart > dayNumber) {
      monthStart = getNewMoonDay(k, timeZone);
    }
    let a11 = getLunarMonth11(yy, timeZone);
    let b11 = a11;
    let lunarYear;
    if (a11 >= monthStart) {
      lunarYear = yy;
      a11 = getLunarMonth11(yy - 1, timeZone);
    } else {
      lunarYear = yy + 1;
      b11 = getLunarMonth11(yy + 1, timeZone);
    }
    const lunarDay = dayNumber - monthStart + 1;
    const diff = INT((monthStart - a11) / 29);
    let lunarLeap = 0;
    let lunarMonth = diff + 11;
    if (b11 - a11 > 365) {
      const leapMonthDiff = getLeapMonthOffset(a11, timeZone);
      if (diff >= leapMonthDiff) {
        lunarMonth = diff + 10;
        if (diff === leapMonthDiff) lunarLeap = 1;
      }
    }
    if (lunarMonth > 12) lunarMonth -= 12;
    if (lunarMonth >= 11 && diff < 4) lunarYear -= 1;

    return {
      day: lunarDay,
      month: lunarMonth,
      year: lunarYear,
      leap: Boolean(lunarLeap),
    };
  }

  function getCanChi(lunarYear) {
    return `${CAN[((lunarYear + 6) % 10 + 10) % 10]} ${CHI[((lunarYear + 8) % 12 + 12) % 12]}`;
  }

  function getVietnamToday(dateObj = new Date()) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(dateObj);
      const map = {};
      parts.forEach((p) => { map[p.type] = p.value; });
      const year = Number(map.year);
      const month = Number(map.month);
      const day = Number(map.day);
      if (year && month && day) return { day, month, year };
    } catch (_) {
      // Fallback sang ngày giờ thiết bị nếu môi trường không hỗ trợ Asia/Ho_Chi_Minh
    }
    return {
      day: dateObj.getDate(),
      month: dateObj.getMonth() + 1,
      year: dateObj.getFullYear(),
    };
  }

  function computeAutoSeason(dateObj = new Date()) {
    const solar = getVietnamToday(dateObj);
    const lunar = solarToLunarVN(solar.day, solar.month, solar.year, 7);

    // 1. Tết Nguyên Đán (23 tháng Chạp đến Mùng 10 tháng Giêng âm lịch VN)
    if ((!lunar.leap && lunar.month === 12 && lunar.day >= 23) || (!lunar.leap && lunar.month === 1 && lunar.day <= 10)) {
      const tetYear = lunar.month === 12 ? lunar.year + 1 : lunar.year;
      return {
        theme: 'tet',
        year: tetYear,
        canChi: getCanChi(tetYear),
        solar,
        lunar,
        isPreview: false,
      };
    }

    // 2. Giáng Sinh (01/12 - 26/12 dương lịch)
    if (solar.month === 12 && solar.day >= 1 && solar.day <= 26) {
      return {
        theme: 'christmas',
        year: solar.year,
        canChi: getCanChi(solar.year + 1),
        solar,
        lunar,
        isPreview: false,
      };
    }

    // 3. Năm Mới Dương Lịch (27/12 - 03/01 dương lịch)
    if ((solar.month === 12 && solar.day >= 27) || (solar.month === 1 && solar.day <= 3)) {
      const nyYear = solar.month === 12 ? solar.year + 1 : solar.year;
      return {
        theme: 'newyear',
        year: nyYear,
        canChi: getCanChi(nyYear),
        solar,
        lunar,
        isPreview: false,
      };
    }

    return null;
  }

  function makeSeasonMeta(theme, solar, lunar, isPreview) {
    if (theme === 'christmas') {
      return { theme: 'christmas', year: solar.year, canChi: '', solar, lunar, isPreview };
    }
    if (theme === 'newyear') {
      const nyYear = solar.month >= 11 ? solar.year + 1 : solar.year;
      return { theme: 'newyear', year: nyYear, canChi: '', solar, lunar, isPreview };
    }
    const tetYear = !lunar.leap && lunar.month === 1 && lunar.day <= 15 ? lunar.year : lunar.year + 1;
    return { theme: 'tet', year: tetYear, canChi: getCanChi(tetYear), solar, lunar, isPreview };
  }

  function getSeasonWish(season) {
    if (season.theme === 'christmas') {
      if (isLich) return '✦ Mừng Chúa Giáng Sinh — Bình an và Thiện hảo (Pace e Bene)';
      if (isSacred) return '✦ Mừng Chúa Giáng Sinh — Bình an trên thế gian';
      return '🎄 Giáng Sinh An Lành — Chúc bạn mùa lễ bình an & ấm áp!';
    }
    if (season.theme === 'newyear') {
      return isSacred
        ? `✦ Chúc Mừng Năm Mới ${season.year} — Hồng ân & bình an`
        : `🎆 Chúc Mừng Năm Mới ${season.year} — Vạn sự bình an & tốt đẹp!`;
    }
    return isSacred
      ? `✦ Xuân ${season.canChi} ${season.year} — An khang trong bình an Chúa`
      : `🧧 Chúc Mừng Năm Mới ${season.canChi} ${season.year} — An khang thịnh vượng!`;
  }

  function readUrlPreview() {
    try {
      const val = (new URLSearchParams(location.search).get('festive') || '').toLowerCase().trim();
      if (VALID_THEMES.includes(val)) return val;
    } catch (_) {}
    return null;
  }

  function detectActiveSeason() {
    const solar = getVietnamToday();
    const lunar = solarToLunarVN(solar.day, solar.month, solar.year, 7);
    const preview = readUrlPreview();
    if (preview) {
      return makeSeasonMeta(preview, solar, lunar, true);
    }
    return computeAutoSeason();
  }

  function isDarkTheme() {
    const html = document.documentElement;
    const body = document.body;
    const attr = (html.getAttribute('data-theme') || '').toLowerCase();
    if (attr === 'dark') return true;
    if (attr === 'light') return false;
    if (html.classList.contains('dark') || (body && body.classList.contains('dark-mode'))) return true;
    if (html.classList.contains('light') || (body && body.classList.contains('light-theme'))) return false;
    const csMeta = document.querySelector('meta[name="color-scheme"]');
    if (csMeta) {
      const c = (csMeta.getAttribute('content') || '').toLowerCase().trim();
      if (c === 'dark') return true;
      if (c === 'light') return false;
    }
    return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // =========================================================================
  // 2. CSS TRANG TRÍ (KHÔNG CÓ NÚT TẮT, KHÔNG CHẶN CLICK)
  // =========================================================================
  function injectStyles() {
    if (document.getElementById('laterani-festive-style')) return;
    const style = document.createElement('style');
    style.id = 'laterani-festive-style';
    style.textContent = `
      .lf-canvas {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
        z-index: 9980;
        display: block;
      }

      /* Dây đèn Giáng Sinh mảnh phía trên cùng */
      .lf-garland {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        height: 22px;
        pointer-events: none;
        z-index: 9981;
        overflow: hidden;
        display: flex;
        justify-content: space-around;
        align-items: flex-start;
        padding: 0 8px;
      }
      .lf-garland::before {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 2px;
        background: linear-gradient(90deg, transparent, rgba(20, 83, 45, 0.55) 10%, rgba(20, 83, 45, 0.55) 90%, transparent);
      }
      .lf-garland.lf-sacred::before {
        background: linear-gradient(90deg, transparent, rgba(217, 169, 68, 0.45) 12%, rgba(217, 169, 68, 0.45) 88%, transparent);
      }
      .lf-bulb {
        position: relative;
        width: 6px;
        height: 9px;
        border-radius: 50% 50% 55% 55%;
        margin-top: 2px;
        background: var(--lf-c, #ffd166);
        box-shadow: 0 0 8px 1px var(--lf-c, #ffd166);
        opacity: 0.82;
        will-change: opacity, transform;
        animation: lfTwinkle var(--lf-dur, 3.8s) ease-in-out var(--lf-del, 0s) infinite;
      }
      .lf-bulb::before {
        content: '';
        position: absolute;
        top: -2px;
        left: 1.5px;
        width: 3px;
        height: 2px;
        border-radius: 1px;
        background: rgba(30, 41, 59, 0.72);
      }
      @media (prefers-reduced-motion: reduce) {
        .lf-bulb { animation-duration: 9s; }
      }
      @keyframes lfTwinkle {
        0%, 100% { opacity: 0.48; transform: scale(0.9); }
        50% { opacity: 1; transform: scale(1.1); }
      }

      /* Viền ánh sáng trên cùng cho Năm Mới & Tết */
      .lf-top-ribbon {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        height: 3px;
        pointer-events: none;
        z-index: 9981;
        animation: lfRibbonFlow 9s linear infinite;
      }
      .lf-top-ribbon.lf-ny {
        background: linear-gradient(90deg, #f59e0b, #fde047, #38bdf8, #fb7185, #fde047, #f59e0b);
        background-size: 200% 100%;
        opacity: 0.85;
      }
      .lf-top-ribbon.lf-ny.lf-sacred {
        background: linear-gradient(90deg, transparent, #d99f2c, #f9e29c, #d99f2c, transparent);
        background-size: 200% 100%;
        opacity: 0.7;
      }
      .lf-top-ribbon.lf-tet {
        background: linear-gradient(90deg, #991b1b, #dc2626, #facc15, #dc2626, #991b1b);
        background-size: 200% 100%;
        opacity: 0.9;
      }
      @media (prefers-reduced-motion: reduce) {
        .lf-top-ribbon { animation-duration: 24s; }
      }
      @keyframes lfRibbonFlow {
        0% { background-position: 0% 0; }
        100% { background-position: 200% 0; }
      }

      /* Lồng đèn đỏ vàng nhỏ ở 2 góc ngay dưới thanh tiêu đề dịp Tết */
      .lf-lantern {
        position: fixed;
        top: var(--lf-lantern-top, 4px);
        width: 26px;
        height: 48px;
        pointer-events: none;
        z-index: 9979;
        transform-origin: top center;
        opacity: 0.88;
        filter: drop-shadow(0 4px 10px rgba(185, 28, 28, 0.25));
      }
      .lf-lantern.lf-left {
        left: var(--lf-lantern-left, 14px);
        animation: lfSway 6.2s ease-in-out infinite;
      }
      .lf-lantern.lf-right {
        right: 14px;
        animation: lfSway 7.1s ease-in-out -1.8s infinite;
      }
      @media (prefers-reduced-motion: reduce) {
        .lf-lantern.lf-left,
        .lf-lantern.lf-right { animation-duration: 16s; }
      }
      @keyframes lfSway {
        0%, 100% { transform: rotate(-5deg); }
        50% { transform: rotate(5deg); }
      }
      @media (max-width: 640px) {
        .lf-lantern { display: none; }
      }

      /* Thông báo lời chúc nhẹ góc dưới phải (tự mờ đi, không che header) */
      .lf-toast {
        position: fixed;
        right: 14px;
        bottom: var(--lf-bottom, max(16px, env(safe-area-inset-bottom, 0px)));
        transform: translateY(8px);
        z-index: 9987;
        pointer-events: none;
        padding: 9px 14px;
        border-radius: 14px;
        font-family: 'Be Vietnam Pro', system-ui, -apple-system, sans-serif;
        font-size: 12.5px;
        font-weight: 700;
        line-height: 1.38;
        text-align: right;
        max-width: min(88vw, 360px);
        color: #0f172a;
        background: rgba(255, 255, 255, 0.94);
        border: 1.5px solid rgba(15, 23, 42, 0.14);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        box-shadow: 0 10px 28px rgba(2, 6, 23, 0.18);
        opacity: 0;
        transition: opacity 0.35s ease, transform 0.35s ease;
      }
      .lf-toast.lf-dark {
        color: #f8fafc;
        background: rgba(15, 23, 42, 0.92);
        border-color: rgba(248, 250, 252, 0.22);
      }
      .lf-toast.lf-show {
        opacity: 1;
        transform: translateY(0);
      }
      .lf-toast.lf-sacred {
        border-color: rgba(212, 169, 76, 0.5);
      }

      /* Tránh trùng lớp hiệu ứng & nút tắt cũ trên /lich/ trong dịp Giáng Sinh / Năm Mới / Tết */
      html[data-lf-active="true"] #festiveAtmosphere,
      html[data-lf-active="true"] #toggleFestiveMotionBtn {
        display: none !important;
      }

      @media print {
        .lf-canvas, .lf-garland, .lf-top-ribbon, .lf-lantern, .lf-toast {
          display: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  // =========================================================================
  // 3. BỘ VẼ HIỆU ỨNG CANVAS 2D (TUYẾT, PHÁO HOA, HOA MAI / ĐÀO)
  // =========================================================================
  function createEngine(canvas, getThemeMode) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let activeTheme = null;
    let rafId = null;
    let lastTime = 0;
    let particles = [];
    let rockets = [];
    let sparks = [];
    let bursts = [];
    let fireworkTimer = 0;

    function rand(min, max) {
      return min + Math.random() * (max - min);
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function spawnSnowFlake(randomY) {
      const roll = Math.random();
      const kind = isSacred
        ? (roll < 0.34 ? 'star' : roll < 0.58 ? 'crystal' : 'dot')
        : (roll < 0.16 ? 'star' : roll < 0.44 ? 'crystal' : 'dot');
      return {
        kind,
        x: rand(0, width),
        y: randomY ? rand(-20, height) : rand(-36, -8),
        r: kind === 'crystal' ? rand(3.5, 6.2) : kind === 'star' ? rand(2.5, 4.6) : rand(1.4, 3.8),
        vy: isSacred ? rand(18, 42) : rand(24, 62),
        vx: rand(-10, 10),
        swayAmp: rand(12, 34),
        swayFreq: rand(0.4, 1.15),
        phase: rand(0, PI * 2),
        rot: rand(0, PI * 2),
        vRot: rand(-0.65, 0.65),
        alpha: isSacred ? rand(0.32, 0.72) : rand(0.42, 0.9),
      };
    }

    function spawnBlossom(randomY) {
      const roll = Math.random();
      const kind = roll < 0.5 ? 'mai' : roll < 0.84 ? 'dao' : 'petal';
      return {
        kind,
        x: rand(0, width),
        y: randomY ? rand(-20, height) : rand(-42, -10),
        r: kind === 'petal' ? rand(2.5, 4.2) : rand(5.2, 8.8),
        vy: isSacred ? rand(18, 36) : rand(26, 56),
        vx: rand(-8, 18),
        swayAmp: rand(18, 44),
        swayFreq: rand(0.55, 1.3),
        phase: rand(0, PI * 2),
        rot: rand(0, PI * 2),
        vRot: rand(-1.2, 1.2),
        flip: rand(0, PI * 2),
        vFlip: rand(0.8, 2.2),
        alpha: isSacred ? rand(0.46, 0.76) : rand(0.68, 0.95),
      };
    }

    function spawnGoldSpeck(randomY) {
      return {
        kind: 'speck',
        x: rand(0, width),
        y: randomY ? rand(0, height) : rand(-20, -4),
        r: rand(1.3, 2.9),
        vy: rand(18, 40),
        vx: rand(-10, 10),
        swayAmp: rand(8, 24),
        swayFreq: rand(0.5, 1.2),
        phase: rand(0, PI * 2),
        rot: rand(0, PI * 2),
        vRot: rand(-1.4, 1.4),
        alpha: rand(0.35, 0.82),
      };
    }

    function pickFireworkPalette(dark) {
      if (isSacred) {
        return dark
          ? ['#fde68a', '#fef3c7', '#f59e0b', '#e2e8f0']
          : ['#b45309', '#d97706', '#92400e', '#ca8a04'];
      }
      const sets = dark
        ? [
            ['#fde047', '#fef08a', '#f59e0b'],
            ['#7dd3fc', '#e0f2fe', '#38bdf8'],
            ['#fb7185', '#fecdd3', '#fde047'],
            ['#6ee7b7', '#a7f3d0', '#fef08a'],
            ['#c4b5fd', '#f5d0fe', '#fde68a'],
          ]
        : [
            ['#b45309', '#d97706', '#dc2626'],
            ['#1d4ed8', '#0284c7', '#d97706'],
            ['#be123c', '#e11d48', '#b45309'],
            ['#047857', '#0f766e', '#ca8a04'],
            ['#6d28d9', '#be123c', '#d97706'],
          ];
      return sets[INT(Math.random() * sets.length)];
    }

    function launchRocket() {
      const dark = getThemeMode();
      const palette = pickFireworkPalette(dark);
      rockets.push({
        x: rand(width * 0.14, width * 0.86),
        y: height + 10,
        vx: rand(-34, 34),
        vy: -rand(height * 0.56, height * 0.78),
        targetY: rand(height * 0.16, height * 0.44),
        color: palette[0],
        palette,
        trail: [],
      });
    }

    function burstRocket(r) {
      const count = isSacred ? INT(rand(18, 24)) : INT(rand(32, 46));
      const speedBase = isSacred ? rand(65, 125) : rand(95, 195);
      const isDoubleRing = !isSacred && Math.random() < 0.45;
      bursts.push({ x: r.x, y: r.y, life: 1, color: r.palette[0], r: isSacred ? 26 : 42 });

      for (let i = 0; i < count; i += 1) {
        const angle = (PI * 2 * i) / count + rand(-0.06, 0.06);
        const spd = speedBase * rand(0.7, 1.08);
        sparks.push({
          x: r.x,
          y: r.y,
          px: r.x,
          py: r.y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd,
          life: 1,
          decay: rand(0.5, 0.85),
          size: isSacred ? rand(1.8, 2.8) : rand(2.1, 3.4),
          color: r.palette[i % r.palette.length],
        });
      }

      if (isDoubleRing) {
        const inner = INT(count * 0.55);
        for (let i = 0; i < inner; i += 1) {
          const angle = (PI * 2 * i) / inner;
          const spd = speedBase * 0.5;
          sparks.push({
            x: r.x,
            y: r.y,
            px: r.x,
            py: r.y,
            vx: Math.cos(angle) * spd,
            vy: Math.sin(angle) * spd,
            life: 1,
            decay: rand(0.68, 1.05),
            size: rand(1.7, 2.6),
            color: r.palette[1] || r.color,
          });
        }
      }
    }

    function initParticles() {
      particles = [];
      rockets = [];
      sparks = [];
      bursts = [];
      fireworkTimer = 0.08;

      const scale = Math.min(1.25, Math.max(0.55, width / 1280));
      const calm = isSacred ? 0.55 : 1;

      if (activeTheme === 'christmas') {
        const count = Math.round(58 * scale * calm);
        for (let i = 0; i < count; i += 1) particles.push(spawnSnowFlake(true));
      } else if (activeTheme === 'tet') {
        const count = Math.round(40 * scale * calm);
        for (let i = 0; i < count; i += 1) particles.push(spawnBlossom(true));
      } else if (activeTheme === 'newyear') {
        const count = Math.round(22 * scale * calm);
        for (let i = 0; i < count; i += 1) particles.push(spawnGoldSpeck(true));
        burstRocket({
          x: width * (isSacred ? 0.5 : 0.32),
          y: height * 0.28,
          palette: pickFireworkPalette(getThemeMode()),
          color: getThemeMode() ? '#fde047' : '#d97706',
        });
        if (!isSacred) {
          burstRocket({
            x: width * 0.72,
            y: height * 0.24,
            palette: pickFireworkPalette(getThemeMode()),
            color: getThemeMode() ? '#38bdf8' : '#be123c',
          });
        }
      }
    }

    function drawSnowCrystal(x, y, r, rot, color, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.15;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.moveTo(-r, 0);
        ctx.lineTo(r, 0);
        ctx.stroke();
        const b = r * 0.42;
        ctx.beginPath();
        ctx.moveTo(r * 0.56, 0);
        ctx.lineTo(r * 0.56 + b * 0.45, b * 0.45);
        ctx.moveTo(r * 0.56, 0);
        ctx.lineTo(r * 0.56 + b * 0.45, -b * 0.45);
        ctx.moveTo(-r * 0.56, 0);
        ctx.lineTo(-r * 0.56 - b * 0.45, b * 0.45);
        ctx.moveTo(-r * 0.56, 0);
        ctx.lineTo(-r * 0.56 - b * 0.45, -b * 0.45);
        ctx.stroke();
        ctx.rotate(PI / 3);
      }
      ctx.restore();
    }

    function drawFourPointStar(x, y, r, rot, color, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const rad = i % 2 === 0 ? r : r * 0.34;
        const a = (i * PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function drawBlossom(p) {
      const flipScale = 0.45 + 0.55 * Math.abs(Math.cos(p.flip));
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(flipScale, 1);
      ctx.globalAlpha = p.alpha;

      if (p.kind === 'petal') {
        ctx.fillStyle = Math.sin(p.phase) > 0 ? '#fde047' : '#fb7185';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * 1.15, p.r * 0.62, 0, 0, PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      const petalColor = p.kind === 'mai' ? '#facc15' : '#fda4af';
      const petalStroke = p.kind === 'mai' ? '#ca8a04' : '#e11d48';
      const centerColor = p.kind === 'mai' ? '#b45309' : '#be123c';

      ctx.fillStyle = petalColor;
      ctx.strokeStyle = petalStroke;
      ctx.lineWidth = 0.55;
      for (let i = 0; i < 5; i += 1) {
        ctx.save();
        ctx.rotate((i * PI * 2) / 5);
        ctx.beginPath();
        ctx.ellipse(0, -p.r * 0.62, p.r * 0.42, p.r * 0.58, 0, 0, PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = centerColor;
      ctx.beginPath();
      ctx.arc(0, 0, p.r * 0.2, 0, PI * 2);
      ctx.fill();
      ctx.restore();
    }

    function drawFrame(rawDt, nowSec) {
      const speedFactor = prefersReducedMotion() ? 0.42 : 1;
      const dt = rawDt * speedFactor;
      const dark = getThemeMode();
      ctx.clearRect(0, 0, width, height);

      if (activeTheme === 'christmas') {
        const snowCol = dark ? '#f1f5f9' : '#94a3b8';
        const flakeCol = dark ? '#e0f2fe' : '#64748b';
        const starCol = dark ? '#fde68a' : '#d97706';
        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          p.y += p.vy * dt;
          p.x += (p.vx + Math.sin(nowSec * p.swayFreq + p.phase) * p.swayAmp) * dt;
          p.rot += p.vRot * dt;
          if (p.y > height + 24) {
            particles[i] = spawnSnowFlake(false);
            continue;
          }
          if (p.x < -30) p.x = width + 20;
          if (p.x > width + 30) p.x = -20;

          if (p.kind === 'dot') {
            ctx.save();
            ctx.globalAlpha = dark ? p.alpha : p.alpha * 0.58;
            ctx.fillStyle = snowCol;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, PI * 2);
            ctx.fill();
            ctx.restore();
          } else if (p.kind === 'crystal') {
            drawSnowCrystal(p.x, p.y, p.r, p.rot, flakeCol, dark ? p.alpha * 0.85 : p.alpha * 0.52);
          } else {
            drawFourPointStar(p.x, p.y, p.r, p.rot, starCol, dark ? p.alpha : p.alpha * 0.68);
          }
        }
      } else if (activeTheme === 'tet') {
        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          p.y += p.vy * dt;
          p.x += (p.vx + Math.sin(nowSec * p.swayFreq + p.phase) * p.swayAmp) * dt;
          p.rot += p.vRot * dt;
          p.flip += p.vFlip * dt;
          if (p.y > height + 30) {
            particles[i] = spawnBlossom(false);
            continue;
          }
          if (p.x < -35) p.x = width + 25;
          if (p.x > width + 35) p.x = -25;
          drawBlossom(p);
        }
      } else if (activeTheme === 'newyear') {
        const speckCol = dark ? '#fde68a' : '#ca8a04';
        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          p.y += p.vy * dt;
          p.x += (p.vx + Math.sin(nowSec * p.swayFreq + p.phase) * p.swayAmp) * dt;
          p.rot += p.vRot * dt;
          if (p.y > height + 20) {
            particles[i] = spawnGoldSpeck(false);
            continue;
          }
          drawFourPointStar(p.x, p.y, p.r * 1.15, p.rot, speckCol, dark ? p.alpha * 0.62 : p.alpha * 0.42);
        }

        fireworkTimer -= dt;
        if (fireworkTimer <= 0 && rockets.length < (isSacred ? 1 : 3)) {
          launchRocket();
          fireworkTimer = isSacred ? rand(2.6, 4.2) : rand(1.1, 2.2);
        }

        for (let i = bursts.length - 1; i >= 0; i -= 1) {
          const b = bursts[i];
          b.life -= dt * 2.2;
          if (b.life <= 0) {
            bursts.splice(i, 1);
            continue;
          }
          ctx.save();
          const rad = b.r * (1.25 - b.life * 0.4);
          const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, rad);
          grad.addColorStop(0, b.color);
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.globalAlpha = Math.max(0, b.life * (dark ? 0.42 : 0.28));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(b.x, b.y, rad, 0, PI * 2);
          ctx.fill();
          ctx.restore();
        }

        for (let i = rockets.length - 1; i >= 0; i -= 1) {
          const r = rockets[i];
          r.trail.push({ x: r.x, y: r.y });
          if (r.trail.length > 10) r.trail.shift();
          r.x += r.vx * dt;
          r.y += r.vy * dt;
          r.vy += 120 * dt;

          if (r.trail.length > 1) {
            ctx.save();
            ctx.strokeStyle = r.color;
            ctx.lineCap = 'round';
            for (let t = 1; t < r.trail.length; t += 1) {
              ctx.globalAlpha = (t / r.trail.length) * (dark ? 0.85 : 0.72);
              ctx.lineWidth = 1.4 + (t / r.trail.length) * 1.8;
              ctx.beginPath();
              ctx.moveTo(r.trail[t - 1].x, r.trail[t - 1].y);
              ctx.lineTo(r.trail[t].x, r.trail[t].y);
              ctx.stroke();
            }
            ctx.restore();
          }
          if (r.y <= r.targetY || r.vy >= -40) {
            burstRocket(r);
            rockets.splice(i, 1);
          }
        }

        for (let i = sparks.length - 1; i >= 0; i -= 1) {
          const s = sparks[i];
          s.px = s.x;
          s.py = s.y;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.vx *= Math.pow(0.32, dt);
          s.vy *= Math.pow(0.32, dt);
          s.vy += (isSacred ? 24 : 58) * dt;
          s.life -= s.decay * dt;
          if (s.life <= 0) {
            sparks.splice(i, 1);
            continue;
          }
          const alpha = Math.max(0, s.life * (dark ? 0.95 : 0.88));
          const tailDx = (s.x - s.px) * 3.8;
          const tailDy = (s.y - s.py) * 3.8;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = s.color;
          ctx.lineWidth = s.size * (0.45 + 0.55 * s.life);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(s.x - tailDx, s.y - tailDy);
          ctx.lineTo(s.x, s.y);
          ctx.stroke();
          ctx.fillStyle = dark ? '#ffffff' : s.color;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.size * 0.42 * s.life, 0, PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    function loop(ts) {
      if (document.hidden || !activeTheme) {
        rafId = null;
        return;
      }
      if (!lastTime) lastTime = ts;
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTime) / 1000));
      lastTime = ts;
      drawFrame(dt, ts / 1000);
      rafId = requestAnimationFrame(loop);
    }

    function start() {
      if (document.hidden || !activeTheme) return;
      if (!rafId) {
        lastTime = 0;
        rafId = requestAnimationFrame(loop);
      }
    }

    function stop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    return {
      setTheme(theme) {
        activeTheme = theme;
        resize();
        initParticles();
        drawFrame(0.016, 0);
        start();
      },
      handleResize() {
        resize();
        if (activeTheme) drawFrame(0.016, performance.now() / 1000);
      },
      handleVisibility() {
        if (document.hidden) stop();
        else if (activeTheme) start();
      },
      destroy() {
        stop();
        ctx.clearRect(0, 0, width, height);
      },
    };
  }

  // =========================================================================
  // 4. DỰNG DÂY ĐÈN / LỒNG ĐÈN / TOAST LỜI CHÚC
  // =========================================================================
  function createLanternSvg(side) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 36 64');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('lf-lantern', side === 'left' ? 'lf-left' : 'lf-right');

    const el = (tag, attrs) => {
      const node = document.createElementNS(svgNS, tag);
      Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
      return node;
    };

    svg.appendChild(el('line', { x1: 18, y1: 0, x2: 18, y2: 12, stroke: '#b45309', 'stroke-width': 2 }));
    svg.appendChild(el('rect', { x: 11, y: 11, width: 14, height: 4, rx: 1.5, fill: '#f59e0b', stroke: '#92400e', 'stroke-width': 1 }));
    svg.appendChild(el('ellipse', { cx: 18, cy: 29, rx: 13, ry: 15, fill: isSacred ? '#b45309' : '#dc2626', stroke: '#facc15', 'stroke-width': 1.4 }));
    svg.appendChild(el('ellipse', { cx: 18, cy: 29, rx: 6, ry: 14.5, fill: 'none', stroke: '#fde047', 'stroke-width': 0.9, opacity: 0.72 }));
    svg.appendChild(el('rect', { x: 11, y: 42.5, width: 14, height: 4, rx: 1.5, fill: '#f59e0b', stroke: '#92400e', 'stroke-width': 1 }));
    svg.appendChild(el('line', { x1: 18, y1: 46.5, x2: 18, y2: 60, stroke: '#eab308', 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
    svg.appendChild(el('circle', { cx: 18, cy: 49, r: 2.2, fill: '#facc15' }));
    return svg;
  }

  function buildTopDecor(theme) {
    const frag = document.createDocumentFragment();
    if (theme === 'christmas') {
      const garland = document.createElement('div');
      garland.className = 'lf-garland' + (isSacred ? ' lf-sacred' : '');
      garland.setAttribute('aria-hidden', 'true');
      const palette = isSacred
        ? ['#f6d37b', '#fff3c4', '#eab308', '#fde68a']
        : ['#ef4444', '#facc15', '#22c55e', '#60a5fa', '#fb923c', '#f8fafc'];
      const bulbCount = Math.max(10, Math.min(24, Math.floor(window.innerWidth / 64)));
      for (let i = 0; i < bulbCount; i += 1) {
        const b = document.createElement('span');
        b.className = 'lf-bulb';
        b.style.setProperty('--lf-c', palette[i % palette.length]);
        b.style.setProperty('--lf-dur', `${(3.2 + (i % 5) * 0.65).toFixed(2)}s`);
        b.style.setProperty('--lf-del', `-${((i * 0.55) % 4).toFixed(2)}s`);
        garland.appendChild(b);
      }
      frag.appendChild(garland);
    } else if (theme === 'newyear') {
      const ribbon = document.createElement('div');
      ribbon.className = 'lf-top-ribbon lf-ny' + (isSacred ? ' lf-sacred' : '');
      ribbon.setAttribute('aria-hidden', 'true');
      frag.appendChild(ribbon);
    } else if (theme === 'tet') {
      const ribbon = document.createElement('div');
      ribbon.className = 'lf-top-ribbon lf-tet';
      ribbon.setAttribute('aria-hidden', 'true');
      frag.appendChild(ribbon);
      frag.appendChild(createLanternSvg('left'));
      frag.appendChild(createLanternSvg('right'));
    }
    return frag;
  }

  function updateLayoutOffsets() {
    const bottomNav = document.querySelector('.phiquiz-bottom-nav, .mobile-bottom-nav');
    let bottomPx = 16;
    if (bottomNav) {
      const style = getComputedStyle(bottomNav);
      if (style.display !== 'none' && style.visibility !== 'hidden') {
        const rect = bottomNav.getBoundingClientRect();
        if (rect.height > 20 && rect.bottom >= window.innerHeight - 24) {
          bottomPx = Math.ceil(rect.height) + 12;
        }
      }
    }
    document.documentElement.style.setProperty('--lf-bottom', `calc(max(${bottomPx}px, env(safe-area-inset-bottom, 0px)))`);

    const sidebar = document.querySelector('aside.phiquiz-sidebar, .phiquiz-sidebar');
    let leftPx = 14;
    if (sidebar) {
      const sStyle = getComputedStyle(sidebar);
      if (sStyle.display !== 'none' && sStyle.visibility !== 'hidden') {
        const sRect = sidebar.getBoundingClientRect();
        if (sRect.width > 20 && sRect.left <= 8) {
          leftPx = Math.ceil(sRect.right) + 12;
        }
      }
    }
    document.documentElement.style.setProperty('--lf-lantern-left', `${leftPx}px`);

    let lanternTopPx = 4;
    const header = document.querySelector('header.phiquiz-topbar, .phiquiz-topbar, header.app-header, header');
    if (header) {
      const hStyle = getComputedStyle(header);
      const isSticky = hStyle.position === 'fixed' || hStyle.position === 'sticky';
      const hRect = header.getBoundingClientRect();
      if (isSticky && hRect.top <= 16 && hRect.height >= 36 && hRect.height <= 120) {
        lanternTopPx = Math.ceil(hRect.bottom) + 2;
      }
    }
    document.documentElement.style.setProperty('--lf-lantern-top', `${lanternTopPx}px`);
  }

  // =========================================================================
  // 5. KHỞI TẠO & TỰ ĐỘNG BẬT / TẮT THEO NGÀY GIỜ VIỆT NAM (UTC+7)
  // =========================================================================
  let currentSeason = null;
  let topDecorEl = null;
  let canvasEl = null;
  let toastEl = null;
  let toastTimer = null;
  let engine = null;
  let dayTimer = null;
  let lastDayKey = '';
  let themeObserver = null;

  function getDayKey(solar) {
    return `${solar.year}-${String(solar.month).padStart(2, '0')}-${String(solar.day).padStart(2, '0')}`;
  }

  function applyColorModeClass() {
    if (toastEl) toastEl.classList.toggle('lf-dark', isDarkTheme());
  }

  function showToast(text) {
    if (!currentSeason) return;
    const todayKey = `${currentSeason.solar.year}-${currentSeason.solar.month}-${currentSeason.solar.day}-${currentSeason.theme}`;
    try {
      if (localStorage.getItem(TOAST_KEY) === todayKey) return;
      localStorage.setItem(TOAST_KEY, todayKey);
    } catch (_) {}

    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'lf-toast' + (isSacred ? ' lf-sacred' : '');
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }
    applyColorModeClass();
    toastEl.textContent = text;
    if (toastTimer) clearTimeout(toastTimer);
    void toastEl.offsetWidth;
    toastEl.classList.add('lf-show');
    toastTimer = setTimeout(() => {
      if (toastEl) toastEl.classList.remove('lf-show');
    }, 4500);
  }

  function emitFestiveState() {
    const state = {
      theme: currentSeason ? currentSeason.theme : null,
      active: Boolean(currentSeason),
      paused: false,
      isSnowActive: Boolean(currentSeason && currentSeason.theme === 'christmas'),
      year: currentSeason ? currentSeason.year : null,
    };
    window.__lateraniFestiveState = state;
    try {
      window.dispatchEvent(new CustomEvent('laterani:festive-change', { detail: state }));
    } catch (_) {}
  }

  function teardownVisuals() {
    if (engine) {
      engine.destroy();
      engine = null;
    }
    if (canvasEl) { canvasEl.remove(); canvasEl = null; }
    if (topDecorEl) { topDecorEl.remove(); topDecorEl = null; }
    if (toastEl) { toastEl.remove(); toastEl = null; }
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  }

  function renderSeason(season) {
    teardownVisuals();
    currentSeason = season;
    document.documentElement.dataset.lfActive = season ? 'true' : 'false';
    if (!season) {
      emitFestiveState();
      return;
    }

    injectStyles();

    topDecorEl = document.createElement('div');
    topDecorEl.appendChild(buildTopDecor(season.theme));
    document.body.appendChild(topDecorEl);

    canvasEl = document.createElement('canvas');
    canvasEl.className = 'lf-canvas';
    canvasEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvasEl);

    updateLayoutOffsets();

    engine = createEngine(canvasEl, isDarkTheme);
    if (engine) {
      engine.setTheme(season.theme);
    }

    showToast(getSeasonWish(season));
    emitFestiveState();
  }

  function checkDayRollover() {
    const today = getVietnamToday();
    const key = getDayKey(today);
    if (key === lastDayKey) return;
    lastDayKey = key;
    const nextSeason = detectActiveSeason();
    const prevId = currentSeason ? `${currentSeason.theme}-${currentSeason.year}-${currentSeason.isPreview}` : 'none';
    const nextId = nextSeason ? `${nextSeason.theme}-${nextSeason.year}-${nextSeason.isPreview}` : 'none';
    if (prevId !== nextId) {
      renderSeason(nextSeason);
    }
  }

  function scheduleNextVietnamMidnightCheck() {
    if (dayTimer) clearTimeout(dayTimer);
    const nowMs = Date.now();
    const vnOffsetMs = 7 * 3600 * 1000;
    const vnNowMs = nowMs + vnOffsetMs;
    const dayMs = 86400 * 1000;
    const nextMidnightVnMs = (Math.floor(vnNowMs / dayMs) + 1) * dayMs + 5000;
    const delayMs = Math.max(10000, Math.min(dayMs + 10000, nextMidnightVnMs - vnNowMs));
    dayTimer = setTimeout(() => {
      checkDayRollover();
      scheduleNextVietnamMidnightCheck();
    }, delayMs);
  }

  function init() {
    // Dọn trạng thái ẩn/tạm dừng cũ để hiệu ứng luôn tự chạy đúng lịch
    try { localStorage.removeItem(LEGACY_PREF_KEY); } catch (_) {}

    lastDayKey = getDayKey(getVietnamToday());
    renderSeason(detectActiveSeason());
    scheduleNextVietnamMidnightCheck();

    window.addEventListener('resize', () => {
      if (engine) engine.handleResize();
      updateLayoutOffsets();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        checkDayRollover();
        scheduleNextVietnamMidnightCheck();
      }
      if (engine) engine.handleVisibility();
    });

    if (typeof MutationObserver !== 'undefined') {
      themeObserver = new MutationObserver(() => {
        applyColorModeClass();
      });
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
      if (document.body) {
        themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      }
      const csMetaObs = document.querySelector('meta[name="color-scheme"]');
      if (csMetaObs) {
        themeObserver.observe(csMetaObs, { attributes: true, attributeFilter: ['content'] });
      }
    }
  }

  window.lateraniFestive = {
    getSeason: () => currentSeason,
    getState: () => window.__lateraniFestiveState || { theme: null, active: false, paused: false, isSnowActive: false, year: null },
    computeAutoSeason,
    checkDayRollover,
    solarToLunarVN,
    getCanChi,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
