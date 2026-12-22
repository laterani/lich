import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractDailyLinksFromHome, parseDailyArticleHtml } from '../utils/loichua-parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'data', 'loichua');
const HOME_URL = 'https://loichuahomnay.vn/';

fs.mkdirSync(OUT_DIR, { recursive: true });

async function fetchHtml(url, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; CapuchinVNCalendarBot/1.0; +https://laterani.github.io/lich/)',
          'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.5',
        },
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      console.warn(`Attempt ${i}/${attempts} failed for ${url}: ${err.message}`);
      if (i < attempts) await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
  throw lastErr;
}

function getVietnamTodayIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function updateMonthlyBundle(parsed) {
  if (!parsed?.dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(parsed.dateIso)) return;
  const monthKey = parsed.dateIso.slice(0, 7); // YYYY-MM
  const bundlePath = path.join(OUT_DIR, `${monthKey}.json`);
  const isTrackedRange = monthKey === '2026-12' || /^20(27|28|29|30)-/.test(monthKey);
  if (!isTrackedRange && !fs.existsSync(bundlePath)) return;
  let bundle = {};
  if (fs.existsSync(bundlePath)) {
    try {
      bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
    } catch {}
  }
  bundle[parsed.dateIso] = {
    ...parsed,
    sourceDateIso: parsed.dateIso,
    isExactYear: true,
  };
  fs.writeFileSync(bundlePath, JSON.stringify(bundle), 'utf8');
  console.log(`  Updated exact entry inside ${monthKey}.json`);
}

async function main() {
  console.log('Fetching homepage:', HOME_URL);
  const homeHtml = await fetchHtml(HOME_URL);
  const discovered = extractDailyLinksFromHome(homeHtml);
  console.log(`Discovered ${discovered.length} daily reading links on homepage.`);

  const todayIso = getVietnamTodayIso();
  const toProcess = discovered.slice(0, 7);

  let syncedCount = 0;
  for (const item of toProcess) {
    const outPath = path.join(OUT_DIR, `${item.dateIso}.json`);
    const isFreshWindow = item.dateIso >= todayIso;
    if (fs.existsSync(outPath) && !isFreshWindow) {
      console.log(`Skip cached past date ${item.dateIso}`);
      continue;
    }

    try {
      console.log(`Syncing ${item.dateIso} -> ${item.url}`);
      const html = await fetchHtml(item.url);
      const parsed = parseDailyArticleHtml(html, {
        dateIso: item.dateIso,
        sourceUrl: item.url,
      });

      if (!parsed.gospel && parsed.readings.length === 0) {
        console.warn(`Warning: empty reading content for ${item.dateIso}, skipping write.`);
        continue;
      }

      fs.writeFileSync(outPath, JSON.stringify(parsed, null, 2), 'utf8');
      updateMonthlyBundle(parsed);
      syncedCount += 1;
      console.log(
        `  OK ${item.dateIso}: ${parsed.readings.length} readings, gospel=${Boolean(parsed.gospel)}, reflections=${parsed.reflections.length}`,
      );
      await new Promise((r) => setTimeout(r, 400));
    } catch (err) {
      console.error(`Failed ${item.dateIso}: ${err.message}`);
    }
  }

  // Rebuild manifest data/loichua/latest.json
  const files = fs
    .readdirSync(OUT_DIR)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort((a, b) => b.localeCompare(a));

  const available = [];
  const featured = {};

  for (let i = 0; i < files.length; i++) {
    const raw = fs.readFileSync(path.join(OUT_DIR, files[i]), 'utf8');
    const doc = JSON.parse(raw);
    available.push({
      dateIso: doc.dateIso,
      title: doc.title,
      shortTitle: doc.shortTitle,
      sourceUrl: doc.sourceUrl,
      leadQuote: doc.leadQuote,
      reflectionCount: doc.reflections?.length || 0,
    });
    if (i < 3) {
      featured[doc.dateIso] = doc;
    }
  }

  const latestManifest = {
    updatedAt: new Date().toISOString(),
    vietnamTodayIso: todayIso,
    source: HOME_URL,
    totalArchived: available.length,
    hasFull2027Bundles: fs.existsSync(path.join(OUT_DIR, '2027-01.json')),
    available,
    featured,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'latest.json'), JSON.stringify(latestManifest, null, 2), 'utf8');
  console.log(`Done! Synced ${syncedCount} file(s). Total live-synced dates: ${available.length}.`);
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
