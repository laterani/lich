// Bộ máy Thông báo đẩy Ngày lễ & Kỷ niệm Dòng Capuchin VN (hằng năm)
// Kết hợp: Service Worker Notifications + Periodic Background Sync + In-App Exact Scheduler + Xuất lịch nhắc .ics hằng năm.

import { CAPUCHIN_ANNUAL_FEASTS } from '../data/capuchin-feasts.js';

const STORAGE_PREFS_KEY = 'capuchin-notify-prefs-v1';
const STORAGE_SENT_KEY = 'capuchin-notify-sent-v1';
const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';
const ICON_URL = './assets/logos/icon-192.png?v=2';

export const DEFAULT_NOTIFY_PREFS = {
  enabled: false,
  time: '06:00',
  eveEnabled: true,
  eveTime: '20:00',
  scope: 'all', // 'all' (71 ngày) | 'major' (Lễ trọng, Lễ kính & Kỷ niệm VN)
};

let swRegistration = null;
let schedulerTimers = [];
let periodicIntervalId = null;

function isSecureWebContext() {
  return typeof window !== 'undefined' && (window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
}

export function isIosDevice() {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || Boolean(navigator.standalone);
}

export function getNotificationCapabilities() {
  const hasNotificationApi = typeof window !== 'undefined' && 'Notification' in window;
  const hasServiceWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator && isSecureWebContext();
  const permission = hasNotificationApi ? Notification.permission : 'unsupported';
  const iosNeedsHomeScreen = isIosDevice() && !isStandalonePwa() && !hasNotificationApi;
  const hasPeriodicSync = Boolean(swRegistration && 'periodicSync' in swRegistration);

  return {
    hasNotificationApi,
    hasServiceWorker,
    permission,
    iosNeedsHomeScreen,
    hasPeriodicSync,
    isStandalone: isStandalonePwa(),
    supported: hasNotificationApi && isSecureWebContext(),
  };
}

export function loadNotifyPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_NOTIFY_PREFS };
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed.enabled),
      time: /^\d{2}:\d{2}$/.test(parsed.time) ? parsed.time : DEFAULT_NOTIFY_PREFS.time,
      eveEnabled: parsed.eveEnabled !== false,
      eveTime: /^\d{2}:\d{2}$/.test(parsed.eveTime) ? parsed.eveTime : DEFAULT_NOTIFY_PREFS.eveTime,
      scope: parsed.scope === 'major' ? 'major' : 'all',
    };
  } catch {
    return { ...DEFAULT_NOTIFY_PREFS };
  }
}

export function saveNotifyPrefs(prefs) {
  const clean = {
    enabled: Boolean(prefs.enabled),
    time: /^\d{2}:\d{2}$/.test(prefs.time) ? prefs.time : DEFAULT_NOTIFY_PREFS.time,
    eveEnabled: Boolean(prefs.eveEnabled),
    eveTime: /^\d{2}:\d{2}$/.test(prefs.eveTime) ? prefs.eveTime : DEFAULT_NOTIFY_PREFS.eveTime,
    scope: prefs.scope === 'major' ? 'major' : 'all',
  };
  try {
    localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(clean));
  } catch {}
  syncStateToServiceWorker(clean, { checkNow: false });
  rescheduleForegroundTimers(clean);
  return clean;
}

function loadSentMap() {
  try {
    const raw = localStorage.getItem(STORAGE_SENT_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveSentMap(map) {
  const cutoff = Date.now() - 60 * 24 * 60 * 60 * 1000;
  const pruned = {};
  for (const [k, ts] of Object.entries(map)) {
    if (typeof ts === 'number' && ts >= cutoff) pruned[k] = ts;
  }
  try {
    localStorage.setItem(STORAGE_SENT_KEY, JSON.stringify(pruned));
  } catch {}
}

export function getVietnamNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());

  const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
    second: get('second'),
  };
}

function addDaysUtc(year, month, day, delta) {
  const d = new Date(Date.UTC(year, month - 1, day + delta));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function toIso({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function toMd({ month, day }) {
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function toDdMm({ month, day }) {
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

function parseMinutes(hhmm, fallback) {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

export function matchesNotifyScope(entry, scope = 'all') {
  if (!entry) return false;
  if (scope === 'major') {
    return entry.capRank === 'Lễ trọng' || entry.capRank === 'Lễ kính' || !entry.capRank;
  }
  return true;
}

export function countFeastsInScope(scope = 'all') {
  return CAPUCHIN_ANNUAL_FEASTS.filter((f) => matchesNotifyScope(f, scope)).length;
}

/**
 * Lấy danh sách N ngày Lễ & Kỷ niệm Dòng Capuchin VN sắp tới tính từ hôm nay (giờ VN),
 * tự động cuốn sang năm sau khi qua cuối năm — hoạt động cho mọi năm.
 */
export function getUpcomingCapuchinFeasts(count = 4, scope = 'all') {
  const now = getVietnamNow();
  const todayUtc = Date.UTC(now.year, now.month - 1, now.day);
  const candidates = [];

  for (const entry of CAPUCHIN_ANNUAL_FEASTS) {
    if (!matchesNotifyScope(entry, scope)) continue;
    let targetYear = now.year;
    let eventUtc = Date.UTC(targetYear, entry.month - 1, entry.day);
    if (eventUtc < todayUtc) {
      targetYear += 1;
      eventUtc = Date.UTC(targetYear, entry.month - 1, entry.day);
    }
    if (entry.sinceYear && targetYear < entry.sinceYear) continue;
    const daysUntil = Math.round((eventUtc - todayUtc) / 86400000);
    candidates.push({
      ...entry,
      year: targetYear,
      iso: toIso({ year: targetYear, month: entry.month, day: entry.day }),
      ddmm: `${String(entry.day).padStart(2, '0')}/${String(entry.month).padStart(2, '0')}`,
      daysUntil,
    });
  }

  candidates.sort((a, b) => a.daysUntil - b.daysUntil);
  return candidates.slice(0, count);
}

async function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !isSecureWebContext()) {
    return null;
  }
  try {
    swRegistration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    return swRegistration;
  } catch (err) {
    console.warn('Service Worker registration skipped:', err?.message || err);
    return null;
  }
}

async function syncStateToServiceWorker(prefs, { checkNow = false } = {}) {
  try {
    const reg = swRegistration || (await registerServiceWorker());
    const worker = reg?.active || reg?.waiting || reg?.installing || navigator.serviceWorker?.controller;
    if (worker) {
      worker.postMessage({
        type: 'SYNC_NOTIFY_STATE',
        prefs,
        feasts: CAPUCHIN_ANNUAL_FEASTS,
        checkNow,
      });
    }
  } catch {}
}

async function registerPeriodicSyncIfSupported(enabled) {
  try {
    const reg = swRegistration || (await registerServiceWorker());
    if (!reg || !('periodicSync' in reg)) return false;
    if (!enabled) {
      await reg.periodicSync.unregister('capuchin-feast-check').catch(() => {});
      return false;
    }
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'periodic-background-sync' }).catch(() => null);
      if (status && status.state !== 'granted') return false;
    }
    await reg.periodicSync.register('capuchin-feast-check', {
      minInterval: 6 * 60 * 60 * 1000, // 6 giờ
    });
    return true;
  } catch {
    return false;
  }
}

async function dispatchOsNotification({ title, body, tag, iso }) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return false;
  }
  const url = iso ? `./?date=${iso}` : './';

  // Ưu tiên ServiceWorkerRegistration.showNotification (bắt buộc trên Android Chrome & iOS PWA)
  try {
    const reg = swRegistration || (await registerServiceWorker());
    if (reg?.showNotification) {
      await reg.showNotification(title, {
        body,
        icon: ICON_URL,
        badge: ICON_URL,
        tag: tag || `capuchin-${Date.now()}`,
        renotify: true,
        data: { url, iso: iso || '' },
      });
      return true;
    }
  } catch {}

  // Fallback trên desktop nếu Service Worker chưa sẵn sàng
  try {
    const notif = new Notification(title, {
      body,
      icon: ICON_URL,
      tag: tag || `capuchin-${Date.now()}`,
    });
    notif.onclick = () => {
      window.focus();
      if (iso) {
        window.dispatchEvent(new CustomEvent('capuchin-open-date', { detail: { iso } }));
      }
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

export async function checkAndNotifyDueFeasts(prefsArg) {
  const prefs = prefsArg || loadNotifyPrefs();
  if (!prefs.enabled) return 0;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return 0;

  const now = getVietnamNow();
  const nowMin = now.hour * 60 + now.minute;
  const dayTargetMin = parseMinutes(prefs.time, 6 * 60);
  const eveTargetMin = parseMinutes(prefs.eveTime, 20 * 60);
  const sent = loadSentMap();
  let count = 0;

  // 1. Kiểm tra lễ/kỷ niệm hôm nay
  const todayIso = toIso(now);
  const todayMd = toMd(now);
  const todayKey = `day:${todayIso}`;
  const todayFeast = CAPUCHIN_ANNUAL_FEASTS.find((f) => f.md === todayMd);
  if (
    todayFeast &&
    (!todayFeast.sinceYear || now.year >= todayFeast.sinceYear) &&
    matchesNotifyScope(todayFeast, prefs.scope) &&
    nowMin >= dayTargetMin &&
    !sent[todayKey]
  ) {
    const title = todayFeast.capRank
      ? `✦ Lễ Dòng Capuchin (${toDdMm(now)}) • ${todayFeast.capRank}`
      : `✦ Kỷ niệm Dòng Capuchin VN (${toDdMm(now)})`;
    const ok = await dispatchOsNotification({
      title,
      body: todayFeast.items.join('\n'),
      tag: `capuchin-day-${todayIso}`,
      iso: todayIso,
    });
    if (ok) {
      sent[todayKey] = Date.now();
      count += 1;
    }
  }

  // 2. Kiểm tra nhắc trước 1 ngày vào buổi tối
  if (prefs.eveEnabled) {
    const tomorrow = addDaysUtc(now.year, now.month, now.day, 1);
    const tomorrowIso = toIso(tomorrow);
    const tomorrowMd = toMd(tomorrow);
    const eveKey = `eve:${tomorrowIso}`;
    const tomorrowFeast = CAPUCHIN_ANNUAL_FEASTS.find((f) => f.md === tomorrowMd);
    if (
      tomorrowFeast &&
      (!tomorrowFeast.sinceYear || tomorrow.year >= tomorrowFeast.sinceYear) &&
      matchesNotifyScope(tomorrowFeast, prefs.scope) &&
      nowMin >= eveTargetMin &&
      !sent[eveKey]
    ) {
      const rankPrefix = tomorrowFeast.capRank ? `[${tomorrowFeast.capRank}] ` : '';
      const ok = await dispatchOsNotification({
        title: `✦ Ngày mai (${toDdMm(tomorrow)}) • Lễ & Kỷ niệm Capuchin`,
        body: `${rankPrefix}${tomorrowFeast.items.join(' • ')}`,
        tag: `capuchin-eve-${tomorrowIso}`,
        iso: tomorrowIso,
      });
      if (ok) {
        sent[eveKey] = Date.now();
        count += 1;
      }
    }
  }

  if (count > 0) saveSentMap(sent);
  return count;
}

function clearForegroundTimers() {
  for (const id of schedulerTimers) clearTimeout(id);
  schedulerTimers = [];
}

function rescheduleForegroundTimers(prefs) {
  clearForegroundTimers();
  if (!prefs?.enabled) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

  const now = getVietnamNow();
  const nowSec = now.hour * 3600 + now.minute * 60 + now.second;
  const targets = [parseMinutes(prefs.time, 6 * 60) * 60];
  if (prefs.eveEnabled) targets.push(parseMinutes(prefs.eveTime, 20 * 60) * 60);

  for (const targetSec of targets) {
    const deltaMs = (targetSec - nowSec) * 1000;
    if (deltaMs > 1000 && deltaMs <= 24 * 3600 * 1000) {
      const timerId = setTimeout(() => {
        checkAndNotifyDueFeasts();
      }, deltaMs + 1500);
      schedulerTimers.push(timerId);
    }
  }
}

export async function enableCapuchinNotifications(currentPrefs) {
  const caps = getNotificationCapabilities();
  if (caps.iosNeedsHomeScreen) {
    return { ok: false, reason: 'ios-homescreen' };
  }
  if (!caps.supported) {
    return { ok: false, reason: 'unsupported' };
  }
  if (Notification.permission === 'denied') {
    return { ok: false, reason: 'denied' };
  }

  let perm = Notification.permission;
  if (perm !== 'granted') {
    perm = await Notification.requestPermission();
  }
  if (perm !== 'granted') {
    return { ok: false, reason: perm === 'denied' ? 'denied' : 'dismissed' };
  }

  const nextPrefs = saveNotifyPrefs({ ...currentPrefs, enabled: true });
  await registerServiceWorker();
  await syncStateToServiceWorker(nextPrefs, { checkNow: false });
  const periodicOk = await registerPeriodicSyncIfSupported(true);

  const sentDue = await checkAndNotifyDueFeasts(nextPrefs);
  if (sentDue === 0) {
    const [nextFeast] = getUpcomingCapuchinFeasts(1, nextPrefs.scope);
    const body = nextFeast
      ? nextFeast.daysUntil === 0
        ? `Hôm nay (${nextFeast.ddmm}): ${nextFeast.items.join(' • ')}`
        : `Lễ sắp tới (${nextFeast.ddmm}, còn ${nextFeast.daysUntil} ngày): ${nextFeast.items.join(' • ')}`
      : 'Bạn sẽ nhận nhắc nhở vào các ngày Lễ & Kỷ niệm Dòng Capuchin VN hằng năm.';
    await dispatchOsNotification({
      title: '✦ Đã bật thông báo Lịch Capuchin VN',
      body,
      tag: 'capuchin-welcome',
      iso: nextFeast?.iso || '',
    });
  }

  return { ok: true, prefs: nextPrefs, periodicOk };
}

export async function disableCapuchinNotifications(currentPrefs) {
  const nextPrefs = saveNotifyPrefs({ ...currentPrefs, enabled: false });
  clearForegroundTimers();
  await registerPeriodicSyncIfSupported(false);
  return nextPrefs;
}

export async function sendTestCapuchinNotification(currentPrefs) {
  const caps = getNotificationCapabilities();
  if (caps.iosNeedsHomeScreen) return { ok: false, reason: 'ios-homescreen' };
  if (!caps.supported) return { ok: false, reason: 'unsupported' };

  let perm = Notification.permission;
  if (perm === 'default') {
    perm = await Notification.requestPermission();
  }
  if (perm !== 'granted') {
    return { ok: false, reason: perm === 'denied' ? 'denied' : 'dismissed' };
  }

  const [nextFeast] = getUpcomingCapuchinFeasts(1, currentPrefs?.scope || 'all');
  const title = nextFeast
    ? nextFeast.daysUntil === 0
      ? `✦ Hôm nay (${nextFeast.ddmm}) • ${nextFeast.capRank || 'Kỷ niệm Dòng Capuchin VN'}`
      : `✦ Thử thông báo • Sắp tới ${nextFeast.ddmm} (${nextFeast.capRank || 'Kỷ niệm Dòng'})`
    : '✦ Thử thông báo • Lịch Capuchin VN';
  const body = nextFeast
    ? `${nextFeast.items.join('\n')}${nextFeast.daysUntil > 0 ? `\n(Còn ${nextFeast.daysUntil} ngày nữa — nhấn để xem chi tiết)` : ''}`
    : 'Hệ thống thông báo ngày lễ Dòng Capuchin VN hoạt động bình thường!';

  const ok = await dispatchOsNotification({
    title,
    body,
    tag: `capuchin-test-${Date.now()}`,
    iso: nextFeast?.iso || '',
  });
  return { ok, reason: ok ? 'sent' : 'failed' };
}

function escapeIcsText(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Tạo và tải tệp lịch chuẩn RFC 5545 (.ics) lặp hằng năm (RRULE:FREQ=YEARLY)
 * kèm chuông nhắc (VALARM) cho iPhone/Android/Google Calendar — đảm bảo báo ngay cả khi đóng hẳn trình duyệt.
 */
export function buildCapuchinIcsContent(prefs) {
  const now = getVietnamNow();
  const baseYear = now.year;
  const scope = prefs?.scope || 'all';
  const [hStr, mStr] = (prefs?.time || '06:00').split(':');
  const morningH = Number(hStr) || 6;
  const morningM = Number(mStr) || 0;
  const eveEnabled = prefs?.eveEnabled !== false;
  const [ehStr, emStr] = (prefs?.eveTime || '20:00').split(':');
  const eveH = Number(ehStr) || 20;
  const eveM = Number(emStr) || 0;
  const eveOffsetMin = Math.max(60, 24 * 60 - (eveH * 60 + eveM));

  const stamp = `${now.year}${pad2(now.month)}${pad2(now.day)}T${pad2(now.hour)}${pad2(now.minute)}00Z`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Capuchin Vietnam//Lich Capuchin VN Hang Nam//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Lễ & Kỷ niệm Dòng Capuchin VN (Hằng năm)',
    'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
  ];

  for (const entry of CAPUCHIN_ANNUAL_FEASTS) {
    if (!matchesNotifyScope(entry, scope)) continue;
    const startYear = entry.sinceYear && entry.sinceYear > baseYear ? entry.sinceYear : baseYear;
    const dtStart = `${startYear}${pad2(entry.month)}${pad2(entry.day)}`;
    const nextDay = addDaysUtc(startYear, entry.month, entry.day, 1);
    const dtEnd = `${nextDay.year}${pad2(nextDay.month)}${pad2(nextDay.day)}`;
    const summaryPrefix = entry.capRank ? `[${entry.capRank}] ` : '[Kỷ niệm Dòng] ';
    const summary = `✦ ${summaryPrefix}${entry.items[0]}`;
    const desc = [
      ...entry.items,
      '',
      'Lịch Phụng Vụ & Dòng Anh Em Hèn Mọn Capuchin Việt Nam — Pace e Bene',
      'https://laterani.github.io/lich/',
    ].join('\n');

    lines.push(
      'BEGIN:VEVENT',
      `UID:capuchin-vn-${entry.md}@laterani.github.io`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dtStart}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      'RRULE:FREQ=YEARLY',
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      'CATEGORIES:Capuchin,Phụng Vụ',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(summary)}`,
      `TRIGGER:PT${morningH}H${morningM}M`,
      'END:VALARM',
    );

    if (eveEnabled) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText(`Ngày mai: ${summary}`)}`,
        `TRIGGER:-PT${eveOffsetMin}M`,
        'END:VALARM',
      );
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

export function downloadCapuchinIcs(prefs) {
  const ics = buildCapuchinIcsContent(prefs);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Lich-Capuchin-VN-Hang-Nam.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function initCapuchinNotifications({ onOpenDate } = {}) {
  const prefs = loadNotifyPrefs();

  // Nhận sự kiện từ Service Worker khi người dùng nhấn vào thông báo
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'OPEN_CAPUCHIN_DATE' && event.data.iso && onOpenDate) {
        onOpenDate(event.data.iso);
      }
    });
  }
  window.addEventListener('capuchin-open-date', (event) => {
    if (event.detail?.iso && onOpenDate) {
      onOpenDate(event.detail.iso);
    }
  });

  await registerServiceWorker();
  await syncStateToServiceWorker(prefs, { checkNow: false });

  if (prefs.enabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    await registerPeriodicSyncIfSupported(true);
    await checkAndNotifyDueFeasts(prefs);
    rescheduleForegroundTimers(prefs);
  }

  // Kiểm tra lại mỗi khi quay lại ứng dụng hoặc định kỳ 10 phút khi tab đang mở
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const p = loadNotifyPrefs();
      if (p.enabled) {
        checkAndNotifyDueFeasts(p);
        rescheduleForegroundTimers(p);
      }
    }
  });

  if (!periodicIntervalId) {
    periodicIntervalId = setInterval(() => {
      const p = loadNotifyPrefs();
      if (p.enabled) checkAndNotifyDueFeasts(p);
    }, 10 * 60 * 1000);
  }
}
