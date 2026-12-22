import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDailyArticleHtml } from '../utils/loichua-parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const OUT_DIR = path.join(DATA_DIR, 'loichua');
const CAL_2027_PATH = path.join(DATA_DIR, 'calendar-2027.json');
const CAL_2026_12_PATH = path.join(DATA_DIR, 'calendar-2026-12.json');

fs.mkdirSync(OUT_DIR, { recursive: true });

// 1. Exact December 2026 Catholic Liturgical Calendar (Vietnam, Advent Year B -> Christmas 2026)
// Exact Vietnamese Lunar dates verified via Asia/Ho_Chi_Minh lunar calendar (01/11 = 09/12, 15/11 = 23/12)
const DEC_2026_META = [
  { day: 1,  feast: 'Thứ Ba Tuần I Mùa Vọng', rank: '', gospel: 'Lc 10,21-24', capFeast: '', capRank: '' },
  { day: 2,  feast: 'Thứ Tư Tuần I Mùa Vọng', rank: '', gospel: 'Mt 15,29-37', capFeast: '', capRank: '' },
  { day: 3,  feast: 'Thánh Phanxicô Xaviê, LM', rank: 'Lễ nhớ buộc', gospel: 'Mc 16,15-20', capFeast: '', capRank: '' },
  { day: 4,  feast: 'Thánh Gioan Đamascênô, LM, tiến sĩ', rank: 'Lễ nhớ', gospel: 'Mt 9,27-31', capFeast: '', capRank: '' },
  { day: 5,  feast: 'Thứ Bảy Tuần I Mùa Vọng', rank: '', gospel: 'Mt 9,35-10,1.6-8', capFeast: '', capRank: '' },
  { day: 6,  feast: 'CHÚA NHẬT II MÙA VỌNG B (Tv II)', rank: 'Chúa nhật', gospel: 'Mc 1,1-8', capFeast: '', capRank: '' },
  { day: 7,  feast: 'Thánh Ambrôsiô, GM, tiến sĩ', rank: 'Lễ nhớ buộc', gospel: 'Lc 5,17-26', capFeast: '', capRank: '' },
  { day: 8,  feast: 'ĐỨC MẸ VÔ NHIỄM NGUYÊN TỘI', rank: 'Lễ trọng', gospel: 'Lc 1,26-38', capFeast: '', capRank: '' },
  { day: 9,  feast: 'CUNG HIẾN VƯƠNG CUNG THÁNH ĐƯỜNG ĐỨC BÀ SÀI GÒN', rank: 'Lễ kính', gospel: 'Ga 4,19-24', capFeast: '', capRank: '' },
  { day: 10, feast: 'Đức Mẹ Lôrêtô', rank: 'Lễ nhớ', gospel: 'Mt 11,11-15', capFeast: '', capRank: '' },
  { day: 11, feast: 'Thánh Đamasô I, Giáo hoàng', rank: 'Lễ nhớ', gospel: 'Mt 11,16-19', capFeast: '', capRank: '' },
  { day: 12, feast: 'Đức Mẹ Guađalupê', rank: 'Lễ nhớ', gospel: 'Mt 17,10-13', capFeast: '', capRank: '' },
  { day: 13, feast: 'CHÚA NHẬT III MÙA VỌNG B (Tv III)', rank: 'Chúa nhật', gospel: 'Ga 1,6-8.19-28', capFeast: '', capRank: '' },
  { day: 14, feast: 'Thánh Gioan Thánh Giá, LM, tiến sĩ', rank: 'Lễ nhớ buộc', gospel: 'Mt 21,23-27', capFeast: '', capRank: '' },
  { day: 15, feast: 'Thứ Ba Tuần III Mùa Vọng', rank: '', gospel: 'Mt 21,28-32', capFeast: '', capRank: '' },
  { day: 16, feast: 'Thứ Tư Tuần III Mùa Vọng', rank: '', gospel: 'Lc 7,19-23', capFeast: '', capRank: '' },
  { day: 17, feast: 'Ngày 17 tháng 12 — Mùa Vọng', rank: '', gospel: 'Mt 1,1-17', capFeast: '', capRank: '' },
  { day: 18, feast: 'Ngày 18 tháng 12 — Mùa Vọng', rank: '', gospel: 'Mt 1,18-24', capFeast: '', capRank: '' },
  { day: 19, feast: 'Ngày 19 tháng 12 — Mùa Vọng', rank: '', gospel: 'Lc 1,5-25', capFeast: '', capRank: '' },
  { day: 20, feast: 'CHÚA NHẬT IV MÙA VỌNG B (Tv IV)', rank: 'Chúa nhật', gospel: 'Lc 1,26-38', capFeast: '', capRank: '' },
  { day: 21, feast: 'Ngày 21 tháng 12 — Mùa Vọng', rank: '', gospel: 'Lc 1,39-45', capFeast: '', capRank: '' },
  { day: 22, feast: 'Ngày 22 tháng 12 — Mùa Vọng', rank: '', gospel: 'Lc 1,46-56', capFeast: '', capRank: '' },
  { day: 23, feast: 'Ngày 23 tháng 12 — Mùa Vọng', rank: '', gospel: 'Lc 1,57-66', capFeast: '', capRank: '' },
  { day: 24, feast: 'Ngày 24 tháng 12 — Vọng Giáng Sinh', rank: '', gospel: 'Lc 1,67-79', capFeast: '', capRank: '' },
  { day: 25, feast: 'CHÚA GIÁNG SINH', rank: 'Lễ trọng', gospel: 'Ga 1,1-18', capFeast: '', capRank: '' },
  { day: 26, feast: 'THÁNH TÊPHANÔ, Tử đạo tiên khởi', rank: 'Lễ kính', gospel: 'Mt 10,17-22', capFeast: '', capRank: '' },
  { day: 27, feast: 'LỄ THÁNH GIA THẤT (Chúa Nhật)', rank: 'Lễ kính', gospel: 'Lc 2,22-40', capFeast: '', capRank: '' },
  { day: 28, feast: 'CÁC THÁNH ANH HÀI, tử đạo', rank: 'Lễ kính', gospel: 'Mt 2,13-18', capFeast: '', capRank: '' },
  { day: 29, feast: 'Thánh Tôma Becket, GM, tử đạo', rank: 'Lễ nhớ', gospel: 'Lc 2,22-35', capFeast: '', capRank: '' },
  { day: 30, feast: 'Ngày thứ 6 trong Tuần Bát Nhật Giáng Sinh', rank: '', gospel: 'Lc 2,36-40', capFeast: '', capRank: '' },
  { day: 31, feast: 'Thánh Silvester I, Giáo hoàng', rank: 'Lễ nhớ', gospel: 'Ga 1,1-18', capFeast: '', capRank: '' },
];

const DOW_VI_FROM_JS = ['Chúa Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const lunarFmt = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'Asia/Ho_Chi_Minh', month: 'numeric', day: 'numeric' });

function buildDec2026Calendar() {
  return DEC_2026_META.map((item) => {
    const dt = new Date(Date.UTC(2026, 11, item.day, 5, 0, 0));
    const dow = DOW_VI_FROM_JS[dt.getUTCDay()];
    const parts = lunarFmt.formatToParts(dt);
    const lm = parts.find((p) => p.type === 'month')?.value.replace(/\D/g, '').padStart(2, '0') || '11';
    const ld = parts.find((p) => p.type === 'day')?.value.replace(/\D/g, '').padStart(2, '0') || '01';
    return {
      iso: `2026-12-${String(item.day).padStart(2, '0')}`,
      year: 2026,
      month: 12,
      day: item.day,
      dow,
      lunar: `${ld}/${lm}`,
      feast: item.feast,
      rank: item.rank,
      gospel: item.gospel,
      capFeast: item.capFeast,
      capRank: item.capRank,
    };
  });
}

const DOW_SLUG = {
  'Chúa Nhật': 'chua-nhat',
  'Thứ Hai': 'thu-hai',
  'Thứ Ba': 'thu-ba',
  'Thứ Tư': 'thu-tu',
  'Thứ Năm': 'thu-nam',
  'Thứ Sáu': 'thu-sau',
  'Thứ Bảy': 'thu-bay',
};

function daysBetween(isoA, isoB) {
  return Math.round((new Date(`${isoB}T00:00:00Z`) - new Date(`${isoA}T00:00:00Z`)) / 86400000);
}

// Strict Liturgical Identity Rules for special/fixed dates (ZERO ambiguous Gospel collisions!)
const SPECIAL_RULES = {
  // Dec 2026 exact & upcoming Advent/Christmas Year B
  '2026-12-16': [/thu-tu-tuan-3-mua-vong/i],
  '2026-12-17': [/ngay-17-thang-12|mt-11-17/i],
  '2026-12-18': [/ngay-18-thang-12|1812202.*mt-118-24/i],
  '2026-12-19': [/ngay-19-thang-12|1912202.*lc-15-25|lc-15-25/i],
  '2026-12-20': [/chua-nhat-4-mua-vong-nam-b/i],
  '2026-12-21': [/ngay-21-thang-12|2112202.*lc-139-45/i],
  '2026-12-22': [/ngay-22-thang-12|2212202.*lc-146-56/i],
  '2026-12-23': [/ngay-23-thang-12|2312202.*lc-157-66/i],
  '2026-12-24': [/ngay-24-thang-12|2412202.*lc-167-79/i],
  '2026-12-25': [/2512202.*chua-giang-sinh|2512202/i],
  '2026-12-26': [/2612202.*tephano|thanh-tephano|mt-1017-22/i],
  '2026-12-27': [/le-thanh-gia-nam-b/i, /thanh-gia.*lc-222/i],
  '2026-12-28': [/2812202.*anh-hai|cac-thanh-anh-hai|ngay-28-thang-12/i],
  '2026-12-29': [/ngay-29-thang-12|2912202.*lc-222/i],
  '2026-12-30': [/30-thang-12|3012202/i],
  '2026-12-31': [/ngay-31-thang-12|3112202/i],

  // 2027 Fixed Feasts, Solemnities & Movable Anchors
  '2027-01-01': [/thanh-maria-me-thien-chua|ngay-1-thang-1/i],
  '2027-01-02': [/basilio/i],
  '2027-01-03': [/chua-hien-linh|le-hien-linh/i],
  '2027-01-04': [/thu-hai-sau-le-hien-linh/i],
  '2027-01-05': [/thu-ba-sau-le-hien-linh/i],
  '2027-01-06': [/thu-tu-sau-le-hien-linh/i],
  '2027-01-07': [/thu-nam-sau-le-hien-linh/i],
  '2027-01-08': [/thu-sau-sau-le-hien-linh/i],
  '2027-01-09': [/thu-bay-sau-le-hien-linh/i],
  '2027-01-10': [/chiu-phep-rua.*nam-b/i, /chiu-phep-rua/i],
  '2027-01-25': [/phaolo.*tro-lai/i],
  '2027-01-26': [/ngay-2601-thanh-timotheo/i],
  '2027-01-28': [/thu-nam-tuan-3-thuong-nien-nam-i\b/i, /thu-nam-tuan-3-thuong-nien\b/i],
  '2027-02-02': [/dang-chua.*den-thanh/i],
  '2027-02-06': [/mong-1-tet|mung-1-tet/i],
  '2027-02-07': [/mong-2-tet|mung-2-tet/i],
  '2027-02-08': [/mong-3-tet|mung-3-tet/i],
  '2027-02-10': [/le-tro/i],
  '2027-02-11': [/thu-nam-sau-le-tro/i],
  '2027-02-12': [/thu-sau-sau-le-tro/i],
  '2027-02-13': [/thu-bay-sau-le-tro/i],
  '2027-02-22': [/lap-tong-toa|ngai-toa-thanh-phero/i],
  '2027-03-19': [/1903202.*giuse|thanh-giuse.*ban-tram-nam/i],
  '2027-03-21': [/le-la-nam-b/i, /le-la/i],
  '2027-03-22': [/thu-hai-tuan-thanh/i],
  '2027-03-23': [/thu-ba-tuan-thanh/i],
  '2027-03-24': [/thu-tu-tuan-thanh/i],
  '2027-03-25': [/thu-nam-tuan-thanh/i],
  '2027-03-26': [/thu-sau-tuan-thanh/i],
  '2027-03-27': [/thu-bay-tuan-thanh.*mc-16/i, /thu-bay-tuan-thanh/i],
  '2027-03-28': [/chua-nhat-phuc-sinh/i],
  '2027-03-29': [/thu-hai-tuan-bat-nhat-phuc-sinh/i],
  '2027-03-30': [/thu-ba-tuan-bat-nhat-phuc-sinh/i],
  '2027-03-31': [/thu-tu-tuan-bat-nhat-phuc-sinh/i],
  '2027-04-01': [/thu-nam-tuan-bat-nhat-phuc-sinh/i],
  '2027-04-02': [/thu-sau-tuan-bat-nhat-phuc-sinh/i],
  '2027-04-03': [/thu-bay-tuan-bat-nhat-phuc-sinh/i],
  '2027-04-04': [/chua-nhat-2-phuc-sinh-nam-b/i, /chua-nhat-2-phuc-sinh/i],
  '2027-04-05': [/le-truyen-tin/i],
  '2027-04-25': [/chua-nhat-5-phuc-sinh-nam-b/i],
  '2027-05-03': [/philp*phe.*giacobe|03052025/i],
  '2027-05-09': [/nam-b-mc-1615-20-chua-thang-thien|chua-thang-thien-nam-b|len-troi-nam-b|chua-len-troi.*mc-16/i, /thang-thien|chua-len-troi/i],
  '2027-05-14': [/matthia/i],
  '2027-05-16': [/hien-xuong.*ga-20-19-23/i, /hien-xuong-nam-b|chua-thanh-than-hien-xuong/i],
  '2027-05-17': [/le-duc-trinh-nu-maria-me-hoi-thanh/i, /duc-maria-me-hoi-thanh|thu-hai-tuan-7-thuong-nien-nam-i/i],
  '2027-05-23': [/chua-ba-ngoi-nam-b/i, /chua-ba-ngoi/i],
  '2027-05-30': [/minh-mau-thanh-chua-nam-b|minh-va-mau.*nam-b/i, /minh-mau-thanh-chua/i],
  '2027-05-31': [/duc-maria-di-vieng|duc-me-tham-vieng/i],
  '2027-06-04': [/thanh-tam-chua-giesu-nam-b/i, /thanh-tam-chua-giesu/i],
  '2027-06-05': [/trai-tim.*duc-me|khiet-tam-duc-me/i],
  '2027-06-11': [/thu-sau-tuan-10-thuong-nien-nam-i\b/i, /thu-sau-tuan-10-thuong-nien\b/i],
  '2027-06-24': [/sinh-nhat-thanh-gioan|2406202.*gioan/i],
  '2027-06-29': [/phero-va-thanh-phaolo|phero-va-phaolo/i],
  '2027-07-03': [/thanh-toma/i],
  '2027-07-22': [/maria-madalena|maria-magdalena/i],
  '2027-07-24': [/thu-bay-tuan-16-thuong-nien-nam-i\b/i, /thu-bay-tuan-16-thuong-nien\b/i],
  '2027-07-25': [/chua-nhat-17-thuong-nien-nam-b/i],
  '2027-07-29': [/ngay-2907-thanh-nu-martha-maria-va-ladaro/i],
  '2027-08-06': [/chua-hien-dung/i],
  '2027-08-10': [/laurenso/i],
  '2027-08-15': [/duc-me.*len-troi|duc-me.*ve-troi/i],
  '2027-08-24': [/bar?tolomeo/i],
  '2027-09-08': [/sinh-nhat-duc.*maria|sinh-nhat-duc-me/i],
  '2027-09-14': [/suy-ton-thanh-gia/i],
  '2027-09-15': [/ngay-1509-duc-me-sau-bi/i],
  '2027-09-21': [/thanh-mat-?theu/i],
  '2027-09-29': [/tong-l(a|227)nh-thien-than/i],
  '2027-10-01': [/ngay-0110-thanh-teresa-hai-dong-giesu/i],
  '2027-10-02': [/ngay-0210-cac-thien-than-ban-menh/i],
  '2027-10-04': [/thu-hai-tuan-27-thuong-nien-nam-i\b/i, /04102021/i],
  '2027-10-07': [/le-duc-me-man-coi/i],
  '2027-10-17': [/chua-nhat-29-thuong-nien-nam-b/i],
  '2027-10-18': [/thanh-luca/i],
  '2027-10-24': [/chua-nhat-30-thuong-nien-nam-b/i],
  '2027-10-26': [/thu-ba-tuan-30-thuong-nien-nam-i-.*lc-1318-21/i],
  '2027-10-28': [/simon.*giuda/i],
  '2027-11-01': [/cac-thanh-nam-nu|le-cac-thanh/i],
  '2027-11-02': [/ngay-0211-cau-cho-cac-tin-huu/i],
  '2027-11-09': [/laterano/i],
  '2027-11-21': [/chua-giesu-kito-vua-nam-b|chua-kito-vua-nam-b|chua-nhat-34-thuong-nien-nam-b/i],
  '2027-11-24': [/tu-dao-viet-nam|anre-dung-lac/i],
  '2027-11-30': [/ngay-3011-thanh-anre-tong-do/i],
  '2027-12-03': [/phanxico-xavie/i],
  '2027-12-08': [/vo-nhiem-nguyen-toi/i],
  '2027-12-16': [/thu-nam-tuan-3-mua-vong|lc-724-30/i],
  '2027-12-17': [/ngay-17-thang-12|mt-11-17/i],
  '2027-12-18': [/ngay-18-thang-12|1812202.*mt-118-24/i],
  '2027-12-20': [/ngay-20-thang-12|2012202.*lc-126-38/i],
  '2027-12-21': [/ngay-21-thang-12|2112202.*lc-139-45/i],
  '2027-12-22': [/ngay-22-thang-12|2212202.*lc-146-56/i],
  '2027-12-23': [/ngay-23-thang-12|2312202.*lc-157-66/i],
  '2027-12-24': [/ngay-24-thang-12|2412202.*lc-167-79/i],
  '2027-12-25': [/2512202.*chua-giang-sinh|2512202/i],
  '2027-12-26': [/le-thanh-gia-nam-c/i],
  '2027-12-27': [/ngay-27-thang-12|2712202/i],
  '2027-12-28': [/ngay-28-thang-12|2812202.*anh-hai|cac-thanh-anh-hai/i],
  '2027-12-29': [/ngay-29-thang-12|2912202.*lc-222/i],
  '2027-12-30': [/30-thang-12|3012202/i],
  '2027-12-31': [/ngay-31-thang-12|3112202/i],
};

function getStrictPatterns(d) {
  // 1. Exact date match if loichuahomnay.vn already published that exact YYYY-MM-DD (e.g. 2026-12-01..15!)
  const [yyyy, mm, dd] = d.iso.split('-');
  const exactDatePat = new RegExp(`loi-chua-ngay-${dd}${mm}${yyyy}-`, 'i');

  if (SPECIAL_RULES[d.iso]) return [exactDatePat, ...SPECIAL_RULES[d.iso]];

  const dowSlug = DOW_SLUG[d.dow];
  const isSun = d.dow === 'Chúa Nhật';

  // Ordinary Time Part 1 (2027-01-11 .. 2027-02-09)
  if (d.iso >= '2027-01-11' && d.iso <= '2027-02-09') {
    if (isSun) {
      const sunW = Math.floor(daysBetween('2027-01-17', d.iso) / 7) + 2;
      return [exactDatePat, new RegExp(`chua-nhat-${sunW}-thuong-nien-nam-b\\b`, 'i')];
    }
    const week = Math.floor(daysBetween('2027-01-11', d.iso) / 7) + 1;
    return [
      exactDatePat,
      new RegExp(`${dowSlug}-tuan-${week}-thuong-nien-nam-i\\b`, 'i'),
      new RegExp(`${dowSlug}-tuan-${week}-thuong-nien\\b(?!.*nam-ii)`, 'i'),
    ];
  }

  // Lent Weeks 1..5 (2027-02-14 .. 2027-03-20)
  if (d.iso >= '2027-02-14' && d.iso <= '2027-03-20') {
    const week = Math.floor(daysBetween('2027-02-14', d.iso) / 7) + 1;
    if (isSun) {
      return [
        exactDatePat,
        new RegExp(`chua-nhat-${week}-mua-chay-nam-b\\b`, 'i'),
        new RegExp(`chua-nhat-${week}-mua-chay`, 'i'),
      ];
    }
    return [exactDatePat, new RegExp(`${dowSlug}-tuan-${week}-mua-chay\\b`, 'i')];
  }

  // Easter Weeks 2..7 (2027-04-04 .. 2027-05-15)
  if (d.iso >= '2027-04-04' && d.iso <= '2027-05-15') {
    const week = Math.floor(daysBetween('2027-04-04', d.iso) / 7) + 2;
    if (isSun) {
      return [
        exactDatePat,
        new RegExp(`chua-nhat-${week}-phuc-sinh-nam-b\\b`, 'i'),
        new RegExp(`chua-nhat-${week}-phuc-sinh`, 'i'),
      ];
    }
    return [exactDatePat, new RegExp(`${dowSlug}-tuan-${week}-phuc-sinh\\b`, 'i')];
  }

  // Ordinary Time Part 2 (2027-05-17 .. 2027-11-27)
  if (d.iso >= '2027-05-17' && d.iso <= '2027-11-27') {
    if (isSun) {
      const sunW = Math.floor(daysBetween('2027-06-06', d.iso) / 7) + 10;
      return [exactDatePat, new RegExp(`chua-nhat-${sunW}-thuong-nien-nam-b\\b`, 'i')];
    }
    const week = Math.floor(daysBetween('2027-05-17', d.iso) / 7) + 7;
    return [
      exactDatePat,
      new RegExp(`${dowSlug}-tuan-${week}-thuong-nien-nam-i\\b`, 'i'),
      new RegExp(`${dowSlug}-tuan-${week}-thuong-nien\\b(?!.*nam-ii)`, 'i'),
    ];
  }

  // Advent Weeks 1..4 (2027-11-28 .. 2027-12-19)
  if (d.iso >= '2027-11-28' && d.iso <= '2027-12-19') {
    const week = Math.floor(daysBetween('2027-11-28', d.iso) / 7) + 1;
    if (isSun) {
      return [
        exactDatePat,
        new RegExp(`chua-nhat-${week}-mua-vong-nam-c\\b`, 'i'),
        new RegExp(`chua-nhat-${week}-mua-vong`, 'i'),
      ];
    }
    return [exactDatePat, new RegExp(`${dowSlug}-tuan-${week}-mua-vong\\b`, 'i')];
  }

  return [exactDatePat];
}

async function fetchText(url, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const r = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CapuchinVNCalendarBot/1.0)', 'Accept-Language': 'vi-VN,vi;q=0.9' },
      });
      clearTimeout(timer);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (i < attempts) await new Promise((res) => setTimeout(res, 1200 * i));
    }
  }
  throw lastErr;
}

async function loadSitemapPool() {
  const urls = [];
  for (const sm of ['sitemap-0.xml', 'sitemap-1.xml', 'sitemap-2.xml', 'sitemap-3.xml', 'sitemap-4.xml']) {
    const xml = await fetchText(`https://loichuahomnay.vn/${sm}`);
    for (const m of xml.matchAll(/<loc>(.*?)<\/loc>/g)) {
      const u = m[1].replace(/^http:/, 'https:');
      if (/\/loi-chua-ngay-\d{8}/.test(u)) urls.push(u);
    }
  }
  return Array.from(new Set(urls)).map((url) => {
    const dm = url.match(/loi-chua-ngay-(\d{2})(\d{2})(\d{4})-(.*)$/);
    return {
      url,
      yyyy: dm ? Number(dm[3]) : 0,
      srcIso: dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : '',
    };
  });
}

async function runPool(items, concurrency, worker) {
  let idx = 0;
  let done = 0;
  async function spawn() {
    while (idx < items.length) {
      const i = idx++;
      await worker(items[i]);
      done += 1;
      if (done % 40 === 0 || done === items.length) {
        console.log(`Progress: ${done}/${items.length}`);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, spawn));
}

async function main() {
  const dec2026 = buildDec2026Calendar();
  fs.writeFileSync(CAL_2026_12_PATH, JSON.stringify(dec2026), 'utf8');
  console.log(`Wrote calendar-2026-12.json (${dec2026.length} days).`);

  const cal2027 = JSON.parse(fs.readFileSync(CAL_2027_PATH, 'utf8')).map((d) => ({ ...d, year: 2027 }));
  const allDays = [...dec2026, ...cal2027];

  // Reuse already-downloaded parsed docs by sourceUrl from existing bundles to save time!
  const parsedByUrl = new Map();
  for (const f of fs.readdirSync(OUT_DIR)) {
    if (!/^\d{4}-\d{2}\.json$/.test(f)) continue;
    try {
      const b = JSON.parse(fs.readFileSync(path.join(OUT_DIR, f), 'utf8'));
      for (const doc of Object.values(b)) {
        if (doc?.parserVersion === 3 && doc?.sourceUrl && (doc.gospel || doc.readings?.length)) {
          parsedByUrl.set(doc.sourceUrl, doc);
        }
      }
    } catch {}
  }
  console.log(`Reusing ${parsedByUrl.size} clean already-fetched articles from local cache.`);

  const pool = await loadSitemapPool();
  console.log(`Loaded ${pool.length} unique URLs from sitemap-0..4.`);

  const assignments = [];
  const missing = [];
  for (const d of allDays) {
    const pats = getStrictPatterns(d);
    let found = null;
    for (const pat of pats) {
      const cands = pool.filter((p) => pat.test(p.url)).sort((a, b) => b.yyyy - a.yyyy);
      if (cands.length) {
        found = cands[0];
        break;
      }
    }
    if (!found) {
      missing.push(d.iso);
      console.error(`MISSING MATCH: ${d.iso} (${d.dow} | ${d.feast} | ${d.gospel})`);
    } else {
      assignments.push({ day: d, source: found });
    }
  }
  console.log(`Strictly matched: ${assignments.length}/${allDays.length} (missing: ${missing.length})`);
  if (missing.length > 0) process.exit(1);

  const toFetch = Array.from(new Set(assignments.map((a) => a.source.url))).filter((u) => !parsedByUrl.has(u));
  console.log(`Need to fetch ${toFetch.length} newly matched articles...`);

  await runPool(toFetch, 14, async (url) => {
    try {
      const html = await fetchText(url);
      const dm = url.match(/loi-chua-ngay-(\d{2})(\d{2})(\d{4})/);
      const srcIso = dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : '';
      const doc = parseDailyArticleHtml(html, { dateIso: srcIso, sourceUrl: url });
      parsedByUrl.set(url, { ...doc, sourceDateIso: srcIso });
    } catch (err) {
      console.error(`Fetch failed ${url}: ${err.message}`);
    }
  });

  // Group into monthly bundles: 2026-12.json and 2027-01.json .. 2027-12.json
  const byMonth = new Map();
  let populated = 0;
  for (const { day, source } of assignments) {
    const doc = parsedByUrl.get(source.url);
    if (!doc) continue;
    const monthKey = day.iso.slice(0, 7);
    if (!byMonth.has(monthKey)) byMonth.set(monthKey, {});
    byMonth.get(monthKey)[day.iso] = {
      parserVersion: 3,
      dateIso: day.iso,
      title: day.feast
        ? `${day.feast}${day.gospel ? ` (${day.gospel})` : ''}`
        : doc.shortTitle || doc.title,
      shortTitle: doc.shortTitle || doc.title,
      sourceUrl: source.url,
      sourceDateIso: source.srcIso,
      sourceName: 'loichuahomnay.vn',
      isExactYear: source.srcIso === day.iso,
      leadQuote: doc.leadQuote || '',
      readings: doc.readings || [],
      gospel: doc.gospel || null,
      reflections: doc.reflections || [],
    };
    populated += 1;
  }

  for (const [monthKey, obj] of Array.from(byMonth.entries()).sort()) {
    const outPath = path.join(OUT_DIR, `${monthKey}.json`);
    const txt = JSON.stringify(obj);
    fs.writeFileSync(outPath, txt, 'utf8');
    console.log(`Wrote ${monthKey}.json: ${Object.keys(obj).length} days (${(Buffer.byteLength(txt) / 1024).toFixed(1)} KB)`);
  }
  console.log(`ALL DONE! Populated ${populated}/${allDays.length} days across ${byMonth.size} monthly bundles.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
