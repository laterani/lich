import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { solarToLunarVN } from '../utils/vn-lunar.js';
import { parseDailyArticleHtml } from '../utils/loichua-parser.js';
import { applyAnnualCapuchinFeast } from '../data/capuchin-feasts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const OUT_DIR = path.join(DATA_DIR, 'loichua');
fs.mkdirSync(OUT_DIR, { recursive: true });

const TARGET_YEARS = [2028, 2029, 2030];
const DRY_RUN = process.argv.includes('--dry-run');
const SITEMAP_CACHE_PATH = process.argv.find((a) => a.startsWith('--sitemap-cache='))?.split('=')[1] || '';

const DOW_VI = ['Chúa Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const DOW_SLUG = {
  'Chúa Nhật': 'chua-nhat',
  'Thứ Hai': 'thu-hai',
  'Thứ Ba': 'thu-ba',
  'Thứ Tư': 'thu-tu',
  'Thứ Năm': 'thu-nam',
  'Thứ Sáu': 'thu-sau',
  'Thứ Bảy': 'thu-bay',
};
const ROMAN_NUM = [
  '', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X',
  'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX',
  'XXI', 'XXII', 'XXIII', 'XXIV', 'XXV', 'XXVI', 'XXVII', 'XXVIII', 'XXIX', 'XXX',
  'XXXI', 'XXXII', 'XXXIII', 'XXXIV',
];
const CAN_CHI_YEAR = {
  2027: 'ĐINH MÙI',
  2028: 'MẬU THÂN',
  2029: 'KỶ DẬU',
  2030: 'CANH TUẤT',
  2031: 'TÂN HỢI',
};

function toIsoUtc(d) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
function makeUtc(y, m, d) {
  return new Date(Date.UTC(y, m - 1, d));
}
function addDaysIso(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number);
  return toIsoUtc(new Date(Date.UTC(y, m - 1, d + delta)));
}
function daysBetween(isoA, isoB) {
  return Math.round((new Date(`${isoB}T00:00:00Z`) - new Date(`${isoA}T00:00:00Z`)) / 86400000);
}
function dowOfIso(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return makeUtc(y, m, d).getUTCDay(); // 0=Sun..6=Sat
}

// Anonymous Gregorian algorithm for Easter Sunday
function computeEasterIso(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function computeAdvent1Iso(year) {
  const dec25Dow = dowOfIso(`${year}-12-25`); // 0=Sun..6=Sat
  const offset = (dec25Dow === 0 ? 7 : dec25Dow) + 21;
  return addDaysIso(`${year}-12-25`, -offset);
}

function computeEpiphanyIsoVN(year) {
  // Vietnam: Sunday between Jan 2 and Jan 8
  for (let d = 2; d <= 8; d++) {
    const iso = `${year}-01-${String(d).padStart(2, '0')}`;
    if (dowOfIso(iso) === 0) return iso;
  }
  return `${year}-01-06`;
}

function computeHolyFamilyIso(year) {
  // Sunday within Dec 26..31; if Dec 25 is Sunday, Holy Family is Dec 30
  for (let d = 26; d <= 31; d++) {
    const iso = `${year}-12-${String(d).padStart(2, '0')}`;
    if (dowOfIso(iso) === 0) return iso;
  }
  return `${year}-12-30`;
}

// Complete General Roman + Vietnam Catholic Fixed Calendar
// type: 'solemnity' | 'lord-feast' | 'feast' | 'all-souls' | 'oblig' | 'opt'
// readingKey: explicit liturgical matcher when feast has its own proper readings (vs ferial readings)
const FIXED_CALENDAR = {
  '01-01': { type: 'solemnity', rank: 'Lễ trọng', name: 'THÁNH MARIA, MẸ THIÊN CHÚA', readingKey: 'mary-mother' },
  '01-02': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Basiliô Cả và Thánh Grêgôriô Nazianzênô, GM, tiến sĩ', readingKey: 'jan02' },
  '01-07': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Raimundô Penyafort, LM' },
  '01-13': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Hilariô, GM, tiến sĩ' },
  '01-17': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Antôn, viện phụ' },
  '01-20': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Fabianô, GH & Thánh Sêbastianô, tử đạo' },
  '01-21': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Anê, trinh nữ, tử đạo' },
  '01-22': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Vinh Sơn, phó tế, tử đạo' },
  '01-24': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Phanxicô Salêsiô, GM, tiến sĩ' },
  '01-25': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH PHAOLÔ TÔNG ĐỒ TRỞ LẠI', readingKey: 'conversion-paul' },
  '01-26': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Timôthêô và Thánh Titô, GM', readingKey: 'timothy-titus' },
  '01-27': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Angêla Mêrici, trinh nữ' },
  '01-28': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Tôma Aquinô, LM, tiến sĩ' },
  '01-31': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Gioan Bosco, LM' },
  '02-02': { type: 'lord-feast', rank: 'Lễ kính', name: 'DÂNG CHÚA GIÊSU TRONG ĐỀN THÁNH', readingKey: 'presentation' },
  '02-03': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Blaxiô, GM, tử đạo' },
  '02-05': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Agatha, trinh nữ, tử đạo' },
  '02-06': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Phaolô Miki và Các bạn, tử đạo' },
  '02-10': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Scôlastica, trinh nữ' },
  '02-11': { type: 'opt', rank: 'Lễ nhớ', name: 'Đức Mẹ Lộ Đức • Ngày Quốc tế Bệnh nhân' },
  '02-14': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Cyrillô, đan sĩ và Thánh Mêthôđiô, GM' },
  '02-21': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Phêrô Đamianô, GM, tiến sĩ' },
  '02-22': { type: 'feast', rank: 'Lễ kính', name: 'LẬP TÔNG TÒA THÁNH PHÊRÔ', readingKey: 'chair-peter' },
  '02-23': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Pôlycarpô, GM, tử đạo' },
  '02-27': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Grêgôriô Narêcensiô, viện phụ, tiến sĩ' },
  '03-04': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Casimirô' },
  '03-07': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Pêrpêtua và Thánh Fêlicita, tử đạo' },
  '03-08': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Gioan Thiên Chúa, tu sĩ' },
  '03-17': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Patriciô, GM' },
  '03-19': { type: 'solemnity', rank: 'Lễ trọng', name: 'THÁNH GIUSE, BẠN TRĂM NĂM ĐỨC MARIA', readingKey: 'st-joseph' },
  '03-25': { type: 'solemnity', rank: 'Lễ trọng', name: 'LỄ TRUYỀN TIN', readingKey: 'annunciation' },
  '04-07': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Gioan Lasan, LM' },
  '04-11': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Stanislaô, GM, tử đạo' },
  '04-13': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Martinô I, GH, tử đạo' },
  '04-21': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Anselmô, GM, tiến sĩ' },
  '04-23': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Giôrgiô & Thánh Ađalbertô, tử đạo' },
  '04-24': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Fiđêlê Sigmaringen, LM, tử đạo' },
  '04-25': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH MARCÔ, Tác giả Tin Mừng', readingKey: 'st-mark' },
  '04-28': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Phêrô Chanel & Thánh Luy Montfort' },
  '04-29': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Catarina Siêna, trinh nữ, tiến sĩ' },
  '04-30': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Piô V, Giáo hoàng' },
  '05-01': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Giuse Thợ' },
  '05-02': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Athanasiô, GM, tiến sĩ' },
  '05-03': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH PHILIPHÊ VÀ THÁNH GIACÔBÊ, Tông đồ', readingKey: 'philip-james' },
  '05-13': { type: 'opt', rank: 'Lễ nhớ', name: 'Đức Mẹ Fatima' },
  '05-14': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH MATTHIA, Tông đồ', readingKey: 'st-matthias' },
  '05-18': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Gioan I, GH, tử đạo' },
  '05-20': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Bernarđinô Siêna, LM' },
  '05-21': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Christôphôrô Magallanes và Các bạn, tử đạo' },
  '05-22': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Rita Cascia, nữ tu' },
  '05-25': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Bêđa, LM, tiến sĩ' },
  '05-26': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Philiphê Nêri, LM' },
  '05-27': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Augustinô Cantuariô, GM' },
  '05-29': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Phaolô VI, Giáo hoàng' },
  '05-31': { type: 'feast', rank: 'Lễ kính', name: 'ĐỨC MARIA THĂM VIẾNG BÀ ÊLISABETH', readingKey: 'visitation' },
  '06-01': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Justinô, tử đạo' },
  '06-02': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Marcellinô và Thánh Phêrô, tử đạo' },
  '06-03': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Carôlô Lwanga và Các bạn, tử đạo' },
  '06-05': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Bônifaciô, GM, tử đạo' },
  '06-09': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Éphrem, phó tế, tiến sĩ' },
  '06-11': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Barnaba, Tông đồ' },
  '06-13': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Antôn Pađôva, LM, tiến sĩ' },
  '06-19': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Rômualđô, viện phụ' },
  '06-21': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Luy Gônzaga, tu sĩ' },
  '06-22': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Gioan Fisher và Thánh Tôma More, tử đạo' },
  '06-24': { type: 'solemnity', rank: 'Lễ trọng', name: 'SINH NHẬT THÁNH GIOAN TẨY GIẢ', readingKey: 'john-baptist' },
  '06-28': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Irênê, GM, tử đạo' },
  '06-29': { type: 'solemnity', rank: 'Lễ trọng', name: 'THÁNH PHÊRÔ VÀ THÁNH PHAOLÔ, Tông đồ', readingKey: 'peter-paul' },
  '06-30': { type: 'opt', rank: 'Lễ nhớ', name: 'Các Thánh Tử đạo Tiên khởi của Giáo đoàn Rôma' },
  '07-03': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH TÔMA, Tông đồ', readingKey: 'st-thomas' },
  '07-05': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Antôn Maria Zaccaria, LM' },
  '07-06': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Maria Gôretti, trinh nữ, tử đạo' },
  '07-09': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Augustinô Triệu Vinh và Các bạn, tử đạo' },
  '07-11': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Bênêđictô, viện phụ' },
  '07-13': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Henricô' },
  '07-14': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Camillô Lellis, LM' },
  '07-15': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Bônaventura, GM, tiến sĩ' },
  '07-16': { type: 'opt', rank: 'Lễ nhớ', name: 'Đức Mẹ Núi Cát Minh' },
  '07-21': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Laurensô thành Brindisi, LM, tiến sĩ' },
  '07-22': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH MARIA MAĐALÊNA', readingKey: 'mary-magdalene' },
  '07-25': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH GIACÔBÊ, Tông đồ', readingKey: 'st-james' },
  '07-26': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Gioakim và Thánh Anna, song thân Đức Maria' },
  '07-29': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Martha, Maria và Lađarô', readingKey: 'martha-mary' },
  '07-31': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Inhaxiô Loyola, LM' },
  '08-01': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Anphongsô Maria Liguôri, GM, tiến sĩ' },
  '08-04': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Gioan Maria Vianney, LM' },
  '08-06': { type: 'lord-feast', rank: 'Lễ kính', name: 'CHÚA HIỂN DUNG', readingKey: 'transfiguration' },
  '08-08': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Đaminh, LM' },
  '08-10': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH LAURENSÔ, Phó tế, tử đạo', readingKey: 'st-lawrence' },
  '08-11': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Clara Assisi, trinh nữ' },
  '08-14': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Maximilianô Maria Kolbe, LM, tử đạo' },
  '08-15': { type: 'solemnity', rank: 'Lễ trọng', name: 'ĐỨC MẸ HỒN XÁC LÊN TRỜI', readingKey: 'assumption' },
  '08-20': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Bênađô, viện phụ, tiến sĩ' },
  '08-21': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Piô X, Giáo hoàng' },
  '08-22': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Đức Maria Nữ Vương' },
  '08-24': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH BARTÔLÔMÊÔ, Tông đồ', readingKey: 'bartholomew' },
  '08-27': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Mônica' },
  '08-28': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Augustinô, GM, tiến sĩ' },
  '08-29': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Gioan Tẩy Giả bị trảm quyết', readingKey: 'beheading-john' },
  '09-03': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Grêgôriô Cả, Giáo hoàng, tiến sĩ' },
  '09-08': { type: 'feast', rank: 'Lễ kính', name: 'SINH NHẬT ĐỨC TRINH NỮ MARIA', readingKey: 'nativity-mary' },
  '09-09': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Phêrô Claver, LM' },
  '09-13': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Gioan Kim Khẩu, GM, tiến sĩ' },
  '09-14': { type: 'lord-feast', rank: 'Lễ kính', name: 'SUY TÔN THÁNH GIÁ', readingKey: 'exaltation-cross' },
  '09-15': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Đức Mẹ Sầu Bi', readingKey: 'sorrows-mary' },
  '09-16': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Cornêliô và Thánh Cyprianô, tử đạo' },
  '09-17': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Rôbertô Bellarminô, GM, tiến sĩ' },
  '09-20': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Anrê Kim, Phaolô Chung và Các bạn, tử đạo' },
  '09-21': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH MATTHÊU, Tông đồ, tác giả Tin Mừng', readingKey: 'st-matthew' },
  '09-23': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Piô Pietrelcina, LM' },
  '09-27': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Vinh Sơn Phaolô, LM' },
  '09-28': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Venceslaô và Thánh Laurensô Ruiz, tử đạo' },
  '09-29': { type: 'feast', rank: 'Lễ kính', name: 'CÁC TỔNG LÃNH THIÊN THẦN MICAE, GABRIEL, RAPHAEL', readingKey: 'archangels' },
  '09-30': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Giêrônimô, LM, tiến sĩ' },
  '10-01': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH NỮ TÊRÊSA HÀI ĐỒNG GIÊSU, trinh nữ, tiến sĩ', readingKey: 'st-therese' },
  '10-02': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Các Thiên Thần Hộ Thủ', readingKey: 'guardian-angels' },
  '10-04': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Phanxicô Assisi' },
  '10-06': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Brunô, LM' },
  '10-07': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Đức Mẹ Mân Côi', readingKey: 'rosary' },
  '10-11': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Gioan XXIII, Giáo hoàng' },
  '10-14': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Callistô I, GH, tử đạo' },
  '10-15': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Têrêsa Giêsu (Avila), trinh nữ, tiến sĩ' },
  '10-16': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Margarita Maria Alacoque, trinh nữ' },
  '10-17': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Inhaxiô thành Antiôkia, GM, tử đạo' },
  '10-18': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH LUCA, Tác giả Tin Mừng', readingKey: 'st-luke' },
  '10-22': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Gioan Phaolô II, Giáo hoàng' },
  '10-23': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Gioan Capistranô, LM' },
  '10-28': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH SIMON VÀ THÁNH GIUĐA, Tông đồ', readingKey: 'simon-jude' },
  '11-01': { type: 'solemnity', rank: 'Lễ trọng', name: 'CÁC THÁNH NAM NỮ', readingKey: 'all-saints' },
  '11-02': { type: 'all-souls', rank: 'Lễ kính', name: 'CẦU CHO CÁC TÍN HỮU ĐÃ QUA ĐỜI', readingKey: 'all-souls' },
  '11-03': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Martinô Porres, tu sĩ' },
  '11-04': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Carôlô Bôrômêô, GM' },
  '11-09': { type: 'lord-feast', rank: 'Lễ kính', name: 'CUNG HIẾN THÁNH ĐƯỜNG LATÊRANÔ', readingKey: 'lateran' },
  '11-10': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Lêô Cả, Giáo hoàng, tiến sĩ' },
  '11-11': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Martinô thành Tours, GM' },
  '11-12': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Giôsaphat, GM, tử đạo' },
  '11-15': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Albertô Cả, GM, tiến sĩ' },
  '11-17': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Êlisabeth Hungari' },
  '11-18': { type: 'opt', rank: 'Lễ nhớ', name: 'Cung hiến Đền thờ Thánh Phêrô và Thánh Phaolô' },
  '11-21': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Đức Mẹ dâng mình trong Đền Thờ' },
  '11-22': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Cêcilia, trinh nữ, tử đạo' },
  '11-23': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Clêmentê I, GH, tử đạo' },
  '11-24': { type: 'solemnity', rank: 'Lễ trọng', name: 'CÁC THÁNH TỬ ĐẠO VIỆT NAM', readingKey: 'vn-martyrs' },
  '11-25': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Catarina Alexandria, trinh nữ, tử đạo' },
  '11-30': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH ANRÊ, Tông đồ', readingKey: 'st-andrew' },
  '12-03': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH PHANXICÔ XAVIÊ, LM', readingKey: 'francis-xavier' },
  '12-04': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Gioan Đamascênô, LM, tiến sĩ' },
  '12-06': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Nicôla, GM' },
  '12-07': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Ambrôsiô, GM, tiến sĩ' },
  '12-08': { type: 'solemnity', rank: 'Lễ trọng', name: 'ĐỨC MẸ VÔ NHIỄM NGUYÊN TỘI', readingKey: 'immaculate' },
  '12-09': { type: 'feast', rank: 'Lễ kính', name: 'CUNG HIẾN VƯƠNG CUNG THÁNH ĐƯỜNG ĐỨC BÀ SÀI GÒN' },
  '12-10': { type: 'opt', rank: 'Lễ nhớ', name: 'Đức Mẹ Lôrêtô' },
  '12-11': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Đamasô I, Giáo hoàng' },
  '12-12': { type: 'opt', rank: 'Lễ nhớ', name: 'Đức Mẹ Guađalupê' },
  '12-13': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Lucia, trinh nữ, tử đạo' },
  '12-14': { type: 'oblig', rank: 'Lễ nhớ buộc', name: 'Thánh Gioan Thánh Giá, LM, tiến sĩ' },
  '12-25': { type: 'solemnity', rank: 'Lễ trọng', name: 'CHÚA GIÁNG SINH', readingKey: 'christmas' },
  '12-26': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH TÊPHANÔ, Tử đạo tiên khởi', readingKey: 'st-stephen' },
  '12-27': { type: 'feast', rank: 'Lễ kính', name: 'THÁNH GIOAN TÔNG ĐỒ', readingKey: 'st-john' },
  '12-28': { type: 'feast', rank: 'Lễ kính', name: 'CÁC THÁNH ANH HÀI, tử đạo', readingKey: 'holy-innocents' },
  '12-29': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Tôma Becket, GM, tử đạo', readingKey: 'dec29' },
  '12-30': { type: 'opt', rank: '', name: 'Ngày thứ 6 trong Tuần Bát Nhật Giáng Sinh', readingKey: 'dec30' },
  '12-31': { type: 'opt', rank: 'Lễ nhớ', name: 'Thánh Silvester I, Giáo hoàng', readingKey: 'dec31' },
};

const READING_KEY_PATTERNS = {
  'mary-mother': [/thanh-maria-me-thien-chua|ngay-1-thang-1/i],
  jan02: [/basilio/i],
  epiphany: [/chua-hien-linh|le-hien-linh/i],
  'baptism-A': [/chiu-phep-rua.*nam-a/i, /chiu-phep-rua/i],
  'baptism-B': [/chiu-phep-rua.*nam-b/i, /chiu-phep-rua/i],
  'baptism-C': [/chiu-phep-rua.*nam-c/i, /chiu-phep-rua/i],
  'conversion-paul': [/phaolo.*tro-lai/i],
  'timothy-titus': [/ngay-2601-thanh-timotheo|timotheo.*tito/i],
  presentation: [/dang-chua.*den-thanh/i],
  'tet-1': [/mong-1-tet|mung-1-tet/i],
  'tet-2': [/mong-2-tet|mung-2-tet/i],
  'tet-3': [/mong-3-tet|mung-3-tet/i],
  'ash-wed': [/le-tro/i],
  'chair-peter': [/lap-tong-toa|ngai-toa-thanh-phero/i],
  'st-joseph': [/1903202.*giuse|thanh-giuse.*ban-tram-nam/i],
  annunciation: [/le-truyen-tin/i],
  'palm-A': [/le-la-nam-a/i, /le-la/i],
  'palm-B': [/le-la-nam-b/i, /le-la/i],
  'palm-C': [/le-la-nam-c/i, /le-la/i],
  'holy-mon': [/thu-hai-tuan-thanh/i],
  'holy-tue': [/thu-ba-tuan-thanh/i],
  'holy-wed': [/thu-tu-tuan-thanh/i],
  'holy-thu': [/thu-nam-tuan-thanh/i],
  'holy-fri': [/thu-sau-tuan-thanh/i],
  'holy-sat-A': [/thu-bay-tuan-thanh.*mt-28/i, /thu-bay-tuan-thanh/i],
  'holy-sat-B': [/thu-bay-tuan-thanh.*mc-16/i, /thu-bay-tuan-thanh/i],
  'holy-sat-C': [/thu-bay-tuan-thanh.*lc-24/i, /thu-bay-tuan-thanh/i],
  easter: [/chua-nhat-phuc-sinh/i],
  'st-mark': [/thanh-marco|2504202.*marco/i],
  'philip-james': [/philp*phe.*giacobe|03052025/i],
  'ascension-A': [/thang-thien-nam-a|len-troi-nam-a|chua-len-troi.*mt-28/i, /thang-thien|chua-len-troi/i],
  'ascension-B': [/nam-b-mc-1615-20-chua-thang-thien|chua-thang-thien-nam-b|len-troi-nam-b|chua-len-troi.*mc-16/i, /thang-thien|chua-len-troi/i],
  'ascension-C': [/thang-thien-nam-c|len-troi-nam-c|chua-len-troi.*lc-24/i, /thang-thien|chua-len-troi/i],
  'st-matthias': [/matthia/i],
  pentecost: [/hien-xuong.*ga-20-19-23/i, /chua-thanh-than-hien-xuong|hien-xuong-nam/i],
  'mother-church': [/le-duc-trinh-nu-maria-me-hoi-thanh|duc-maria-me-hoi-thanh/i],
  'trinity-A': [/chua-ba-ngoi-nam-a/i, /chua-ba-ngoi/i],
  'trinity-B': [/chua-ba-ngoi-nam-b/i, /chua-ba-ngoi/i],
  'trinity-C': [/chua-ba-ngoi-nam-c/i, /chua-ba-ngoi/i],
  'corpus-A': [/minh-mau-thanh-chua-nam-a|minh-va-mau.*nam-a/i, /minh-mau-thanh-chua/i],
  'corpus-B': [/minh-mau-thanh-chua-nam-b|minh-va-mau.*nam-b/i, /minh-mau-thanh-chua/i],
  'corpus-C': [/minh-mau-thanh-chua-nam-c|minh-va-mau.*nam-c/i, /minh-mau-thanh-chua/i],
  visitation: [/duc-maria-di-vieng|duc-me-tham-vieng/i],
  'sacred-heart-A': [/thanh-tam-chua-giesu-nam-a/i, /thanh-tam-chua-giesu/i],
  'sacred-heart-B': [/thanh-tam-chua-giesu-nam-b/i, /thanh-tam-chua-giesu/i],
  'sacred-heart-C': [/thanh-tam-chua-giesu-nam-c/i, /thanh-tam-chua-giesu/i],
  'immaculate-heart': [/trai-tim.*duc-me|khiet-tam-duc-me/i],
  'john-baptist': [/sinh-nhat-thanh-gioan|2406202.*gioan/i],
  'peter-paul': [/phero-va-thanh-phaolo|phero-va-phaolo/i],
  'st-thomas': [/thanh-toma/i],
  'mary-magdalene': [/maria-madalena|maria-magdalena/i],
  'st-james': [/2507202.*giacobe|thanh-giacobe-tong-do/i],
  'martha-mary': [/ngay-2907-thanh-nu-martha|martha.*maria.*ladaro|2907202.*martha/i],
  transfiguration: [/chua-hien-dung/i],
  'st-lawrence': [/1008202.*laurenso|thanh-laurenso/i],
  assumption: [/duc-me.*len-troi|duc-me.*ve-troi/i],
  bartholomew: [/bar?tolomeo/i],
  'beheading-john': [/gioan-tay-gia-bi-tram-quyet|2908202.*gioan/i],
  'nativity-mary': [/sinh-nhat-duc.*maria|sinh-nhat-duc-me/i],
  'exaltation-cross': [/suy-ton-thanh-gia/i],
  'sorrows-mary': [/ngay-1509-duc-me-sau-bi|duc-me-sau-bi/i],
  'st-matthew': [/thanh-mat-?theu/i],
  archangels: [/tong-l(a|227)nh-thien-than/i],
  'st-therese': [/0110.*teresa|thanh-teresa-hai-dong-giesu/i],
  'guardian-angels': [/0210.*thien-than|cac-thien-than-ban-menh|thien-than-ho-thu/i],
  rosary: [/le-duc-me-man-coi|duc-me-man-coi/i],
  'st-luke': [/thanh-luca/i],
  'simon-jude': [/simon.*giuda/i],
  'all-saints': [/cac-thanh-nam-nu|le-cac-thanh/i],
  'all-souls': [/0211.*cau-cho-cac-tin-huu|cau-cho-cac-tin-huu-da-qua-doi/i],
  lateran: [/laterano/i],
  'christ-king-A': [/chua-giesu-kito-vua-nam-a|chua-kito-vua-nam-a|chua-nhat-34-thuong-nien-nam-a/i],
  'christ-king-B': [/chua-giesu-kito-vua-nam-b|chua-kito-vua-nam-b|chua-nhat-34-thuong-nien-nam-b/i],
  'christ-king-C': [/chua-giesu-kito-vua-nam-c|chua-kito-vua-nam-c|chua-nhat-34-thuong-nien-nam-c/i],
  'vn-martyrs': [/tu-dao-viet-nam|anre-dung-lac/i],
  'st-andrew': [/3011.*anre|thanh-anre-tong-do/i],
  'francis-xavier': [/phanxico-xavie/i],
  immaculate: [/vo-nhiem-nguyen-toi/i],
  christmas: [/2512202.*chua-giang-sinh|2512202/i],
  'st-stephen': [/2612202.*tephano|thanh-tephano|mt-1017-22/i],
  'st-john': [/ngay-27-thang-12|2712202/i],
  'holy-innocents': [/2812202.*anh-hai|cac-thanh-anh-hai|ngay-28-thang-12/i],
  'holy-family-A': [/le-thanh-gia-nam-a/i, /thanh-gia.*mt-2/i, /le-thanh-gia/i],
  'holy-family-B': [/le-thanh-gia-nam-b/i, /thanh-gia.*lc-222/i, /le-thanh-gia/i],
  'holy-family-C': [/le-thanh-gia-nam-c/i, /thanh-gia.*lc-241/i, /le-thanh-gia/i],
  dec17: [/ngay-17-thang-12|1712202.*mt-11-17/i],
  dec18: [/ngay-18-thang-12|1812202.*mt-118-24/i],
  dec19: [/ngay-19-thang-12|1912202.*lc-15-25|lc-15-25/i],
  dec20: [/ngay-20-thang-12/i, /2012202.*lc-126-38/i],
  dec21: [/ngay-21-thang-12|2112202.*lc-139-45/i],
  dec22: [/ngay-22-thang-12|2212202.*lc-146-56/i],
  dec23: [/ngay-23-thang-12|2312202.*lc-157-66/i],
  dec24: [/ngay-24-thang-12|2412202.*lc-167-79/i],
  dec29: [/ngay-29-thang-12|2912202.*lc-222/i],
  dec30: [/30-thang-12|3012202/i],
  dec31: [/ngay-31-thang-12|3112202/i],
};

// Fallback Gospel passage matchers for rare Sundays displaced by feasts/Tết across all 2021-2026 years
// (On the actual future date, GitHub Actions sync-loichua.mjs also overwrites with the exact live Sunday page!)
const RARE_SUNDAY_FALLBACKS = {
  '12-C': [/thu-sau-tuan-25-thuong-nien.*lc-918-22/i],
  '27-C': [/thu-ba-tuan-32-thuong-nien.*lc-177-10/i],
  '10-A': [/thu-sau-tuan-13-thuong-nien.*mt-99-13/i],
  '6-B': [/thu-nam-tuan-1-thuong-nien.*mc-140-45/i],
  '7-B': [/thu-sau-tuan-1-thuong-nien.*mc-21-12/i],
  '8-B': [/thu-hai-tuan-2-thuong-nien.*mc-218-22/i],
};

function buildYearDays(year) {
  const easterIso = computeEasterIso(year);
  const ashWedIso = addDaysIso(easterIso, -46);
  const palmSunIso = addDaysIso(easterIso, -7);
  const pentecostIso = addDaysIso(easterIso, 49);
  const ascensionIso = addDaysIso(easterIso, 42);
  const trinityIso = addDaysIso(easterIso, 56);
  const corpusIso = addDaysIso(easterIso, 63);
  const sacredHeartIso = addDaysIso(easterIso, 68);
  const immaculateHeartIso = addDaysIso(easterIso, 69);
  const advent1Iso = computeAdvent1Iso(year);
  const christKingIso = addDaysIso(advent1Iso, -7);
  const epiphanyIso = computeEpiphanyIsoVN(year);
  const epiphanyDay = Number(epiphanyIso.slice(8, 10));
  const baptismIso = epiphanyDay <= 6 ? addDaysIso(epiphanyIso, 7) : addDaysIso(epiphanyIso, 1);
  const holyFamilyIso = computeHolyFamilyIso(year);

  // Solemnity transfers
  const transfers = new Map(); // iso -> fixed entry
  const transferredOut = new Set();

  // St. Joseph (03-19): if on a Sunday of Lent, transfer to Monday 03-20
  const josephIso = `${year}-03-19`;
  if (dowOfIso(josephIso) === 0 && josephIso >= addDaysIso(ashWedIso, 4) && josephIso < palmSunIso) {
    transferredOut.add(josephIso);
    transfers.set(`${year}-03-20`, FIXED_CALENDAR['03-19']);
  }

  // Annunciation (03-25): if in Holy Week or Easter Octave -> Monday after 2nd Sunday of Easter; if on Lenten Sunday -> 03-26
  const annunIso = `${year}-03-25`;
  if (annunIso >= palmSunIso && annunIso <= addDaysIso(easterIso, 7)) {
    transferredOut.add(annunIso);
    transfers.set(addDaysIso(easterIso, 8), FIXED_CALENDAR['03-25']);
  } else if (dowOfIso(annunIso) === 0 && annunIso > ashWedIso && annunIso < palmSunIso) {
    transferredOut.add(annunIso);
    transfers.set(`${year}-03-26`, FIXED_CALENDAR['03-25']);
  }

  // Vietnamese Martyrs (11-24): never replaces Christ the King Sunday! If 11-24 == christKingIso, transfer to 11-23
  const vnMartyrsIso = `${year}-11-24`;
  if (vnMartyrsIso === christKingIso) {
    transferredOut.add(vnMartyrsIso);
    transfers.set(`${year}-11-23`, FIXED_CALENDAR['11-24']);
  }

  // Immaculate Conception (12-08): if on Sunday of Advent -> transfer to Monday 12-09
  const immacIso = `${year}-12-08`;
  if (dowOfIso(immacIso) === 0) {
    transferredOut.add(immacIso);
    transfers.set(`${year}-12-09`, FIXED_CALENDAR['12-08']);
  }

  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const totalDays = isLeap ? 366 : 365;
  const days = [];

  for (let i = 0; i < totalDays; i++) {
    const dt = new Date(Date.UTC(year, 0, 1 + i));
    const iso = toIsoUtc(dt);
    const month = dt.getUTCMonth() + 1;
    const day = dt.getUTCDate();
    const md = iso.slice(5, 10);
    const dowIdx = dt.getUTCDay();
    const dow = DOW_VI[dowIdx];
    const isSun = dowIdx === 0;
    const lunarInfo = solarToLunarVN(day, month, year);
    const lunar = lunarInfo.label;

    const litYear = iso >= advent1Iso ? year + 1 : year;
    const sunCycle = ['C', 'A', 'B'][litYear % 3];
    const wdCycle = litYear % 2 === 1 ? 'I' : 'II';
    const isTet1 = lunarInfo.month === 1 && !lunarInfo.leap && lunarInfo.day === 1;
    const isTet2 = lunarInfo.month === 1 && !lunarInfo.leap && lunarInfo.day === 2;
    const isTet3 = lunarInfo.month === 1 && !lunarInfo.leap && lunarInfo.day === 3;

    // Determine liturgical season & baseline day
    let feast = '';
    let rank = '';
    let readingPatterns = [];
    let season = 'ot';
    let otWeek = 0;
    let isPrivileged = false; // Sundays, Holy Week, Easter Octave, Ash Wed, Solemnities

    const fixedEntry = transfers.get(iso) || (!transferredOut.has(iso) ? FIXED_CALENDAR[md] : null);

    // 1. Season & movable skeleton
    if (iso === `${year}-01-01`) {
      season = 'christmas';
      isPrivileged = true;
      feast = 'THÁNH MARIA, MẸ THIÊN CHÚA';
      rank = 'Lễ trọng';
      readingPatterns = READING_KEY_PATTERNS['mary-mother'];
    } else if (iso === epiphanyIso) {
      season = 'christmas';
      isPrivileged = true;
      feast = `CHÚA NHẬT LỄ CHÚA HIỂN LINH ${sunCycle}`;
      rank = 'Chúa nhật';
      readingPatterns = READING_KEY_PATTERNS.epiphany;
    } else if (iso === baptismIso) {
      season = 'christmas';
      isPrivileged = true;
      feast = isSun ? `CHÚA NHẬT CHÚA GIÊSU CHỊU PHÉP RỬA ${sunCycle}` : `LỄ CHÚA GIÊSU CHỊU PHÉP RỬA ${sunCycle}`;
      rank = isSun ? 'Chúa nhật' : 'Lễ kính';
      readingPatterns = READING_KEY_PATTERNS[`baptism-${sunCycle}`];
    } else if (iso > `${year}-01-01` && iso < epiphanyIso) {
      season = 'christmas';
      feast = `Ngày ${day} tháng 1 — Mùa Giáng Sinh`;
      rank = '';
      if (day === 2) {
        feast = FIXED_CALENDAR['01-02'].name;
        rank = 'Lễ nhớ buộc';
        readingPatterns = READING_KEY_PATTERNS.jan02;
      } else {
        readingPatterns = [new RegExp(`ngay-${String(day).padStart(2, '0')}01|ngay-${day}-thang-1|${String(day).padStart(2, '0')}01202`, 'i')];
      }
    } else if (iso > epiphanyIso && iso < baptismIso) {
      season = 'christmas';
      feast = `${dow} sau Lễ Hiển Linh`;
      rank = '';
      readingPatterns = [new RegExp(`${DOW_SLUG[dow]}-sau-le-hien-linh`, 'i')];
    } else if (iso > baptismIso && iso < ashWedIso) {
      season = 'ot';
      // Catholic liturgical weeks run Sun..Sat; Baptism of the Lord is Sunday of Week 1 (or Mon if Epiphany is Jan 7/8)
      const week1SunIso = dowOfIso(baptismIso) === 0 ? baptismIso : addDaysIso(baptismIso, -1);
      otWeek = Math.floor(daysBetween(week1SunIso, iso) / 7) + 1;
      if (isSun) {
        isPrivileged = true;
        feast = `CHÚA NHẬT ${ROMAN_NUM[otWeek]} TN ${sunCycle}`;
        rank = 'Chúa nhật';
        const rareKey = `${otWeek}-${sunCycle}`;
        readingPatterns = [
          new RegExp(`chua-nhat-${otWeek}-thuong-nien-nam-${sunCycle.toLowerCase()}\\b`, 'i'),
          ...(RARE_SUNDAY_FALLBACKS[rareKey] || []),
        ];
      } else {
        feast = `${dow} Tuần ${ROMAN_NUM[otWeek]} Thường Niên`;
        rank = '';
        readingPatterns = [
          new RegExp(`${DOW_SLUG[dow]}-tuan-${otWeek}-thuong-nien-nam-${wdCycle.toLowerCase()}\\b`, 'i'),
          wdCycle === 'I'
            ? new RegExp(`${DOW_SLUG[dow]}-tuan-${otWeek}-thuong-nien\\b(?!.*nam-ii)`, 'i')
            : new RegExp(`${DOW_SLUG[dow]}-tuan-${otWeek}-thuong-nien-nam-ii`, 'i'),
          // Opposite weekday cycle shares the exact same Gospel if all 2021-2026 years had a feast on this weekday
          new RegExp(`${DOW_SLUG[dow]}-tuan-${otWeek}-thuong-nien\\b`, 'i'),
        ];
      }
    } else if (iso === ashWedIso) {
      season = 'lent';
      isPrivileged = true;
      feast = 'THỨ TƯ LỄ TRO. Giữ chay, kiêng thịt';
      rank = '';
      readingPatterns = READING_KEY_PATTERNS['ash-wed'];
    } else if (iso > ashWedIso && iso < addDaysIso(ashWedIso, 4)) {
      season = 'lent';
      feast = `${dow} sau Lễ Tro`;
      rank = '';
      readingPatterns = [new RegExp(`${DOW_SLUG[dow]}-sau-le-tro`, 'i')];
    } else if (iso >= addDaysIso(ashWedIso, 4) && iso < palmSunIso) {
      season = 'lent';
      const lentWeek = Math.floor(daysBetween(addDaysIso(ashWedIso, 4), iso) / 7) + 1;
      if (isSun) {
        isPrivileged = true;
        feast = `CHÚA NHẬT ${ROMAN_NUM[lentWeek]} MÙA CHAY ${sunCycle}`;
        rank = 'Chúa nhật';
        readingPatterns = [
          new RegExp(`chua-nhat-${lentWeek}-mua-chay-nam-${sunCycle.toLowerCase()}\\b`, 'i'),
          new RegExp(`chua-nhat-${lentWeek}-mua-chay`, 'i'),
        ];
      } else {
        feast = `${dow} Tuần ${ROMAN_NUM[lentWeek]} Mùa Chay`;
        rank = '';
        readingPatterns = [new RegExp(`${DOW_SLUG[dow]}-tuan-${lentWeek}-mua-chay\\b`, 'i')];
      }
    } else if (iso === palmSunIso) {
      season = 'holyweek';
      isPrivileged = true;
      feast = `CHÚA NHẬT LỄ LÁ ${sunCycle}. TƯỞNG NIỆM CUỘC THƯƠNG KHÓ CỦA CHÚA`;
      rank = 'Chúa nhật';
      readingPatterns = READING_KEY_PATTERNS[`palm-${sunCycle}`];
    } else if (iso > palmSunIso && iso < easterIso) {
      season = 'holyweek';
      isPrivileged = true;
      const offset = daysBetween(palmSunIso, iso);
      const hwMeta = [
        null,
        ['THỨ HAI TUẦN THÁNH', '', 'holy-mon'],
        ['THỨ BA TUẦN THÁNH', '', 'holy-tue'],
        ['THỨ TƯ TUẦN THÁNH', '', 'holy-wed'],
        ['THỨ NĂM TUẦN THÁNH. THÁNH LỄ TIỆC LY', '', 'holy-thu'],
        ['THỨ SÁU TUẦN THÁNH. Giữ chay và kiêng thịt', '', 'holy-fri'],
        ['THỨ BẢY TUẦN THÁNH. Vọng Chúa Phục Sinh', '', `holy-sat-${sunCycle}`],
      ][offset];
      feast = hwMeta[0];
      rank = hwMeta[1];
      readingPatterns = READING_KEY_PATTERNS[hwMeta[2]];
    } else if (iso === easterIso) {
      season = 'easter';
      isPrivileged = true;
      feast = 'CHÚA NHẬT MỪNG CHÚA PHỤC SINH';
      rank = 'Lễ trọng';
      readingPatterns = READING_KEY_PATTERNS.easter;
    } else if (iso > easterIso && iso < addDaysIso(easterIso, 7)) {
      season = 'easter-octave';
      isPrivileged = true;
      feast = `${dow.toUpperCase()} TUẦN BÁT NHẬT PHỤC SINH`;
      rank = '';
      readingPatterns = [new RegExp(`${DOW_SLUG[dow]}-tuan-bat-nhat-phuc-sinh`, 'i')];
    } else if (iso >= addDaysIso(easterIso, 7) && iso < pentecostIso) {
      season = 'easter';
      const easterWeek = Math.floor(daysBetween(addDaysIso(easterIso, 7), iso) / 7) + 2;
      if (iso === ascensionIso) {
        isPrivileged = true;
        feast = `CHÚA NHẬT VII PS ${sunCycle}. CHÚA THĂNG THIÊN`;
        rank = 'Chúa nhật';
        readingPatterns = READING_KEY_PATTERNS[`ascension-${sunCycle}`];
      } else if (isSun) {
        isPrivileged = true;
        feast = easterWeek === 2
          ? `CHÚA NHẬT II PHỤC SINH ${sunCycle}. KÍNH LÒNG THƯƠNG XÓT CHÚA`
          : `CHÚA NHẬT ${ROMAN_NUM[easterWeek]} PHỤC SINH ${sunCycle}`;
        rank = 'Chúa nhật';
        readingPatterns = [
          new RegExp(`chua-nhat-${easterWeek}-phuc-sinh-nam-${sunCycle.toLowerCase()}\\b`, 'i'),
          new RegExp(`chua-nhat-${easterWeek}-phuc-sinh`, 'i'),
        ];
      } else {
        feast = `${dow} Tuần ${ROMAN_NUM[easterWeek]} Phục Sinh`;
        rank = '';
        readingPatterns = [new RegExp(`${DOW_SLUG[dow]}-tuan-${easterWeek}-phuc-sinh\\b`, 'i')];
      }
    } else if (iso === pentecostIso) {
      season = 'easter';
      isPrivileged = true;
      feast = `CHÚA NHẬT ${sunCycle}. CHÚA THÁNH THẦN HIỆN XUỐNG`;
      rank = 'Chúa nhật';
      readingPatterns = READING_KEY_PATTERNS.pentecost;
    } else if (iso > pentecostIso && iso < advent1Iso) {
      season = 'ot';
      otWeek = 34 - Math.floor(daysBetween(iso, addDaysIso(advent1Iso, -1)) / 7);
      if (iso === addDaysIso(pentecostIso, 1)) {
        feast = `Tuần ${ROMAN_NUM[otWeek]} TN ${sunCycle}. Đức Maria Mẹ Hội Thánh`;
        rank = 'Lễ nhớ buộc';
        readingPatterns = [
          ...READING_KEY_PATTERNS['mother-church'],
          new RegExp(`thu-hai-tuan-${otWeek}-thuong-nien-nam-${wdCycle.toLowerCase()}\\b`, 'i'),
        ];
      } else if (iso === trinityIso) {
        isPrivileged = true;
        feast = `LỄ CHÚA BA NGÔI ${sunCycle}`;
        rank = 'Chúa nhật';
        readingPatterns = READING_KEY_PATTERNS[`trinity-${sunCycle}`];
      } else if (iso === corpusIso) {
        isPrivileged = true;
        feast = `LỄ MÌNH VÀ MÁU THÁNH CHÚA KITÔ ${sunCycle}`;
        rank = 'Chúa nhật';
        readingPatterns = READING_KEY_PATTERNS[`corpus-${sunCycle}`];
      } else if (iso === sacredHeartIso) {
        isPrivileged = true;
        feast = 'THÁNH TÂM CHÚA GIÊSU';
        rank = 'Lễ trọng';
        readingPatterns = READING_KEY_PATTERNS[`sacred-heart-${sunCycle}`];
      } else if (iso === christKingIso) {
        isPrivileged = true;
        feast = `CHÚA NHẬT XXXIV TN ${sunCycle}. CHÚA GIÊSU KITÔ VUA`;
        rank = 'Chúa nhật';
        readingPatterns = READING_KEY_PATTERNS[`christ-king-${sunCycle}`];
      } else if (isSun) {
        isPrivileged = true;
        feast = `CHÚA NHẬT ${ROMAN_NUM[otWeek]} TN ${sunCycle}`;
        rank = 'Chúa nhật';
        const rareKey = `${otWeek}-${sunCycle}`;
        readingPatterns = [
          new RegExp(`chua-nhat-${otWeek}-thuong-nien-nam-${sunCycle.toLowerCase()}\\b`, 'i'),
          ...(RARE_SUNDAY_FALLBACKS[rareKey] || []),
        ];
      } else {
        feast = `${dow} Tuần ${ROMAN_NUM[otWeek]} Thường Niên`;
        rank = '';
        readingPatterns = [
          new RegExp(`${DOW_SLUG[dow]}-tuan-${otWeek}-thuong-nien-nam-${wdCycle.toLowerCase()}\\b`, 'i'),
          wdCycle === 'I'
            ? new RegExp(`${DOW_SLUG[dow]}-tuan-${otWeek}-thuong-nien\\b(?!.*nam-ii)`, 'i')
            : new RegExp(`${DOW_SLUG[dow]}-tuan-${otWeek}-thuong-nien-nam-ii`, 'i'),
          new RegExp(`${DOW_SLUG[dow]}-tuan-${otWeek}-thuong-nien\\b`, 'i'),
        ];
        if (iso === immaculateHeartIso && (!fixedEntry || fixedEntry.type !== 'solemnity')) {
          feast = 'Trái Tim Vô Nhiễm Đức Mẹ';
          rank = 'Lễ nhớ buộc';
          readingPatterns = [...READING_KEY_PATTERNS['immaculate-heart'], ...readingPatterns];
        }
      }
    } else if (iso >= advent1Iso && iso < `${year}-12-25`) {
      season = 'advent';
      const advWeek = Math.floor(daysBetween(advent1Iso, iso) / 7) + 1;
      if (isSun) {
        isPrivileged = true;
        feast = `CHÚA NHẬT ${ROMAN_NUM[advWeek]} MÙA VỌNG ${sunCycle}`;
        rank = 'Chúa nhật';
        readingPatterns = [
          new RegExp(`chua-nhat-${advWeek}-mua-vong-nam-${sunCycle.toLowerCase()}\\b`, 'i'),
          new RegExp(`chua-nhat-${advWeek}-mua-vong`, 'i'),
        ];
      } else if (month === 12 && day >= 17) {
        isPrivileged = true;
        feast = day === 24 ? 'Ngày 24 tháng 12 — Vọng Giáng Sinh' : `Ngày ${day} tháng 12 — Mùa Vọng`;
        rank = '';
        readingPatterns = READING_KEY_PATTERNS[`dec${day}`];
      } else {
        feast = `${dow} Tuần ${ROMAN_NUM[advWeek]} Mùa Vọng`;
        rank = '';
        readingPatterns = [new RegExp(`${DOW_SLUG[dow]}-tuan-${advWeek}-mua-vong\\b`, 'i')];
      }
    } else if (iso === `${year}-12-25`) {
      season = 'christmas';
      isPrivileged = true;
      feast = 'CHÚA GIÁNG SINH';
      rank = 'Lễ trọng';
      readingPatterns = READING_KEY_PATTERNS.christmas;
    } else if (iso === holyFamilyIso) {
      season = 'christmas';
      isPrivileged = true;
      feast = isSun ? 'LỄ THÁNH GIA THẤT (Chúa Nhật)' : 'LỄ THÁNH GIA THẤT';
      rank = isSun ? 'Chúa nhật' : 'Lễ kính';
      readingPatterns = READING_KEY_PATTERNS[`holy-family-${sunCycle}`];
    } else if (iso > `${year}-12-25`) {
      season = 'christmas-octave';
      const fx = FIXED_CALENDAR[md];
      feast = fx ? fx.name : `Ngày ${day} tháng 12 — Bát Nhật Giáng Sinh`;
      rank = fx ? fx.rank : '';
      readingPatterns = fx?.readingKey ? READING_KEY_PATTERNS[fx.readingKey] : READING_KEY_PATTERNS[`dec${day}`];
    }

    // 2. Apply Fixed Calendar Precedence (Solemnities, Feasts, Memorials)
    if (fixedEntry && iso !== `${year}-01-01` && iso !== `${year}-12-25` && iso !== holyFamilyIso && iso !== sacredHeartIso && iso !== epiphanyIso && iso !== baptismIso) {
      const t = fixedEntry.type;
      const inProtected = season === 'holyweek' || season === 'easter-octave' || iso === ashWedIso;
      if (t === 'solemnity') {
        feast = fixedEntry.name;
        rank = 'Lễ trọng';
        if (fixedEntry.readingKey && READING_KEY_PATTERNS[fixedEntry.readingKey]) {
          readingPatterns = READING_KEY_PATTERNS[fixedEntry.readingKey];
        }
      } else if (t === 'lord-feast' && !inProtected && !(isSun && (season === 'advent' || season === 'lent' || season === 'easter'))) {
        feast = fixedEntry.name;
        rank = 'Lễ kính';
        if (fixedEntry.readingKey) readingPatterns = READING_KEY_PATTERNS[fixedEntry.readingKey];
      } else if (t === 'all-souls') {
        feast = fixedEntry.name;
        rank = 'Lễ kính';
        readingPatterns = READING_KEY_PATTERNS['all-souls'];
      } else if (t === 'feast' && !isSun && !inProtected && season !== 'christmas-octave') {
        feast = fixedEntry.name;
        rank = 'Lễ kính';
        if (fixedEntry.readingKey && READING_KEY_PATTERNS[fixedEntry.readingKey]) {
          readingPatterns = [...READING_KEY_PATTERNS[fixedEntry.readingKey], ...readingPatterns];
        }
      } else if ((t === 'oblig' || t === 'opt') && !isPrivileged && !inProtected && season !== 'christmas-octave' && !(season === 'lent' && t === 'oblig' && false)) {
        if (season === 'lent') {
          // In Lent, memorials become optional commemorations; keep Lenten ferial readings!
          feast = `${feast} • ${fixedEntry.name}`;
          rank = 'Lễ nhớ';
        } else if (iso !== addDaysIso(pentecostIso, 1) && iso !== immaculateHeartIso) {
          feast = fixedEntry.name;
          rank = fixedEntry.rank;
          if (fixedEntry.readingKey && READING_KEY_PATTERNS[fixedEntry.readingKey]) {
            readingPatterns = [...READING_KEY_PATTERNS[fixedEntry.readingKey], ...readingPatterns];
          }
        }
      }
    }

    // 3. Apply Vietnamese Tết Nguyên Đán (Mùng 1, 2, 3 Tết)
    const canChi = CAN_CHI_YEAR[year] || '';
    if (isTet1) {
      feast = `MỒNG MỘT TẾT ${canChi}. CẦU BÌNH AN CHO NĂM MỚI`;
      rank = 'Lễ trọng';
      readingPatterns = READING_KEY_PATTERNS['tet-1'];
    } else if (isTet2) {
      if (iso === ashWedIso) {
        feast = `THỨ TƯ LỄ TRO • MỒNG HAI TẾT ${canChi} (Kính nhớ Tổ tiên)`;
        rank = '';
        readingPatterns = READING_KEY_PATTERNS['ash-wed'];
      } else if (isSun) {
        feast = `${feast}. MỒNG HAI TẾT. KÍNH NHỚ TỔ TIÊN, ÔNG BÀ CHA MẸ`;
        rank = 'Lễ trọng';
        readingPatterns = READING_KEY_PATTERNS['tet-2'];
      } else {
        feast = `MỒNG HAI TẾT ${canChi}. KÍNH NHỚ TỔ TIÊN, ÔNG BÀ CHA MẸ`;
        rank = 'Lễ trọng';
        readingPatterns = READING_KEY_PATTERNS['tet-2'];
      }
    } else if (isTet3) {
      if (season === 'lent') {
        feast = `MỒNG BA TẾT ${canChi}. THÁNH HÓA CÔNG ĂN VIỆC LÀM • ${dow} sau Lễ Tro`;
        rank = 'Lễ trọng';
        readingPatterns = READING_KEY_PATTERNS['tet-3'];
      } else {
        feast = `MỒNG BA TẾT ${canChi}. THÁNH HÓA CÔNG ĂN VIỆC LÀM`;
        rank = 'Lễ trọng';
        readingPatterns = READING_KEY_PATTERNS['tet-3'];
      }
    }

    const baseDay = applyAnnualCapuchinFeast({
      iso,
      year,
      month,
      day,
      dow,
      lunar,
      feast,
      rank,
      gospel: '',
      capFeast: '',
      capRank: '',
    });

    days.push({ dayObj: baseDay, readingPatterns });
  }

  return days;
}

function extractGospelRef(doc) {
  // Prefer gospel heading e.g. "Tin Mừng Chúa Giêsu Kitô theo Thánh Mátthêu (Mt 5,1-12a)" or title "(Lc 1,46-56)"
  const sources = [doc?.gospel?.heading || '', doc?.shortTitle || '', doc?.title || ''];
  const bookRe = /\b((?:[12]\s*)?(?:Mt|Mc|Lc|Ga))\s*\d+[,:]\s*[\dabc.,\-–\s]+/i;
  for (const s of sources) {
    const m = s.match(bookRe);
    if (m) {
      return m[0].trim().replace(/\s+/g, ' ').replace(/[.)]+$/, '').trim();
    }
  }
  return '';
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
  let urls;
  if (SITEMAP_CACHE_PATH && fs.existsSync(SITEMAP_CACHE_PATH)) {
    urls = JSON.parse(fs.readFileSync(SITEMAP_CACHE_PATH, 'utf8'));
  } else {
    urls = [];
    for (const sm of ['sitemap-0.xml', 'sitemap-1.xml', 'sitemap-2.xml', 'sitemap-3.xml', 'sitemap-4.xml']) {
      const xml = await fetchText(`https://loichuahomnay.vn/${sm}`);
      for (const m of xml.matchAll(/<loc>(.*?)<\/loc>/g)) {
        const u = m[1].replace(/^http:/, 'https:');
        if (/\/loi-chua-ngay-\d{8}/.test(u)) urls.push(u);
      }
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
        console.log(`Fetch progress: ${done}/${items.length}`);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, spawn));
}

function deriveLeadQuote(doc) {
  const existing = (doc.leadQuote || '').trim();
  if (existing) return existing;
  const paras = doc.gospel?.paragraphs || [];
  for (const raw of paras) {
    const p = String(raw || '').trim();
    if (!p || /^(Bài trích|Tin [Mm]ừng|Phúc âm|Đó là lời Chúa|Lời Chúa)/i.test(p)) continue;
    const cleaned = p.replace(/^\d+\s+/, '').trim();
    if (cleaned.length >= 20) {
      return cleaned.length > 220 ? `${cleaned.slice(0, 217).trimEnd()}…` : cleaned;
    }
  }
  return '';
}

async function main() {
  const pool = await loadSitemapPool();
  console.log(`Loaded ${pool.length} unique URLs from loichuahomnay.vn sitemap.`);

  // Load local parsed cache from all existing monthly bundles to avoid re-fetching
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
  console.log(`Cached already-parsed articles available: ${parsedByUrl.size}`);

  const allEntriesByYear = new Map();
  const allAssignments = [];
  const missing = [];

  for (const year of TARGET_YEARS) {
    const yearEntries = buildYearDays(year);
    allEntriesByYear.set(year, yearEntries);

    for (const entry of yearEntries) {
      const d = entry.dayObj;
      let found = null;
      for (const pat of entry.readingPatterns) {
        const cands = pool.filter((p) => pat.test(p.url)).sort((a, b) => b.yyyy - a.yyyy);
        if (cands.length) {
          found = cands[0];
          break;
        }
      }
      if (!found) {
        missing.push(d);
        console.error(`MISSING: ${d.iso} | ${d.dow} | ${d.feast} | pats=${entry.readingPatterns.map(String).join(', ')}`);
      } else {
        allAssignments.push({ day: d, source: found });
      }
    }
  }

  const totalTarget = allAssignments.length + missing.length;
  console.log(`Matched ${allAssignments.length}/${totalTarget} days across [${TARGET_YEARS.join(', ')}] (missing: ${missing.length})`);
  if (missing.length > 0) {
    process.exit(1);
  }

  const uniqueNeededUrls = Array.from(new Set(allAssignments.map((a) => a.source.url)));
  const toFetch = uniqueNeededUrls.filter((u) => !parsedByUrl.has(u));
  console.log(`Unique source URLs needed: ${uniqueNeededUrls.length} | Already cached: ${uniqueNeededUrls.length - toFetch.length} | To fetch: ${toFetch.length}`);

  if (DRY_RUN) {
    for (const year of TARGET_YEARS) {
      const entries = allEntriesByYear.get(year);
      console.log(`\n=== SAMPLE KEY DATES ${year} (${entries.length} days) ===`);
      const keyDays = entries.filter(({ dayObj: d }) =>
        d.rank === 'Lễ trọng' ||
        /HIỂN LINH|CHỊU PHÉP RỬA|TẾT|LỄ TRO|LỄ LÁ|PHỤC SINH|THĂNG THIÊN|HIỆN XUỐNG|BA NGÔI|MÌNH VÀ MÁU|TRUYỀN TIN|THÁNH GIA|VỌNG/i.test(d.feast),
      );
      for (const { dayObj: d } of keyDays) {
        const match = allAssignments.find((a) => a.day.iso === d.iso);
        const slug = match?.source.url.split('/').filter(Boolean).pop()?.slice(0, 65) || '';
        console.log(`  ${d.iso} (${d.dow.padEnd(9)} ÂL ${d.lunar.padEnd(6)}) | ${(d.rank || '-').padEnd(10)} | ${d.feast} -> ${slug}`);
      }
    }
    return;
  }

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

  // Populate gospel references into calendar-YYYY.json and build monthly loichua bundles
  const byMonth = new Map();
  let missingQuotes = 0;
  for (const { day, source } of allAssignments) {
    const doc = parsedByUrl.get(source.url);
    if (!doc) {
      console.error(`No parsed doc for ${day.iso} (${source.url})`);
      continue;
    }
    const gospelRef = extractGospelRef(doc);
    if (gospelRef) day.gospel = gospelRef;
    const leadQuote = deriveLeadQuote(doc);
    if (!leadQuote) missingQuotes += 1;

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
      leadQuote,
      readings: doc.readings || [],
      gospel: doc.gospel || null,
      reflections: doc.reflections || [],
    };
  }

  // Write calendar-2028.json, calendar-2029.json, calendar-2030.json
  for (const year of TARGET_YEARS) {
    const yearDays = allEntriesByYear.get(year).map((e) => e.dayObj);
    const calPath = path.join(DATA_DIR, `calendar-${year}.json`);
    const txt = JSON.stringify(yearDays);
    fs.writeFileSync(calPath, txt, 'utf8');
    const capCount = yearDays.filter((d) => d.capFeast).length;
    const gospelCount = yearDays.filter((d) => d.gospel).length;
    console.log(`Wrote calendar-${year}.json: ${yearDays.length} days, ${capCount} Capuchin days, ${gospelCount} gospel refs (${(Buffer.byteLength(txt) / 1024).toFixed(1)} KB)`);
  }

  // Write monthly loichua bundles (2028-01.json .. 2030-12.json)
  let totalBundleKb = 0;
  for (const [monthKey, obj] of Array.from(byMonth.entries()).sort()) {
    const outPath = path.join(OUT_DIR, `${monthKey}.json`);
    const txt = JSON.stringify(obj);
    fs.writeFileSync(outPath, txt, 'utf8');
    const kb = Buffer.byteLength(txt) / 1024;
    totalBundleKb += kb;
  }
  console.log(`Wrote ${byMonth.size} monthly bundles (${(totalBundleKb / 1024).toFixed(2)} MB total), missing leadQuotes: ${missingQuotes}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
