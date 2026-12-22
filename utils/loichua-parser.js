// Shared HTML parser for https://loichuahomnay.vn/
// Runs identically in Node.js (GitHub Actions daily sync) and Browser (optional live refresh).

const NAMED_ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sbquo: '‚', bdquo: '„',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·',
  ensp: ' ', emsp: ' ', thinsp: ' ', lrm: '', rlm: '', shy: '',
  frac14: '¼', frac12: '½', frac34: '¾', dagger: '†', Dagger: '‡',
  ETH: 'Đ', eth: 'đ',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Aring: 'Å',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å',
  Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë',
  egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë',
  Igrave: 'Ì', Iacute: 'Í', Icirc: 'Î', Iuml: 'Ï',
  igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï',
  Ograve: 'Ò', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö',
  ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö',
  Ugrave: 'Ù', Uacute: 'Ú', Ucirc: 'Û', Uuml: 'Ü',
  ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü',
  Yacute: 'Ý', yacute: 'ý', yuml: 'ÿ',
  Ccedil: 'Ç', ccedil: 'ç', Ntilde: 'Ñ', ntilde: 'ñ',
  laquo: '«', raquo: '»', copy: '©', reg: '®', deg: '°',
};

export function decodeHtmlEntities(str) {
  if (!str) return '';
  const decodeOnce = (s) =>
    s
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const cp = parseInt(hex, 16);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
      })
      .replace(/&#(\d+);/g, (_, dec) => {
        const cp = parseInt(dec, 10);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
      })
      .replace(/&([a-zA-Z0-9]+);/g, (full, name) => (name in NAMED_ENTITIES ? NAMED_ENTITIES[name] : full));
  return decodeOnce(decodeOnce(str)).replace(/[\u200e\u200f\u00ad]/g, '').normalize('NFC');
}

export function extractDailyLinksFromHome(html) {
  const seen = new Map();
  const re = /href=["']((?:https?:\/\/loichuahomnay\.vn)?\/loi-chua-ngay-(\d{2})(\d{2})(\d{4})[^"']*)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    let href = m[1];
    const dd = m[2];
    const mm = m[3];
    const yyyy = m[4];
    const dateIso = `${yyyy}-${mm}-${dd}`;
    if (href.startsWith('/')) href = `https://loichuahomnay.vn${href}`;
    else if (href.startsWith('http://')) href = href.replace('http://', 'https://');
    if (!seen.has(dateIso)) {
      seen.set(dateIso, { dateIso, url: href });
    }
  }
  return Array.from(seen.values()).sort((a, b) => b.dateIso.localeCompare(a.dateIso));
}

function extractCtmaBlock(html) {
  const startRe = /<div\b[^>]*class=["'][^"']*\bctma\b[^"']*["'][^>]*>/i;
  const match = startRe.exec(html);
  if (!match) return '';

  const contentStart = match.index + match[0].length;
  const tagRe = /<\/?div\b[^>]*>/gi;
  tagRe.lastIndex = contentStart;
  let depth = 1;
  let endIndex = html.length;
  let t;
  while ((t = tagRe.exec(html)) !== null) {
    if (t[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) {
        endIndex = t.index;
        break;
      }
    } else {
      depth += 1;
    }
  }
  let block = html.slice(contentStart, endIndex);
  // Extra guard if markup inside article had unbalanced divs
  for (const stop of ['Bài Liên Quan', 'Cùng Chuyên Mục', 'fb-comments', 'tags-post']) {
    const idx = block.indexOf(stop);
    if (idx > 200) block = block.slice(0, idx);
  }
  return block;
}

const PROMO_LINE_RE = /(\(Xem Ngay\)|Lần Hạt Mân Côi Hôm Nay|Các Ngày Lễ Trọng Công Giáo|Lời Chúa Mỗi Ngày\s*-\s*Bài Đọc|Xem thêm\s*:|loichuahomnay\.vn|Đọc Kinh Mân Côi Hôm Nay|Kinh Lòng Chúa Thương Xót.*Xem Ngay|Bài Đọc Hôm Nay\s*$|Tin Mừng Hôm Nay\s*$|^Nguồn\s*:\s*(?:Ủy\s*ban\s*Thánh\s*Kinh|HĐGMVN))/i;

const REFLECTION_BANNER_RE = /^Suy\s*Niệm\s*Hôm\s*Nay\s*$/i;
const POST_GOSPEL_RUBRIC_STOP_RE = /^(Ca\s*hiệp\s*lễ|Lời\s*nguyện\s*trên\s*lễ\s*vật|Lời\s*nguyện\s*hiệp\s*lễ)(?=$|[\s:–.,;()-])/i;
const END_OF_GOSPEL_ACCLAMATION_RE = /^(Đó\s*là\s*lời\s*Chúa|Lời\s*Chúa\s*Kitô)\.?\s*$/i;
const ALTERNATE_GOSPEL_RE = /^(Hoặc|Bài\s*đọc\s*ngắn|Tin\s*Mừng|Phúc\s*Âm)(?=$|[\s:–.,;()-])/i;

function htmlToCleanLines(blockHtml) {
  const stripped = blockHtml
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<ins\b[\s\S]*?<\/ins>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/<blockquote[^>]*>\s*<h2[^>]*>(?:Bài Đọc Hôm Nay|Tin Mừng Hôm Nay)\s*<\/h2>\s*<\/blockquote>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const decoded = decodeHtmlEntities(stripped);
  const rawLines = decoded.split(/\r?\n/);
  const lines = [];
  for (const raw of rawLines) {
    const line = raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (PROMO_LINE_RE.test(line)) continue;
    // Skip duplicate consecutive identical lines
    if (lines.length && lines[lines.length - 1] === line) continue;
    lines.push(line);
  }
  return lines;
}

function classifyHeading(line, { inReflections, hasGospel }) {
  // 1. Explicit "Suy Niệm Hôm Nay" section banner
  if (REFLECTION_BANNER_RE.test(line)) {
    return { kind: 'reflection_Divider' };
  }

  // 2. Post-Gospel Mass antiphon rubrics (e.g. "Ca hiệp lễ") end Gospel without polluting it
  if (hasGospel && !inReflections && POST_GOSPEL_RUBRIC_STOP_RE.test(line) && line.length < 60) {
    return { kind: 'stop_gospel' };
  }

  // 3. Explicit Suy niệm / Bài giảng / Giáo lý / Chia sẻ / Tìm hiểu headings
  if (line.length < 165) {
    if (/^(?:(?:\d+|[IVX]+)[\.\)]\s*)?(Suy\s*ni\s*ệm|Bài\s*giảng|Giáo\s*lý\s*cho\s*bài\s*giảng|Giáo\s*lý\s*Hội\s*Thánh|Chia\s*sẻ|Gợi\s*ý\s*suy\s*niệm|Tìm\s*hiểu\s*Tin\s*Mừng|Chú\s*giải)(?=$|[\s:–.,;()!?-])/i.test(line)) {
      return { kind: 'reflection', heading: line.replace(/^Suy\s*ni\s*ệm/i, 'Suy niệm') };
    }
    // Prayer heading right after Gospel (only starts new section if not already inside a reflection)
    if (hasGospel && !inReflections && /^(?:(?:\d+|[IVX]+)[\.\)]\s*)?Cầu\s*nguy\s*ện\s*[:–-]?$/i.test(line)) {
      return { kind: 'reflection', heading: 'Cầu nguyện' };
    }
    // Bilingual study notes right after Gospel ("Interesting Details", "Chi Tiết Hay")
    if (hasGospel && !inReflections && /^(Interesting\s*Details|Chi\s*Tiết\s*Hay)(?=$|[\s:–.,;()-])/i.test(line)) {
      return { kind: 'reflection', heading: 'Tìm hiểu & Chi tiết Tin Mừng', keepFirstLine: true };
    }
    // Pope / Magisterium homily heading right after Gospel ("Đức Phanxicô:")
    if (hasGospel && /^(Đức\s*Phanxicô|Đức\s*Thánh\s*Cha|Đức\s*Giáo\s*Hoàng|ĐTC\s*Phanxicô)\s*[:–-]/i.test(line)) {
      return { kind: 'reflection', heading: line.replace(/\s*:\s*$/, '') };
    }
    // Catechism numbered block directly after Gospel when banner was omitted ("Số 577-582: ...")
    if (hasGospel && !inReflections && /^Số\s*\d{1,4}(?:\s*[-–,]\s*\d{1,4})*\s*:/i.test(line)) {
      return { kind: 'reflection', heading: 'Giáo lý cho bài giảng', keepFirstLine: true };
    }
    // Secondary Vigil Mass block appended at bottom of Feast day (e.g. 15/08 "LỄ VỌNG")
    if (hasGospel && /^(LỄ\s*VỌNG|THÁNH\s*LỄ\s*VỌNG)(?=$|[\s:–.,;()-])/i.test(line)) {
      return { kind: 'reflection', heading: line };
    }
  }

  // Catechism paragraph ("2709. Cầu nguyện chiêm niệm là gì?...") directly after Gospel
  if (hasGospel && !inReflections && /^\d{3,4}\.\s+\S/.test(line)) {
    return { kind: 'reflection', heading: 'Giáo lý Hội Thánh Công Giáo', keepFirstLine: true };
  }

  // 4. Never re-classify commentary prose or catechism summary tables as Scripture once Gospel or Reflections started
  if (inReflections || hasGospel || line.length >= 95) return null;

  if (/^BÀI ĐỌC\s*(I{1,2}|1|2)\s*($|[:–-]|\(|\s+[1-3]?[A-ZĐ][a-zà-ỹ]{0,4}\s*\d)/i.test(line)) return { kind: 'reading', key: 'bd' };
  if (/^ĐÁP CA\s*($|[:–-]|\(|\s*Tv\s*\d)/i.test(line)) return { kind: 'reading', key: 'dapca' };
  if (/^(TUNG HÔ TIN MỪNG|ALLELUIA|CÂU XƯỚNG TRƯỚC TIN MỪNG)\s*($|[:–-]|\(|\s+[1-3]?[A-ZĐ][a-zà-ỹ]{0,4}\s*\d)/i.test(line)) return { kind: 'reading', key: 'alleluia' };
  if (/^(TIN MỪNG|PHÚC ÂM)\s*($|[:–-]|\(|\s*(Mt|Mc|Lc|Ga)\s*\d)/i.test(line)) return { kind: 'gospel', key: 'gospel' };
  return null;
}

export function parseDailyArticleHtml(html, { dateIso, sourceUrl }) {
  const titleMatch =
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html) ||
    /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) ||
    /<title>([\s\S]*?)<\/title>/i.exec(html);

  const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : `Lời Chúa ngày ${dateIso}`;

  const ctma = extractCtmaBlock(html);
  const lines = ctma ? htmlToCleanLines(ctma) : [];

  const leadLines = [];
  const readings = [];
  let gospel = null;
  const reflections = [];

  let currentBucket = null; // { heading, paragraphs }
  let inReflections = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cls = classifyHeading(line, {
      inReflections,
      hasGospel: Boolean(gospel),
    });

    if (cls) {
      if (cls.kind === 'reflection_Divider') {
        inReflections = true;
        currentBucket = null;
        continue;
      }
      if (cls.kind === 'stop_gospel') {
        inReflections = true;
        currentBucket = null;
        continue;
      }
      const section = {
        heading: cls.heading || line,
        paragraphs: cls.keepFirstLine ? [line] : [],
      };
      if (cls.kind === 'reading') {
        readings.push(section);
      } else if (cls.kind === 'gospel') {
        gospel = section;
      } else if (cls.kind === 'reflection') {
        inReflections = true;
        reflections.push(section);
      }
      currentBucket = section;
      continue;
    }

    if (!currentBucket) {
      if (!inReflections && !gospel) {
        // Collect opening verse quote before Bài Đọc I / Tin Mừng
        if (leadLines.length < 6 && line.length < 280) {
          leadLines.push(line);
        }
      } else if (inReflections) {
        // Untitled reflection prose right after "Suy Niệm Hôm Nay" or "Đó là lời Chúa."
        const fallbackRefl = { heading: 'Suy niệm Lời Chúa', paragraphs: [line] };
        reflections.push(fallbackRefl);
        currentBucket = fallbackRefl;
      }
    } else {
      currentBucket.paragraphs.push(line);

      // End Gospel cleanly right after "Đó là lời Chúa." unless followed by an alternate Gospel option ("Hoặc...")
      if (currentBucket === gospel && END_OF_GOSPEL_ACCLAMATION_RE.test(line)) {
        const nextLine = lines[i + 1] || '';
        if (!ALTERNATE_GOSPEL_RE.test(nextLine)) {
          inReflections = true;
          currentBucket = null;
        }
      }
    }
  }

  // Drop empty reflection headings (e.g. stripped YouTube video homily captions with 0 text lines)
  const cleanReflections = reflections.filter((r) => r.paragraphs.length > 0);

  // Build concise subtitle from article title
  const shortTitle = rawTitle
    .replace(/^Lời Chúa Ngày\s*\d{1,2}\/\d{1,2}\/\d{4}\s*[:–-]?\s*/i, '')
    .trim();

  return {
    parserVersion: 3,
    dateIso,
    title: rawTitle,
    shortTitle: shortTitle || rawTitle,
    sourceUrl,
    sourceName: 'loichuahomnay.vn',
    fetchedAt: new Date().toISOString(),
    leadQuote: leadLines.join(' ').trim(),
    readings,
    gospel,
    reflections: cleanReflections,
  };
}
