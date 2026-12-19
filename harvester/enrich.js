/**
 * QaiArzan 3.4 — Обогатитель карточек (Enricher)
 *
 * Режимы запуска:
 *   node harvester/enrich.js --photos-only          (починит все карточки без фото со страниц магазинов)
 *   node harvester/enrich.js --title-only           (за 10 сек заполнит характеристики у всех 2333 карточек)
 *   node harvester/enrich.js --deep --limit=150     (зайдёт на страницы магазинов за полными таблицами характеристик)
 */
import fs from 'node:fs';
import path from 'node:path';
import { normalizeSpecs } from './matcher.js';

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.replace(/^\uFEFF/, '').trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[k]) process.env[k] = v;
  }
}
loadDotEnv();

const API_URL = (process.env.QAIARZAN_API_URL || 'https://qaiarzan.ospanov-ilyas848.workers.dev').replace(/\/$/, '');
const INGEST_SECRET = process.env.INGEST_SECRET || '';

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  'Accept-Language': 'ru-RU,ru;q=0.9,kk;q=0.8'
};

function parseArgs(argv) {
  const out = {};
  for (const a of argv.slice(2)) {
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq === -1) out[a.slice(2)] = true;
    else out[a.slice(2, eq)] = a.slice(eq + 1);
  }
  return out;
}

function decodeHtml(s) {
  return String(s || '')
    .replace(/&quot;/g, '"').replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function fetchStorePageData(url, storeId) {
  if (!url || !url.startsWith('http')) return { imgUrl: '', specs: {} };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(url, { headers: BROWSER_HEADERS, redirect: 'follow', signal: ctrl.signal });
    if (!res.ok) return { imgUrl: '', specs: {} };
    const html = await res.text();

    let imgUrl = '';
    const specs = {};

    // 1. og:image / JSON-LD image
    const ogM = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["'](https?:\/\/[^"']+)["']/i)
      || html.match(/<meta[^>]+content=["'](https?:\/\/[^"']+)["'][^>]+property=["']og:image["']/i);
    if (ogM && !/logo|placeholder|no_photo|favicon/i.test(ogM[1])) imgUrl = ogM[1];

    // 2. JSON-LD Product (image + additionalProperty)
    for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const obj = JSON.parse(m[1].trim());
        const list = Array.isArray(obj) ? obj : (obj['@graph'] || [obj]);
        for (const node of list) {
          if (node?.['@type'] !== 'Product') continue;
          if (!imgUrl && node.image) {
            const cand = Array.isArray(node.image) ? node.image[0] : (typeof node.image === 'object' ? node.image.url : node.image);
            if (cand && String(cand).startsWith('http')) imgUrl = cand;
          }
          if (Array.isArray(node.additionalProperty)) {
            for (const p of node.additionalProperty) {
              if (p?.name && p?.value) specs[decodeHtml(p.name)] = decodeHtml(String(p.value));
            }
          }
        }
      } catch {}
    }

    // 3. Таблицы характеристик (shop.kz / sulpak / alser)
    const rowPatterns = [
      /<tr[^>]*>\s*<t[hd][^>]*>([\s\S]{2,120}?)<\/t[hd]>\s*<td[^>]*>([\s\S]{1,180}?)<\/td>\s*<\/tr>/gi,
      /<dt[^>]*>([\s\S]{2,120}?)<\/dt>\s*<dd[^>]*>([\s\S]{1,180}?)<\/dd>/gi,
      /class=["'][^"']*(?:prop_name|char-name|spec-name|dotted-item__title)[^"']*["'][^>]*>([\s\S]{2,120}?)<\/[^>]+>[\s\S]{0,180}?class=["'][^"']*(?:prop_val|char-val|spec-val|dotted-item__value)[^"']*["'][^>]*>([\s\S]{1,180}?)<\/[^>]+>/gi
    ];
    for (const rx of rowPatterns) {
      for (const rm of html.matchAll(rx)) {
        const k = decodeHtml(rm[1]).replace(/:$/, '').trim();
        const v = decodeHtml(rm[2]).trim();
        if (k.length >= 2 && k.length <= 50 && v.length >= 1 && v.length <= 120 && !/цена|наличи|магазин|доставк|город|кредит|рассроч/i.test(k)) {
          if (!specs[k]) specs[k] = v;
        }
        if (Object.keys(specs).length >= 14) break;
      }
      if (Object.keys(specs).length >= 8) break;
    }

    return { imgUrl, specs };
  } catch {
    return { imgUrl: '', specs: {} };
  } finally {
    clearTimeout(timer);
  }
}

async function apiGet(pathStr) {
  const res = await fetch(`${API_URL}${pathStr}`, { headers: { Authorization: `Bearer ${INGEST_SECRET}` } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function apiPost(pathStr, payload) {
  const res = await fetch(`${API_URL}${pathStr}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${INGEST_SECRET}` },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function main() {
  if (!INGEST_SECRET) throw new Error('Не задан INGEST_SECRET в .env');
  const args = parseArgs(process.argv);
  const photosOnly = Boolean(args['photos-only']);
  const deep = Boolean(args.deep) || photosOnly;
  const maxItems = parseInt(args.limit || (photosOnly ? '100' : (deep ? '150' : '2500')), 10);
  const mode = photosOnly ? 'photos' : 'thin';

  console.log(`\n✨ Запуск Enricher QaiArzan 3.4: режим=${photosOnly ? 'photos-only (deep)' : (deep ? 'deep-pages' : 'title-only')}, лимит=${maxItems}`);

  let offset = 0;
  let processed = 0;
  let totalPhotos = 0;
  let totalSpecs = 0;

  while (processed < maxItems) {
    const pageSize = Math.min(100, maxItems - processed);
    const data = await apiGet(`/api/admin/thin?mode=${mode}&limit=${pageSize}&offset=${offset}`);
    const items = data.items || [];
    if (!items.length) break;

    if (offset === 0) console.log(`   Найдено кандидатов в D1: ${data.total}`);

    const updates = [];
    for (const it of items) {
      let pageImg = '';
      let pageSpecs = {};
      if (deep && it.url) {
        const fetched = await fetchStorePageData(it.url, it.storeId);
        pageImg = fetched.imgUrl;
        pageSpecs = fetched.specs;
        process.stdout.write(`   [${processed + 1}/${Math.min(data.total, maxItems)}] ${it.storeId}: ${it.title.slice(0, 42)}   \r`);
      }

      const normSpecs = normalizeSpecs(pageSpecs, it.categoryId, it.title, it.brand);
      const hasNewSpecs = Object.keys(normSpecs).some((k) => !it.specs[k]);
      const hasNewPhoto = Boolean(pageImg && it.needsPhoto);

      if (hasNewSpecs || hasNewPhoto) {
        updates.push({ id: it.id, imgUrl: hasNewPhoto ? pageImg : '', specs: normSpecs });
      }
      processed++;
      if (processed >= maxItems) break;
    }

    // Отправляем в D1 пачками по 50
    for (let i = 0; i < updates.length; i += 50) {
      const res = await apiPost('/api/admin/enrich', { updates: updates.slice(i, i + 50) });
      totalPhotos += res.updatedPhotos || 0;
      totalSpecs += res.updatedSpecs || 0;
    }

    // Сдвигаем offset (для оставшихся, если часть осталась короткой)
    offset += items.length;
    if (!deep) {
      process.stdout.write(`   Обработано: ${processed}/${Math.min(data.total, maxItems)} | обновлено спеков: ${totalSpecs}   \r`);
    }
  }

  console.log(`\n\n✅ Обогащение завершено! Исправлено фото: ${totalPhotos}, дополнено характеристик: ${totalSpecs}\n`);
}

main().catch((err) => { console.error('❌ Ошибка Enricher:', err.message); process.exit(1); });