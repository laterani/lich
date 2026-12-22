// Service Worker — Lịch Phụng Vụ & Dòng Capuchin Việt Nam
// Đảm nhiệm: Thông báo đẩy ngày lễ & kỷ niệm Dòng Capuchin VN (hằng năm),
// Periodic Background Sync, Web Push và điều hướng trực tiếp khi nhấn thông báo.

const DB_NAME = 'capuchin-notify-db';
const DB_STORE = 'kv';
const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';
const ICON_URL = './assets/logos/icon-192.png?v=2';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readKv(key) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

async function writeKv(key, value) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    return false;
  }
}

function getVietnamNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());

  const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour') % 24;
  const minute = get('minute');
  return { year, month, day, hour, minute };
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

function parseTimeMinutes(hhmm, fallbackMinutes) {
  if (typeof hhmm !== 'string') return fallbackMinutes;
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMinutes;
  return Number(m[1]) * 60 + Number(m[2]);
}

function matchesScope(entry, scope) {
  if (!entry) return false;
  if (scope === 'major') {
    return entry.capRank === 'Lễ trọng' || entry.capRank === 'Lễ kính' || !entry.capRank;
  }
  return true;
}

function findFeastForDate(feasts, dateParts, scope) {
  const md = toMd(dateParts);
  const entry = feasts.find((f) => f.md === md);
  if (!entry) return null;
  if (entry.sinceYear && dateParts.year < entry.sinceYear) return null;
  if (!matchesScope(entry, scope)) return null;
  return entry;
}

async function checkAndNotifyDueFeasts() {
  const [prefs, feasts, sentRaw] = await Promise.all([
    readKv('prefs'),
    readKv('feasts'),
    readKv('sent'),
  ]);

  if (!prefs?.enabled || !Array.isArray(feasts) || feasts.length === 0) {
    return { sentCount: 0 };
  }

  const now = getVietnamNow();
  const nowMinutes = now.hour * 60 + now.minute;
  const dayTargetMinutes = parseTimeMinutes(prefs.time, 6 * 60);
  const eveTargetMinutes = parseTimeMinutes(prefs.eveTime, 20 * 60);
  const scope = prefs.scope || 'all';
  const sent = sentRaw && typeof sentRaw === 'object' ? { ...sentRaw } : {};
  let sentCount = 0;

  // 1. Nhắc ngày lễ/kỷ niệm hôm nay
  const todayIso = toIso(now);
  const todayKey = `day:${todayIso}`;
  const todayFeast = findFeastForDate(feasts, now, scope);
  if (todayFeast && nowMinutes >= dayTargetMinutes && !sent[todayKey]) {
    const titlePrefix = todayFeast.capRank
      ? `✦ Lễ Dòng Capuchin (${toDdMm(now)}) • ${todayFeast.capRank}`
      : `✦ Kỷ niệm Dòng Capuchin VN (${toDdMm(now)})`;
    await self.registration.showNotification(titlePrefix, {
      body: todayFeast.items.join('\n'),
      icon: ICON_URL,
      badge: ICON_URL,
      tag: `capuchin-day-${todayIso}`,
      renotify: false,
      data: { url: `./?date=${todayIso}`, iso: todayIso },
    });
    sent[todayKey] = Date.now();
    sentCount += 1;
  }

  // 2. Nhắc trước 1 ngày vào buổi tối (nếu bật)
  if (prefs.eveEnabled) {
    const tomorrow = addDaysUtc(now.year, now.month, now.day, 1);
    const tomorrowIso = toIso(tomorrow);
    const eveKey = `eve:${tomorrowIso}`;
    const tomorrowFeast = findFeastForDate(feasts, tomorrow, scope);
    if (tomorrowFeast && nowMinutes >= eveTargetMinutes && !sent[eveKey]) {
      const rankPrefix = tomorrowFeast.capRank ? `[${tomorrowFeast.capRank}] ` : '';
      await self.registration.showNotification(
        `✦ Ngày mai (${toDdMm(tomorrow)}) • Lễ & Kỷ niệm Capuchin`,
        {
          body: `${rankPrefix}${tomorrowFeast.items.join(' • ')}`,
          icon: ICON_URL,
          badge: ICON_URL,
          tag: `capuchin-eve-${tomorrowIso}`,
          renotify: false,
          data: { url: `./?date=${tomorrowIso}`, iso: tomorrowIso },
        },
      );
      sent[eveKey] = Date.now();
      sentCount += 1;
    }
  }

  if (sentCount > 0) {
    const cutoff = Date.now() - 60 * 24 * 60 * 60 * 1000;
    for (const [k, ts] of Object.entries(sent)) {
      if (typeof ts !== 'number' || ts < cutoff) delete sent[k];
    }
    await writeKv('sent', sent);
  }

  return { sentCount };
}

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'SYNC_NOTIFY_STATE') {
    event.waitUntil(
      (async () => {
        if (msg.prefs) await writeKv('prefs', msg.prefs);
        if (Array.isArray(msg.feasts)) await writeKv('feasts', msg.feasts);
        if (msg.checkNow) await checkAndNotifyDueFeasts();
      })(),
    );
  } else if (msg.type === 'CHECK_NOW') {
    event.waitUntil(checkAndNotifyDueFeasts());
  } else if (msg.type === 'SHOW_NOTIFICATION' && msg.payload) {
    const { title, body, tag, iso, url } = msg.payload;
    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon: ICON_URL,
        badge: ICON_URL,
        tag: tag || `capuchin-instant-${Date.now()}`,
        renotify: true,
        data: { url: url || (iso ? `./?date=${iso}` : './'), iso: iso || '' },
      }),
    );
  }
});

// Periodic Background Sync (Chrome/Edge PWA trên Android & Desktop)
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'capuchin-feast-check') {
    event.waitUntil(checkAndNotifyDueFeasts());
  }
});

// Chuẩn bị sẵn cho Web Push server-side (nếu tích hợp VAPID sau này)
self.addEventListener('push', (event) => {
  let payload = {
    title: '✦ Lễ & Kỷ niệm Dòng Capuchin VN',
    body: 'Mở Lịch Capuchin Việt Nam để xem chi tiết ngày lễ hôm nay.',
    url: './',
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: ICON_URL,
      badge: ICON_URL,
      tag: payload.tag || 'capuchin-web-push',
      data: { url: payload.url || './', iso: payload.iso || '' },
    }),
  );
});

// Khi người dùng nhấn vào thông báo -> mở đúng ngày lễ đó trên web app
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = new URL(data.url || './', self.registration.scope).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          if (data.iso) {
            client.postMessage({ type: 'OPEN_CAPUCHIN_DATE', iso: data.iso });
          }
          await client.focus();
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
