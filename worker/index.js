/**
 * QaiArzan 3.7 — Cloudflare Worker API
 * D1 + FTS5 + Delta-Only Ingest + Batch Compare/Favs + Enrich + Dedup Merge + Admin Panel & YML Feeds + Telegram + SSR SEO
 */
import { STORES, STORE_MAP, ALL_CATEGORIES, CAT_MAP } from '../shared/catalog-config.js';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization'
};

const OLD_DEFAULT_IMG_PART = '187210n1.webp';
const BAD_IMG_RX = /(sbonus|s-bonus|bonus|sticker|badge|cashback|no_photo|placeholder|sprite|installment|credit|halyk|freedom|jusan|logo|banner|\.svg(\?|$))/i;

const CATEGORY_FACET_KEYS = {
  smartphones: ['Память', 'ОЗУ', 'Цвет', 'Стандарт связи'],
  tablets: ['Память', 'ОЗУ', 'Экран', 'Цвет'],
  smartwatches: ['Цвет', 'Экран'],
  powerbanks: ['Аккумулятор', 'Мощность', 'Цвет'],
  chargers: ['Мощность', 'Цвет'],
  laptops: ['Процессор', 'ОЗУ', 'Память', 'Видеокарта', 'Экран'],
  monitors: ['Экран', 'Частота экрана', 'Матрица', 'Разрешение'],
  pcs: ['Процессор', 'Видеокарта', 'ОЗУ', 'Память'],
  tvs: ['Экран', 'Разрешение', 'Матрица'],
  gpus: ['Видеопамять', 'Видеокарта'],
  cpus: ['Процессор'],
  ram: ['ОЗУ', 'Тип памяти'],
  ssd: ['Память', 'Интерфейс'],
  hdd: ['Память'],
  psu: ['Мощность'],
  headphones: ['Шумоподавление', 'Цвет'],
  gaming_headsets: ['Шумоподавление', 'Цвет'],
  routers: ['Беспроводная связь'],
  fridges: ['Разморозка', 'Объём', 'Цвет'],
  washers: ['Загрузка', 'Цвет'],
  robots: ['Мощность', 'Цвет'],
  microwaves: ['Объём', 'Мощность', 'Цвет'],
  kettles: ['Объём', 'Мощность', 'Цвет'],
  steamers: ['Мощность', 'Цвет'],
  stylers: ['Мощность', 'Цвет']
};

const ALLOWED_SPEC_KEYS = new Set(Object.values(CATEGORY_FACET_KEYS).flat());

function jsonRes(data, status = 200, cacheSeconds = 0) {
  const headers = { ...JSON_HEADERS };
  if (cacheSeconds > 0) headers['Cache-Control'] = `public, max-age=${cacheSeconds}`;
  return new Response(JSON.stringify(data), { status, headers });
}

function escAttr(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtKzt(n) {
  return Number(n || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸';
}

function checkAdminAuth(request, env) {
  const secret = env.INGEST_SECRET;
  if (!secret) return { ok: false, res: jsonRes({ error: 'Не задан INGEST_SECRET' }, 500) };
  if ((request.headers.get('Authorization') || '') !== `Bearer ${secret}`) {
    return { ok: false, res: jsonRes({ error: 'Неверный пароль / токен авторизации' }, 401) };
  }
  return { ok: true };
}

function isMissingOrPlaceholderImg(imgUrl, categoryId) {
  const s = String(imgUrl || '').trim();
  if (!s || !s.startsWith('http')) return true;
  if (BAD_IMG_RX.test(s)) return true;
  if (categoryId !== 'smartphones' && s.includes(OLD_DEFAULT_IMG_PART)) return true;
  return false;
}

// ============================================================================
// TELEGRAM BOT
// ============================================================================
async function sendTelegramMessage(env, chatId, htmlText) {
  const token = env.TELEGRAM_BOT_TOKEN;
  const targetChat = String(chatId || env.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  if (!token || !targetChat || !/^-?\d+$/.test(targetChat)) return { ok: false, reason: 'not_configured' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: targetChat, text: htmlText, parse_mode: 'HTML', disable_web_page_preview: false })
    });
    const data = await res.json();
    return { ok: Boolean(data?.ok), data };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

async function handleTelegramWebhook(request, env, origin) {
  let update;
  try { update = await request.json(); } catch { return jsonRes({ ok: true }); }
  const msg = update?.message;
  if (!msg || !msg.chat?.id) return jsonRes({ ok: true });
  const chatId = String(msg.chat.id);
  const firstName = escAttr(msg.from?.first_name || 'друг');
  const reply =
    `👋 Привет, <b>${firstName}</b>!\n\n` +
    `🆔 Твой Telegram ID для QaiArzan: <code>${chatId}</code>\n` +
    `<i>(Нажми на цифры, чтобы скопировать)</i>\n\n` +
    `Вставь этот ID в карточке любого товара на <a href="${origin}">${origin}</a> — и я сразу пришлю сообщение, когда цена упадёт!`;
  await sendTelegramMessage(env, chatId, reply);
  return jsonRes({ ok: true });
}

async function handleTelegramSetup(request, env, origin) {
  const auth = checkAdminAuth(request, env);
  if (!auth.ok) return auth.res;
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) return jsonRes({ error: 'Сначала задай секрет: npx wrangler secret put TELEGRAM_BOT_TOKEN' }, 400);
  const webhookUrl = `${origin}/api/telegram/webhook`;
  const [whRes, meRes] = await Promise.all([
    fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: webhookUrl, allowed_updates: ['message'] })
    }).then((r) => r.json()),
    fetch(`https://api.telegram.org/bot${token}/getMe`).then((r) => r.json())
  ]);
  return jsonRes({ ok: Boolean(whRes?.ok), botUsername: meRes?.result?.username || null, webhookUrl, telegramResponse: whRes });
}

// ============================================================================
// ПОИСК (FTS5)
// ============================================================================
const EN_TO_RU = {
  q:'й',w:'ц',e:'у',r:'к',t:'е',y:'н',u:'г',i:'ш',o:'щ',p:'з','[':'х',']':'ъ',
  a:'ф',s:'ы',d:'в',f:'а',g:'п',h:'р',j:'о',k:'л',l:'д',';':'ж',"'":'э',
  z:'я',x:'ч',c:'с',v:'м',b:'и',n:'т',m:'ь',',':'б','.':'ю'
};

const SYNONYMS = {
  'видюха': 'видеокарта', 'видяха': 'видеокарта', 'видюхи': 'видеокарта', 'gpu': 'видеокарта',
  'моник': 'монитор', 'моники': 'монитор', 'монтор': 'монитор',
  'ноут': 'ноутбук', 'ноуты': 'ноутбук', 'лаптоп': 'ноутбук', 'макбук': 'macbook',
  'айфон': 'iphone', 'айфан': 'iphone', 'ифон': 'iphone', 'эпл': 'apple',
  'самсунг': 'samsung', 'самса': 'samsung', 'сяоми': 'xiaomi', 'ксиоми': 'xiaomi', 'ксяоми': 'xiaomi', 'редми': 'redmi',
  'клава': 'клавиатура', 'пернетақта': 'клавиатура', 'клавиатуры': 'клавиатура',
  'мышка': 'мышь', 'тінтуір': 'мышь',
  'уши': 'наушники', 'құлаққап': 'наушники', 'аирподс': 'airpods', 'эирподс': 'airpods',
  'проц': 'процессор', 'материнка': 'материнская', 'оперативка': 'оперативная', 'озу': 'ddr',
  'ссд': 'ssd', 'хдд': 'hdd', 'бп': 'блок питания',
  'телик': 'телевизор', 'теледидар': 'телевизор', 'тв': 'телевизор',
  'холодос': 'холодильник', 'тоңазытқыш': 'холодильник',
  'стиралка': 'стиральная', 'пылисос': 'пылесос', 'шаңсорғыш': 'пылесос', 'дайсон': 'dyson',
  'микроволновка': 'микроволновая', 'плойка': 'playstation', 'пс5': 'ps5',
  'телефон': 'смартфон', 'смартфоны': 'смартфон', 'кофеварка': 'кофемашина'
};

const KEEP_LATIN = /^(rtx|gtx|rx|ips|oled|qled|qhd|uhd|fhd|hz|gb|tb|mb|pro|max|ultra|mini|air|plus|lite|se|fe|m1|m2|m3|m4|ps5|xbox|ddr4|ddr5|ssd|hdd|nvme|sata|amd|intel|ryzen|core|asus|aoc|msi|lg|hp|dell|acer|apple|iphone|ipad|macbook|airpods|samsung|galaxy|xiaomi|redmi|poco|huawei|honor|realme|oppo|vivo|tecno|infinix|lenovo|logitech|razer|hyperx|steelseries|dyson|bosch|philips|sony|jbl|canon|epson|gigabyte|palit|sapphire|kingston|wd|seagate|deepcool|corsair|baseus|ugreen|anker|roborock|dreame|delonghi|tefal|gorenje|haier|atlant|tp-link|keenetic|wifi|anc|usb|hdmi|gan|dpi|rgb|led|4k|5g|\d+[a-z]+|[a-z]+\d+)$/i;

function fixLayout(word) { return word.split('').map((c) => EN_TO_RU[c] || c).join(''); }

function parseSearchQuery(raw) {
  let q = String(raw || '').trim().toLowerCase();
  let minPrice = null, maxPrice = null;
  const maxM = q.match(/(?:до|меньше|<)\s*(\d[\d\s]{2,})/);
  if (maxM) { maxPrice = parseInt(maxM[1].replace(/\s+/g, ''), 10); q = q.replace(maxM[0], ' '); }
  const minM = q.match(/(?:от|больше|>)\s*(\d[\d\s]{2,})/);
  if (minM) { minPrice = parseInt(minM[1].replace(/\s+/g, ''), 10); q = q.replace(minM[0], ' '); }

  q = q
    .replace(/\b(rtx|gtx|rx|iphone|ipad|galaxy|pixel|redmi|poco|ryzen|ps)(\d)/gi, '$1 $2')
    .replace(/(\d)(gb|tb|гб|тб|гц|hz|вт|w)\b/gi, '$1 $2');

  const rawTokens = q.split(/[\s,;/\\|()\[\]"'«»]+/).filter((t) => t.length >= 1);
  const tokens = [];
  for (const rawTok of rawTokens) {
    let tok = rawTok.replace(/[^\p{L}\p{N}.+-]/gu, '');
    if (!tok) continue;
    if (SYNONYMS[tok]) { tokens.push(...SYNONYMS[tok].split(' ')); continue; }
    if (/[a-z]/.test(tok) && !KEEP_LATIN.test(tok)) {
      const ru = fixLayout(tok);
      if (SYNONYMS[ru]) { tokens.push(...SYNONYMS[ru].split(' ')); continue; }
      if (/^[а-яё]+$/.test(ru) && ru.length >= 3) { tokens.push(ru); continue; }
    }
    tokens.push(tok);
  }
  return { tokens: tokens.slice(0, 8), minPrice, maxPrice };
}

function buildFtsMatchString(tokens) {
  if (!tokens.length) return '';
  return tokens.map((t) => {
    const clean = t.replace(/["*^:(){}\[\]\\-]/g, '').trim();
    if (!clean) return '';
    return clean.length >= 2 ? `"${clean}"*` : `"${clean}"`;
  }).filter(Boolean).join(' AND ');
}

function mapProductRow(row) {
  let specs = {};
  try { specs = JSON.parse(row.specs_json || '{}'); } catch {}
  return {
    id: row.id, slug: row.slug, matchKey: row.match_key, gtinEan: row.gtin_ean, mpn: row.mpn,
    title: row.title, brand: row.brand, cat: row.category_id, catName: row.cat_name,
    img: row.img_url, specs, minPrice: row.min_price, maxPrice: row.max_price, avgPrice: row.avg_price,
    offersCount: row.offers_count, inStock: row.in_stock === 1, priceDrop: row.price_drop_pct,
    popularity: row.popularity, updatedAt: row.updated_at
  };
}

// ============================================================================
// ADMIN: ОБЗОР, YML-ФИДЫ, КАТАЛОГ-ИНДЕКС И СКЛЕЙКА ДУБЛЕЙ (MERGE)
// ============================================================================
async function handleAdminOverview(request, env) {
  const auth = checkAdminAuth(request, env);
  if (!auth.ok) return auth.res;

  const badPhotoSql = "(img_url = '' OR (category_id != 'smartphones' AND img_url LIKE '%187210n1.webp%') OR lower(img_url) LIKE '%sbonus%' OR lower(img_url) LIKE '%bonus%')";

  const [totalsRow, catRes, storeRes, logsRes, feedsRes, alertsRow, lastSyncRow] = await Promise.all([
    env.DB.prepare(
      `SELECT COUNT(*) AS total_products,
         SUM(CASE WHEN offers_count >= 2 THEN 1 ELSE 0 END) AS multi_store,
         SUM(CASE WHEN ${badPhotoSql} THEN 1 ELSE 0 END) AS bad_photos,
         SUM(CASE WHEN specs_json = '{}' OR length(specs_json) < 40 THEN 1 ELSE 0 END) AS thin_specs
       FROM master_products`
    ).first(),
    env.DB.prepare('SELECT category_id, COUNT(*) AS cnt FROM master_products GROUP BY category_id').all(),
    env.DB.prepare('SELECT store_id, COUNT(*) AS cnt, MAX(updated_at) AS last_upd FROM store_offers WHERE is_stale = 0 GROUP BY store_id').all(),
    env.DB.prepare('SELECT * FROM ingest_logs ORDER BY id DESC LIMIT 25').all(),
    env.DB.prepare('SELECT * FROM yml_feeds ORDER BY id DESC').all(),
    env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active, SUM(CASE WHEN status = 'triggered' THEN 1 ELSE 0 END) AS triggered FROM price_alerts").first(),
    env.DB.prepare("SELECT value FROM system_state WHERE key = 'last_ingest_at'").first()
  ]);

  const catCounts = Object.fromEntries((catRes.results || []).map((r) => [r.category_id, r.cnt]));
  const storeCounts = Object.fromEntries((storeRes.results || []).map((r) => [r.store_id, r]));

  const totalOffers = Object.values(storeCounts).reduce((s, r) => s + (r.cnt || 0), 0);

  return jsonRes({
    version: '3.7.0',
    lastSync: lastSyncRow ? lastSyncRow.value : null,
    telegramConfigured: Boolean(env.TELEGRAM_BOT_TOKEN),
    totals: {
      products: totalsRow?.total_products || 0,
      offers: totalOffers,
      multiStore: totalsRow?.multi_store || 0,
      badPhotos: totalsRow?.bad_photos || 0,
      thinSpecs: totalsRow?.thin_specs || 0,
      alertsTotal: alertsRow?.total || 0,
      alertsActive: alertsRow?.active || 0,
      alertsTriggered: alertsRow?.triggered || 0
    },
    categories: ALL_CATEGORIES.map((c) => ({ id: c.id, name: c.name, count: catCounts[c.id] || 0 })),
    stores: STORES.map((s) => ({
      id: s.id, name: s.name, color: s.color, mode: s.mode,
      offersCount: storeCounts[s.id]?.cnt || 0,
      lastSync: storeCounts[s.id]?.last_upd || null
    })),
    feeds: feedsRes.results || [],
    recentLogs: logsRes.results || []
  });
}

async function handleAdminFeeds(request, url, env) {
  const auth = checkAdminAuth(request, env);
  if (!auth.ok) return auth.res;

  if (request.method === 'GET') {
    const enabledOnly = url.searchParams.get('enabled') === '1';
    const res = await env.DB.prepare(
      enabledOnly ? 'SELECT * FROM yml_feeds WHERE enabled = 1 ORDER BY id ASC' : 'SELECT * FROM yml_feeds ORDER BY id DESC'
    ).all();
    return jsonRes({ feeds: res.results || [] });
  }

  if (request.method === 'POST') {
    let b;
    try { b = await request.json(); } catch { return jsonRes({ error: 'Некорректный JSON' }, 400); }
    const name = String(b.name || '').trim().slice(0, 80);
    const storeId = String(b.storeId || '').trim();
    const feedUrl = String(b.url || '').trim();
    if (!name || !STORE_MAP[storeId] || !feedUrl.startsWith('http')) {
      return jsonRes({ error: 'Укажите название, магазин из списка и корректную http/https ссылку на YML-фид' }, 400);
    }
    await env.DB.prepare(
      `INSERT INTO yml_feeds (name, store_id, url, format, enabled, last_status)
       VALUES (?, ?, ?, 'yml', 1, 'Ожидает запуска')
       ON CONFLICT(url) DO UPDATE SET name = excluded.name, store_id = excluded.store_id, enabled = 1`
    ).bind(name, storeId, feedUrl.slice(0, 600)).run();
    const row = await env.DB.prepare('SELECT * FROM yml_feeds WHERE url = ?').bind(feedUrl.slice(0, 600)).first();
    return jsonRes({ ok: true, feed: row });
  }

  const feedIdMatch = url.pathname.match(/^\/api\/admin\/feeds\/(\d+)$/);
  if (feedIdMatch) {
    const id = parseInt(feedIdMatch[1], 10);
    if (request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM yml_feeds WHERE id = ?').bind(id).run();
      return jsonRes({ ok: true });
    }
    if (request.method === 'PATCH') {
      let b;
      try { b = await request.json(); } catch { return jsonRes({ error: 'Некорректный JSON' }, 400); }
      const sets = [];
      const binds = [];
      if (typeof b.enabled === 'boolean' || b.enabled === 0 || b.enabled === 1) {
        sets.push('enabled = ?'); binds.push(b.enabled ? 1 : 0);
      }
      if (typeof b.lastStatus === 'string') {
        sets.push('last_status = ?'); binds.push(b.lastStatus.slice(0, 120));
      }
      if (typeof b.totalSeen === 'number') {
        sets.push('total_seen = ?'); binds.push(Math.max(0, Math.round(b.totalSeen)));
      }
      if (typeof b.totalImported === 'number') {
        sets.push('total_imported = ?'); binds.push(Math.max(0, Math.round(b.totalImported)));
      }
      if (b.touchRun) {
        sets.push('last_run_at = ?'); binds.push(new Date().toISOString());
      }
      if (sets.length > 0) {
        binds.push(id);
        await env.DB.prepare(`UPDATE yml_feeds SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
      }
      return jsonRes({ ok: true });
    }
  }
  return jsonRes({ error: 'Маршрут не найден' }, 404);
}

async function handleAdminCatalogIndex(request, url, env) {
  const auth = checkAdminAuth(request, env);
  if (!auth.ok) return auth.res;

  const limit = Math.min(1000, Math.max(10, parseInt(url.searchParams.get('limit') || '500', 10)));
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10));

  const [cntRow, listRes] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM master_products').first(),
    env.DB.prepare(
      `SELECT p.id, p.title, p.brand, p.category_id, p.mpn, p.gtin_ean, p.min_price, p.offers_count, p.img_url, length(p.specs_json) AS specs_len,
         (SELECT GROUP_CONCAT(o.store_id, ',') FROM store_offers o WHERE o.product_id = p.id AND o.is_stale = 0) AS store_ids
       FROM master_products p
       ORDER BY p.id ASC
       LIMIT ? OFFSET ?`
    ).bind(limit, offset).all()
  ]);

  return jsonRes({
    total: cntRow ? cntRow.cnt : 0,
    items: (listRes.results || []).map((r) => ({
      id: r.id, title: r.title, brand: r.brand, categoryId: r.category_id,
      mpn: r.mpn, gtinEan: r.gtin_ean, minPrice: r.min_price, offersCount: r.offers_count,
      hasGoodImg: !isMissingOrPlaceholderImg(r.img_url, r.category_id),
      specsLen: r.specs_len || 0,
      stores: String(r.store_ids || '').split(',').filter(Boolean)
    }))
  });
}

async function handleAdminMerge(request, env) {
  const auth = checkAdminAuth(request, env);
  if (!auth.ok) return auth.res;

  let body;
  try { body = await request.json(); } catch { return jsonRes({ error: 'Некорректный JSON' }, 400); }
  const pairs = Array.isArray(body.pairs) ? body.pairs.slice(0, 25) : [];
  if (!pairs.length) return jsonRes({ ok: true, merged: 0, skipped: 0 });

  const nowIso = new Date().toISOString();
  let merged = 0, skipped = 0;

  for (const pair of pairs) {
    const keepId = parseInt(pair.keepId, 10);
    const dropId = parseInt(pair.dropId, 10);
    if (!keepId || !dropId || keepId === dropId) { skipped++; continue; }

    const [keepProd, dropProd, keepOffersRes, dropOffersRes] = await Promise.all([
      env.DB.prepare('SELECT id, category_id, img_url, specs_json, popularity FROM master_products WHERE id = ?').bind(keepId).first(),
      env.DB.prepare('SELECT id, category_id, img_url, specs_json, popularity FROM master_products WHERE id = ?').bind(dropId).first(),
      env.DB.prepare('SELECT id, store_id, price, in_stock FROM store_offers WHERE product_id = ?').bind(keepId).all(),
      env.DB.prepare('SELECT id, store_id, price, in_stock FROM store_offers WHERE product_id = ?').bind(dropId).all()
    ]);

    if (!keepProd || !dropProd || keepProd.category_id !== dropProd.category_id) { skipped++; continue; }

    const keepByStore = new Map((keepOffersRes.results || []).map((o) => [o.store_id, o]));
    const stmts = [];

    for (const dOff of (dropOffersRes.results || [])) {
      const kOff = keepByStore.get(dOff.store_id);
      if (!kOff) {
        stmts.push(env.DB.prepare('UPDATE store_offers SET product_id = ? WHERE id = ?').bind(keepId, dOff.id));
        keepByStore.set(dOff.store_id, dOff);
      } else if (dOff.in_stock >= kOff.in_stock && dOff.price < kOff.price) {
        stmts.push(
          env.DB.prepare('DELETE FROM store_offers WHERE id = ?').bind(kOff.id),
          env.DB.prepare('UPDATE store_offers SET product_id = ? WHERE id = ?').bind(keepId, dOff.id)
        );
      }
    }

    // Переносим активные подписки
    stmts.push(env.DB.prepare('UPDATE price_alerts SET product_id = ? WHERE product_id = ?').bind(keepId, dropId));

    // Дополняем фото и характеристики у основной карточки, если у дубля они лучше
    const fixImg = isMissingOrPlaceholderImg(keepProd.img_url, keepProd.category_id) && !isMissingOrPlaceholderImg(dropProd.img_url, dropProd.category_id);
    let kSpecs = {}, dSpecs = {};
    try { kSpecs = JSON.parse(keepProd.specs_json || '{}'); } catch {}
    try { dSpecs = JSON.parse(dropProd.specs_json || '{}'); } catch {}
    const mergedSpecs = { ...dSpecs, ...kSpecs };
    const fixSpecs = Object.keys(mergedSpecs).length > Object.keys(kSpecs).length;

    if (fixImg || fixSpecs) {
      const newImg = fixImg ? dropProd.img_url : keepProd.img_url;
      const newSpecsJson = JSON.stringify(mergedSpecs);
      const newSpecsText = Object.entries(mergedSpecs).map(([k, v]) => `${k} ${v}`).join(' ').slice(0, 450);
      stmts.push(
        env.DB.prepare('UPDATE master_products SET img_url = ?, specs_json = ?, specs_text = ? WHERE id = ?')
          .bind(newImg, newSpecsJson, newSpecsText, keepId)
      );
    }

    // Удаляем дубль (оставшиеся дублирующие offers и price_history удалятся по CASCADE)
    stmts.push(env.DB.prepare('DELETE FROM master_products WHERE id = ?').bind(dropId));
    await env.DB.batch(stmts);

    // Пересчитываем агрегаты основной карточки
    const agg = await env.DB.prepare(
      `SELECT MIN(CASE WHEN in_stock = 1 THEN price END) AS min_s, MIN(price) AS min_a,
              MAX(price) AS max_p, CAST(AVG(price) AS INTEGER) AS avg_p,
              COUNT(*) AS cnt, MAX(in_stock) AS any_s
       FROM store_offers WHERE product_id = ? AND is_stale = 0`
    ).bind(keepId).first();

    if (agg && agg.cnt > 0) {
      const minP = agg.min_s || agg.min_a || 0;
      const maxP = agg.max_p || minP;
      const avgP = agg.avg_p || minP;
      const dropPct = avgP > minP ? Math.min(60, Math.round(((avgP - minP) / avgP) * 100)) : 0;
      const pop = Math.max(keepProd.popularity || 0, dropProd.popularity || 0) + 50;
      await env.DB.prepare(
        `UPDATE master_products SET min_price = ?, max_price = ?, avg_price = ?, offers_count = ?, in_stock = ?, price_drop_pct = ?, popularity = ?, updated_at = ? WHERE id = ?`
      ).bind(minP, maxP, avgP, agg.cnt, agg.any_s || 0, dropPct, pop, nowIso, keepId).run();
    }
    merged++;
  }

  return jsonRes({ ok: true, merged, skipped });
}

// ============================================================================
// ADMIN: THIN / ENRICH API
// ============================================================================
async function handleAdminThin(request, url, env) {
  const auth = checkAdminAuth(request, env);
  if (!auth.ok) return auth.res;

  const mode = (url.searchParams.get('mode') || 'all').trim();
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10)));
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10));

  const badPhotoSql = "(p.img_url = '' OR (p.category_id != 'smartphones' AND p.img_url LIKE '%187210n1.webp%') OR lower(p.img_url) LIKE '%sbonus%' OR lower(p.img_url) LIKE '%bonus%' OR lower(p.img_url) LIKE '%sticker%' OR lower(p.img_url) LIKE '%badge%' OR lower(p.img_url) LIKE '%cashback%' OR lower(p.img_url) LIKE '%logo%' OR lower(p.img_url) LIKE '%banner%' OR lower(p.img_url) LIKE '%.svg%')";
  let cond = `(${badPhotoSql} OR p.specs_json = '{}' OR length(p.specs_json) < 45)`;
  if (mode === 'photos') cond = badPhotoSql;
  else if (mode === 'thin') cond = "(p.specs_json = '{}' OR length(p.specs_json) < 45)";

  const [cntRow, listRes] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM master_products p WHERE ${cond}`).first(),
    env.DB.prepare(
      `SELECT p.id, p.title, p.brand, p.category_id, p.img_url, p.specs_json,
         (SELECT o.store_id FROM store_offers o WHERE o.product_id = p.id ORDER BY CASE o.store_id WHEN 'technodom' THEN 1 WHEN 'shopkz' THEN 2 WHEN 'sulpak' THEN 3 ELSE 4 END, o.is_stale ASC LIMIT 1) AS sample_store_id,
         (SELECT GROUP_CONCAT(o.url, '|||') FROM (SELECT url FROM store_offers WHERE product_id = p.id ORDER BY CASE store_id WHEN 'technodom' THEN 1 WHEN 'shopkz' THEN 2 WHEN 'sulpak' THEN 3 ELSE 4 END, is_stale ASC LIMIT 4) o) AS offer_urls
       FROM master_products p WHERE ${cond}
       ORDER BY p.offers_count DESC, p.popularity DESC, p.id ASC LIMIT ? OFFSET ?`
    ).bind(limit, offset).all()
  ]);

  return jsonRes({
    total: cntRow ? cntRow.cnt : 0,
    items: (listRes.results || []).map((r) => {
      let specs = {};
      try { specs = JSON.parse(r.specs_json || '{}'); } catch {}
      const urls = String(r.offer_urls || '').split('|||').filter((u) => u.startsWith('http'));
      return {
        id: r.id, title: r.title, brand: r.brand, categoryId: r.category_id, imgUrl: r.img_url,
        needsPhoto: isMissingOrPlaceholderImg(r.img_url, r.category_id), specs,
        storeId: r.sample_store_id || '', url: urls[0] || '', urls
      };
    })
  });
}

async function handleAdminEnrich(request, env) {
  const auth = checkAdminAuth(request, env);
  if (!auth.ok) return auth.res;

  let body;
  try { body = await request.json(); } catch { return jsonRes({ error: 'Некорректный JSON' }, 400); }
  const updates = Array.isArray(body.updates) ? body.updates.slice(0, 60) : [];
  if (!updates.length) return jsonRes({ ok: true, updatedPhotos: 0, updatedSpecs: 0, skipped: 0 });

  const ids = updates.map((u) => parseInt(u.id, 10)).filter(Boolean);
  if (!ids.length) return jsonRes({ ok: true, updatedPhotos: 0, updatedSpecs: 0, skipped: updates.length });

  const curRes = await env.DB.prepare(
    `SELECT id, category_id, img_url, specs_json FROM master_products WHERE id IN (${ids.map(() => '?').join(',')})`
  ).bind(...ids).all();
  const byId = new Map((curRes.results || []).map((r) => [r.id, r]));

  const stmts = [];
  let updatedPhotos = 0, updatedSpecs = 0, skipped = 0;

  for (const u of updates) {
    const id = parseInt(u.id, 10);
    const cur = byId.get(id);
    if (!cur) { skipped++; continue; }

    const newImg = String(u.imgUrl || '').trim();
    const fixPhoto = newImg.startsWith('http') && !BAD_IMG_RX.test(newImg) && isMissingOrPlaceholderImg(cur.img_url, cur.category_id);

    let oldSpecs = {};
    try { oldSpecs = JSON.parse(cur.specs_json || '{}'); } catch {}
    const incomingSpecs = (u.specs && typeof u.specs === 'object') ? u.specs : {};
    const mergedSpecs = { ...oldSpecs };
    let addedSpecKeys = 0;
    for (const [k, v] of Object.entries(incomingSpecs)) {
      const ck = String(k || '').trim().slice(0, 50);
      const cv = String(v || '').trim().slice(0, 140);
      if (!ck || !cv || cv === '-') continue;
      if (!mergedSpecs[ck]) { mergedSpecs[ck] = cv; addedSpecKeys++; }
      if (Object.keys(mergedSpecs).length >= 18) break;
    }

    const fixSpecs = addedSpecKeys > 0;
    if (!fixPhoto && !fixSpecs) { skipped++; continue; }

    if (fixPhoto && fixSpecs) {
      const specsText = Object.entries(mergedSpecs).map(([k, v]) => `${k} ${v}`).join(' ').slice(0, 450);
      stmts.push(env.DB.prepare('UPDATE master_products SET img_url = ?, specs_json = ?, specs_text = ? WHERE id = ?').bind(newImg.slice(0, 500), JSON.stringify(mergedSpecs), specsText, id));
      updatedPhotos++; updatedSpecs++;
    } else if (fixPhoto) {
      stmts.push(env.DB.prepare('UPDATE master_products SET img_url = ? WHERE id = ?').bind(newImg.slice(0, 500), id));
      updatedPhotos++;
    } else {
      const specsText = Object.entries(mergedSpecs).map(([k, v]) => `${k} ${v}`).join(' ').slice(0, 450);
      stmts.push(env.DB.prepare('UPDATE master_products SET specs_json = ?, specs_text = ? WHERE id = ?').bind(JSON.stringify(mergedSpecs), specsText, id));
      updatedSpecs++;
    }
  }

  if (stmts.length > 0) await env.DB.batch(stmts);
  return jsonRes({ ok: true, updatedPhotos, updatedSpecs, skipped });
}

// ============================================================================
// DELTA-ONLY BULK INGEST API v3.7
// ============================================================================
async function handleBulkIngest(request, env, ctx, origin) {
  const auth = checkAdminAuth(request, env);
  if (!auth.ok) return auth.res;

  const startedAt = Date.now();
  let body;
  try { body = await request.json(); } catch { return jsonRes({ error: 'Некорректный JSON' }, 400); }

  const storeId = String(body.storeId || '').trim();
  const sourceType = String(body.sourceType || 'yml').trim();
  const items = Array.isArray(body.items) ? body.items : [];

  if (!STORE_MAP[storeId]) return jsonRes({ error: `Неизвестный storeId: ${storeId}` }, 400);
  if (items.length === 0) return jsonRes({ ok: true, received: 0, created: 0, updatedOffers: 0, enriched: 0, skipped: 0 });
  if (items.length > 200) return jsonRes({ error: 'Максимум 200 товаров в пачке' }, 400);

  const storeInfo = STORE_MAP[storeId];
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dayDate = nowIso.slice(0, 10);
  const refreshThresholdIso = new Date(nowMs - 96 * 3600 * 1000).toISOString();

  const validMap = new Map();
  let skipped = 0;

  for (const raw of items) {
    const title = String(raw.title || '').trim();
    const matchKey = String(raw.matchKey || '').trim().toLowerCase();
    const catId = String(raw.categoryId || '').trim();
    const price = Math.round(Number(raw.price) || 0);
    const url = String(raw.url || '').trim();

    if (!title || !matchKey || !CAT_MAP[catId] || price < 300 || price > 25000000 || !url) {
      skipped++; continue;
    }

    const prev = validMap.get(matchKey);
    if (!prev || price < prev.price) {
      const specsObj = (raw.specs && typeof raw.specs === 'object') ? raw.specs : {};
      const specsText = Object.entries(specsObj).map(([k, v]) => `${k} ${v}`).join(' ').slice(0, 450);
      const rawImg = String(raw.imgUrl || '').trim();
      const cleanImg = (rawImg.startsWith('http') && !BAD_IMG_RX.test(rawImg)) ? rawImg.slice(0, 500) : '';

      validMap.set(matchKey, {
        matchKey,
        slug: String(raw.slug || matchKey).replace(/[^a-z0-9-]+/gi, '-').replace(/^-|-$/g, '').slice(0, 90),
        gtinEan: raw.gtinEan ? String(raw.gtinEan).replace(/\D/g, '').slice(0, 18) || null : null,
        mpn: raw.mpn ? String(raw.mpn).trim().toUpperCase().slice(0, 48) || null : null,
        title: title.slice(0, 220),
        brand: String(raw.brand || 'KZ').trim().slice(0, 50) || 'KZ',
        categoryId: catId,
        catName: CAT_MAP[catId],
        imgUrl: cleanImg,
        specsObj, specsText,
        externalId: String(raw.externalId || matchKey).slice(0, 80),
        price,
        oldPrice: raw.oldPrice && Number(raw.oldPrice) > price ? Math.round(Number(raw.oldPrice)) : null,
        inStock: raw.inStock === false ? 0 : 1,
        delivery: String(raw.delivery || '1–3 дня').slice(0, 40),
        url: url.slice(0, 500),
        popularity: Math.min(10000, Math.max(0, Math.round(Number(raw.popularity) || 50)))
      });
    }
  }

  const batchItems = Array.from(validMap.values());
  if (batchItems.length === 0) return jsonRes({ ok: true, received: items.length, created: 0, updatedOffers: 0, enriched: 0, skipped });

  const matchKeys = batchItems.map((x) => x.matchKey);
  const eans = batchItems.map((x) => x.gtinEan).filter(Boolean);
  const mpns = batchItems.map((x) => x.mpn).filter(Boolean);

  const existingByKey = new Map(), existingByEan = new Map(), existingByMpn = new Map();

  const mkRes = await env.DB.prepare(
    `SELECT id, match_key, gtin_ean, mpn, category_id, img_url, specs_json FROM master_products WHERE match_key IN (${matchKeys.map(() => '?').join(',')})`
  ).bind(...matchKeys).all();
  for (const r of (mkRes.results || [])) {
    existingByKey.set(r.match_key, r);
    if (r.gtin_ean) existingByEan.set(r.gtin_ean, r);
    if (r.mpn) existingByMpn.set(r.mpn, r);
  }
  if (eans.length > 0) {
    const eRes = await env.DB.prepare(
      `SELECT id, match_key, gtin_ean, mpn, category_id, img_url, specs_json FROM master_products WHERE gtin_ean IN (${eans.map(() => '?').join(',')})`
    ).bind(...eans).all();
    for (const r of (eRes.results || [])) if (r.gtin_ean) existingByEan.set(r.gtin_ean, r);
  }
  if (mpns.length > 0) {
    const mRes = await env.DB.prepare(
      `SELECT id, match_key, gtin_ean, mpn, category_id, img_url, specs_json FROM master_products WHERE mpn IN (${mpns.map(() => '?').join(',')})`
    ).bind(...mpns).all();
    for (const r of (mRes.results || [])) if (r.mpn) existingByMpn.set(r.mpn, r);
  }

  const toInsert = [], enrichStmts = [], resolvedProductIds = new Map(), existingPids = [];

  for (const it of batchItems) {
    const found = (it.gtinEan && existingByEan.get(it.gtinEan)) || (it.mpn && existingByMpn.get(it.mpn)) || existingByKey.get(it.matchKey);
    if (found) {
      resolvedProductIds.set(it.matchKey, found.id);
      existingPids.push(found.id);
      const needImgFix = Boolean(it.imgUrl) && isMissingOrPlaceholderImg(found.img_url, found.category_id);
      let oldSpecs = {};
      try { oldSpecs = JSON.parse(found.specs_json || '{}'); } catch {}
      const mergedSpecs = { ...it.specsObj, ...oldSpecs };
      const needSpecsEnrich = Object.keys(mergedSpecs).length > Object.keys(oldSpecs).length;

      if (needImgFix && needSpecsEnrich) {
        const mergedText = Object.entries(mergedSpecs).map(([k, v]) => `${k} ${v}`).join(' ').slice(0, 450);
        enrichStmts.push(env.DB.prepare('UPDATE master_products SET img_url = ?, specs_json = ?, specs_text = ? WHERE id = ?').bind(it.imgUrl, JSON.stringify(mergedSpecs), mergedText, found.id));
      } else if (needImgFix) {
        enrichStmts.push(env.DB.prepare('UPDATE master_products SET img_url = ? WHERE id = ?').bind(it.imgUrl, found.id));
      } else if (needSpecsEnrich) {
        const mergedText = Object.entries(mergedSpecs).map(([k, v]) => `${k} ${v}`).join(' ').slice(0, 450);
        enrichStmts.push(env.DB.prepare('UPDATE master_products SET specs_json = ?, specs_text = ? WHERE id = ?').bind(JSON.stringify(mergedSpecs), mergedText, found.id));
      }
    } else {
      toInsert.push(it);
    }
  }

  if (enrichStmts.length > 0) await env.DB.batch(enrichStmts);

  const existingOfferByPid = new Map();
  if (existingPids.length > 0) {
    const uniqEx = [...new Set(existingPids)];
    const exOffRes = await env.DB.prepare(
      `SELECT product_id, price, in_stock, is_stale, updated_at FROM store_offers WHERE store_id = ? AND product_id IN (${uniqEx.map(() => '?').join(',')})`
    ).bind(storeId, ...uniqEx).all();
    for (const o of (exOffRes.results || [])) existingOfferByPid.set(o.product_id, o);
  }

  const newlyInsertedPids = new Set();
  if (toInsert.length > 0) {
    const insertStmts = toInsert.map((it, idx) => {
      const uniqueSlug = `${it.slug}-${(nowMs % 100000).toString(36)}${idx}`;
      return env.DB.prepare(
        `INSERT OR IGNORE INTO master_products
         (slug, match_key, gtin_ean, mpn, title, brand, category_id, cat_name, img_url, specs_json, specs_text, min_price, max_price, avg_price, offers_count, in_stock, price_drop_pct, popularity, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?)`
      ).bind(
        uniqueSlug, it.matchKey, it.gtinEan, it.mpn, it.title, it.brand,
        it.categoryId, it.catName, it.imgUrl, JSON.stringify(it.specsObj), it.specsText,
        it.price, it.price, it.price, it.inStock, it.popularity, nowIso, nowIso
      );
    });
    await env.DB.batch(insertStmts);

    const insertedKeys = toInsert.map((x) => x.matchKey);
    const insRes = await env.DB.prepare(
      `SELECT id, match_key FROM master_products WHERE match_key IN (${insertedKeys.map(() => '?').join(',')})`
    ).bind(...insertedKeys).all();
    for (const r of (insRes.results || [])) {
      resolvedProductIds.set(r.match_key, r.id);
      newlyInsertedPids.add(r.id);
    }
  }

  const offerStmts = [], needAggRecalcPids = new Set(), newHistoryStmts = [];
  let unchangedSkipped = 0;

  for (const it of batchItems) {
    const pid = resolvedProductIds.get(it.matchKey);
    if (!pid) continue;
    const prevOff = existingOfferByPid.get(pid);
    if (prevOff && prevOff.price === it.price && prevOff.in_stock === it.inStock && prevOff.is_stale === 0 && prevOff.updated_at >= refreshThresholdIso) {
      unchangedSkipped++; continue;
    }

    offerStmts.push(
      env.DB.prepare(
        `INSERT INTO store_offers
         (product_id, store_id, external_id, store_name, price, old_price, in_stock, delivery, url, source_type, is_stale, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
         ON CONFLICT(product_id, store_id) DO UPDATE SET
           external_id = excluded.external_id, price = excluded.price, old_price = excluded.old_price,
           in_stock = excluded.in_stock, delivery = excluded.delivery, url = excluded.url,
           source_type = excluded.source_type, is_stale = 0, updated_at = excluded.updated_at`
      ).bind(pid, storeId, it.externalId, storeInfo.name, it.price, it.oldPrice, it.inStock, it.delivery, it.url, sourceType, nowIso)
    );

    if (newlyInsertedPids.has(pid)) {
      newHistoryStmts.push(
        env.DB.prepare(`INSERT OR IGNORE INTO price_history (product_id, day_date, min_price, avg_price, offers_count) VALUES (?, ?, ?, ?, 1)`)
          .bind(pid, dayDate, it.price, it.price)
      );
    } else {
      needAggRecalcPids.add(pid);
    }
  }

  if (offerStmts.length > 0) await env.DB.batch(offerStmts);
  if (newHistoryStmts.length > 0) await env.DB.batch(newHistoryStmts);

  const pidList = Array.from(needAggRecalcPids);
  if (pidList.length > 0) {
    const [aggRes, alertsRes] = await Promise.all([
      env.DB.prepare(
        `SELECT product_id, MIN(CASE WHEN in_stock = 1 THEN price END) AS min_stock_price, MIN(price) AS min_any_price,
           MAX(price) AS max_price, CAST(AVG(price) AS INTEGER) AS avg_price, COUNT(*) AS cnt, MAX(in_stock) AS any_stock
         FROM store_offers WHERE product_id IN (${pidList.map(() => '?').join(',')}) AND is_stale = 0 GROUP BY product_id`
      ).bind(...pidList).all(),
      env.DB.prepare(
        `SELECT a.id, a.product_id, a.target_price, a.contact, p.title, p.slug
         FROM price_alerts a JOIN master_products p ON p.id = a.product_id
         WHERE a.status = 'active' AND a.product_id IN (${pidList.map(() => '?').join(',')})`
      ).bind(...pidList).all()
    ]);

    const activeAlertsByPid = new Map();
    for (const al of (alertsRes.results || [])) {
      if (!activeAlertsByPid.has(al.product_id)) activeAlertsByPid.set(al.product_id, []);
      activeAlertsByPid.get(al.product_id).push(al);
    }

    const updateStmts = [], tgNotifications = [];
    for (const row of (aggRes.results || [])) {
      const minP = row.min_stock_price || row.min_any_price || 0;
      const maxP = row.max_price || minP;
      const avgP = row.avg_price || minP;
      const dropPct = avgP > minP ? Math.min(60, Math.round(((avgP - minP) / avgP) * 100)) : 0;

      updateStmts.push(
        env.DB.prepare(`UPDATE master_products SET min_price = ?, max_price = ?, avg_price = ?, offers_count = ?, in_stock = ?, price_drop_pct = ?, updated_at = ? WHERE id = ?`)
          .bind(minP, maxP, avgP, row.cnt, row.any_stock || 0, dropPct, nowIso, row.product_id),
        env.DB.prepare(
          `INSERT INTO price_history (product_id, day_date, min_price, avg_price, offers_count) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(product_id, day_date) DO UPDATE SET min_price = MIN(price_history.min_price, excluded.min_price), avg_price = excluded.avg_price, offers_count = excluded.offers_count`
        ).bind(row.product_id, dayDate, minP, avgP, row.cnt)
      );

      for (const al of (activeAlertsByPid.get(row.product_id) || [])) {
        const hit = minP > 0 && minP <= al.target_price;
        updateStmts.push(env.DB.prepare(`UPDATE price_alerts SET current_price = ?, status = ?, triggered_at = ? WHERE id = ?`).bind(minP, hit ? 'triggered' : 'active', hit ? nowIso : null, al.id));
        if (hit && env.TELEGRAM_BOT_TOKEN) {
          const prodLink = `${origin}/?p=${encodeURIComponent(al.slug)}`;
          tgNotifications.push({
            chatId: al.contact,
            text: `🔔 <b>Цена упала! QaiArzan</b>\n\n📦 <b>${escAttr(al.title)}</b>\n💸 Новая цена: <b>${fmtKzt(minP)}</b> (цель: ${fmtKzt(al.target_price)})\n👉 <a href="${prodLink}">Открыть сравнение цен</a>`
          });
        }
      }
    }

    if (updateStmts.length > 0) await env.DB.batch(updateStmts);
    if (tgNotifications.length > 0 && ctx) {
      ctx.waitUntil(Promise.allSettled(tgNotifications.map((n) => sendTelegramMessage(env, n.chatId, n.text))));
    }
  }

  const durationMs = Date.now() - startedAt;
  if (offerStmts.length > 0 || toInsert.length > 0 || enrichStmts.length > 0) {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO ingest_logs (store_id, source_type, received_count, created_products, updated_offers, skipped_count, duration_ms, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'ok', ?)`)
        .bind(storeId, sourceType, items.length, toInsert.length, offerStmts.length, skipped + unchangedSkipped, durationMs, nowIso),
      env.DB.prepare(`INSERT OR REPLACE INTO system_state (key, value, updated_at) VALUES ('last_ingest_at', ?, ?)`).bind(nowIso, nowIso)
    ]);
  }

  return jsonRes({
    ok: true, storeId, received: items.length, created: toInsert.length,
    updatedOffers: offerStmts.length, enriched: enrichStmts.length, unchangedSkipped, skipped, durationMs
  });
}

// ============================================================================
// ПУБЛИЧНОЕ API КАТАЛОГА, BATCH, ДЕТАЛЕЙ И SSR SEO
// ============================================================================
async function handleGetProductsBatch(url, env) {
  const rawIds = String(url.searchParams.get('ids') || '').trim();
  const ids = [...new Set(rawIds.split(',').map((x) => parseInt(x, 10)).filter((n) => n > 0))].slice(0, 50);
  if (!ids.length) return jsonRes({ items: [] });
  const res = await env.DB.prepare(`SELECT * FROM master_products WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
  const byId = new Map((res.results || []).map((r) => [r.id, mapProductRow(r)]));
  return jsonRes({ items: ids.map((id) => byId.get(id)).filter(Boolean) }, 200, 10);
}

async function handleGetProducts(url, env) {
  const qRaw = (url.searchParams.get('q') || '').trim();
  const cat = (url.searchParams.get('cat') || 'all').trim();
  const brandsParam = (url.searchParams.get('brands') || '').trim();
  const storesParam = (url.searchParams.get('stores') || '').trim();
  const specParams = url.searchParams.getAll('spec');
  const minPriceParam = parseInt(url.searchParams.get('minPrice') || '', 10);
  const maxPriceParam = parseInt(url.searchParams.get('maxPrice') || '', 10);
  const inStockOnly = url.searchParams.get('inStock') !== '0';
  const dropOnly = url.searchParams.get('dropOnly') === '1';
  const multiOnly = url.searchParams.get('multiOnly') === '1';
  const sort = (url.searchParams.get('sort') || 'popular').trim();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
  const perPage = Math.min(48, Math.max(6, parseInt(url.searchParams.get('perPage') || '24', 10)));

  const parsed = parseSearchQuery(qRaw);
  const effMin = !isNaN(minPriceParam) ? minPriceParam : parsed.minPrice;
  const effMax = !isNaN(maxPriceParam) ? maxPriceParam : parsed.maxPrice;
  const ftsQuery = buildFtsMatchString(parsed.tokens);

  const where = [], binds = [];
  let fromClause = 'FROM master_products p';
  if (ftsQuery) {
    fromClause = 'FROM products_fts f JOIN master_products p ON p.id = f.rowid';
    where.push('products_fts MATCH ?'); binds.push(ftsQuery);
  }
  if (cat && cat !== 'all' && CAT_MAP[cat]) { where.push('p.category_id = ?'); binds.push(cat); }
  if (inStockOnly) where.push('p.in_stock = 1');
  if (dropOnly) where.push('p.price_drop_pct > 0');
  if (multiOnly) where.push('p.offers_count >= 2');
  if (effMin !== null && !isNaN(effMin)) { where.push('p.min_price >= ?'); binds.push(effMin); }
  if (effMax !== null && !isNaN(effMax)) { where.push('p.min_price <= ?'); binds.push(effMax); }

  if (brandsParam) {
    const bList = brandsParam.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 15);
    if (bList.length) { where.push(`p.brand IN (${bList.map(() => '?').join(',')})`); binds.push(...bList); }
  }
  if (storesParam) {
    const sList = storesParam.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 11);
    if (sList.length) {
      where.push(`EXISTS (SELECT 1 FROM store_offers o WHERE o.product_id = p.id AND o.is_stale = 0 AND o.store_id IN (${sList.map(() => '?').join(',')}))`);
      binds.push(...sList);
    }
  }
  if (specParams.length > 0) {
    const byKey = new Map();
    for (const sp of specParams.slice(0, 24)) {
      const idx = sp.indexOf('::');
      if (idx <= 0) continue;
      const k = sp.slice(0, idx).trim(), v = sp.slice(idx + 2).trim();
      if (!ALLOWED_SPEC_KEYS.has(k) || !v) continue;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(v);
    }
    for (const [k, vals] of byKey.entries()) {
      where.push(`json_extract(p.specs_json, ?) IN (${vals.map(() => '?').join(',')})`);
      binds.push(`$."${k}"`, ...vals);
    }
  }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  let orderSql = 'ORDER BY p.offers_count DESC, p.popularity DESC, p.id DESC';
  if (ftsQuery && sort === 'popular') orderSql = 'ORDER BY bm25(products_fts, 10.0, 4.0, 2.0, 8.0, 1.0), p.offers_count DESC';
  else if (sort === 'price_asc') orderSql = 'ORDER BY p.min_price ASC, p.offers_count DESC';
  else if (sort === 'price_desc') orderSql = 'ORDER BY p.min_price DESC';
  else if (sort === 'offers_desc') orderSql = 'ORDER BY p.offers_count DESC, p.min_price ASC';
  else if (sort === 'drop_desc') orderSql = 'ORDER BY p.price_drop_pct DESC, p.offers_count DESC';

  const offset = (page - 1) * perPage;
  const facetKeys = (cat && cat !== 'all' && CATEGORY_FACET_KEYS[cat]) ? CATEGORY_FACET_KEYS[cat] : [];
  const facetPromises = facetKeys.map((k) => {
    const jp = `$."${k}"`;
    return env.DB.prepare(
      `SELECT json_extract(specs_json, ?) AS val, COUNT(*) AS cnt
       FROM master_products WHERE category_id = ? AND in_stock = 1 AND json_extract(specs_json, ?) IS NOT NULL AND json_extract(specs_json, ?) != ''
       GROUP BY val ORDER BY cnt DESC LIMIT 10`
    ).bind(jp, cat, jp, jp).all().then((r) => ({ key: k, values: (r.results || []).filter((x) => x.val) }));
  });

  const [countRow, listRes, totalProdsRow, totalOffersRow, multiRow, catCountsRes, brandsRes, lastSyncRow, ...facetResults] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS cnt ${fromClause}${whereSql}`).bind(...binds).first(),
    env.DB.prepare(`SELECT p.* ${fromClause}${whereSql} ${orderSql} LIMIT ? OFFSET ?`).bind(...binds, perPage, offset).all(),
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM master_products').first(),
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM store_offers WHERE is_stale = 0').first(),
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM master_products WHERE offers_count >= 2').first(),
    env.DB.prepare('SELECT category_id, COUNT(*) AS cnt FROM master_products GROUP BY category_id').all(),
    env.DB.prepare(
      cat && cat !== 'all'
        ? 'SELECT brand, COUNT(*) AS cnt FROM master_products WHERE category_id = ? GROUP BY brand ORDER BY cnt DESC LIMIT 24'
        : 'SELECT brand, COUNT(*) AS cnt FROM master_products GROUP BY brand ORDER BY cnt DESC LIMIT 24'
    ).bind(...(cat && cat !== 'all' ? [cat] : [])).all(),
    env.DB.prepare("SELECT value FROM system_state WHERE key = 'last_ingest_at'").first(),
    ...facetPromises
  ]);

  const total = countRow ? countRow.cnt : 0;
  const catCounts = {};
  for (const r of (catCountsRes.results || [])) catCounts[r.category_id] = r.cnt;

  return jsonRes({
    items: (listRes.results || []).map(mapProductRow),
    total, page, perPage, totalPages: Math.max(1, Math.ceil(total / perPage)),
    stats: {
      totalProducts: totalProdsRow ? totalProdsRow.cnt : 0,
      totalOffers: totalOffersRow ? totalOffersRow.cnt : 0,
      multiStoreProducts: multiRow ? multiRow.cnt : 0,
      lastSync: lastSyncRow ? lastSyncRow.value : null
    },
    brands: brandsRes.results || [],
    specFacets: facetResults.filter((f) => f.values && f.values.length >= 2),
    catCounts
  }, 200, 15);
}

async function handleSuggest(url, env) {
  const qRaw = (url.searchParams.get('q') || '').trim();
  if (qRaw.length < 2) return jsonRes({ categories: [], products: [] });
  const parsed = parseSearchQuery(qRaw);
  const ftsQuery = buildFtsMatchString(parsed.tokens);
  const matchedCats = ALL_CATEGORIES.filter((c) => parsed.tokens.some((t) => c.name.toLowerCase().includes(t))).slice(0, 4);
  let products = [];
  if (ftsQuery) {
    const res = await env.DB.prepare(
      `SELECT p.id, p.slug, p.title, p.category_id, p.cat_name, p.img_url, p.min_price, p.offers_count
       FROM products_fts f JOIN master_products p ON p.id = f.rowid
       WHERE products_fts MATCH ? ORDER BY bm25(products_fts, 10.0, 4.0, 2.0, 8.0, 1.0), p.offers_count DESC LIMIT 6`
    ).bind(ftsQuery).all();
    products = (res.results || []).map((r) => ({ id: r.id, slug: r.slug, title: r.title, cat: r.category_id, catName: r.cat_name, img: r.img_url, minPrice: r.min_price, offersCount: r.offers_count }));
  }
  return jsonRes({ categories: matchedCats, products }, 200, 15);
}

async function handleGetProductDetail(idOrSlug, env) {
  const isNum = /^\d+$/.test(idOrSlug);
  const prod = await env.DB.prepare(isNum ? 'SELECT * FROM master_products WHERE id = ?' : 'SELECT * FROM master_products WHERE slug = ?')
    .bind(isNum ? parseInt(idOrSlug, 10) : idOrSlug).first();
  if (!prod) return jsonRes({ error: 'Товар не найден' }, 404);

  const [offersRes, histRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM store_offers WHERE product_id = ? AND is_stale = 0 ORDER BY in_stock DESC, price ASC').bind(prod.id).all(),
    env.DB.prepare('SELECT day_date AS date, min_price AS price, avg_price AS avgPrice FROM price_history WHERE product_id = ? ORDER BY day_date DESC LIMIT 30').bind(prod.id).all()
  ]);
  const data = mapProductRow(prod);
  data.offers = (offersRes.results || []).map((o) => {
    const st = STORE_MAP[o.store_id] || {};
    return { storeId: o.store_id, storeName: o.store_name, color: st.color || '#059669', price: o.price, oldPrice: o.old_price, inStock: o.in_stock === 1, delivery: o.delivery, url: o.url, sourceType: o.source_type, updatedAt: o.updated_at };
  });
  data.history = (histRes.results || []).reverse();
  return jsonRes(data, 200, 10);
}

async function handleSeoHtml(request, url, env) {
  const assetRes = await env.ASSETS.fetch(request);
  const contentType = assetRes.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return assetRes;

  const pSlug = (url.searchParams.get('p') || '').trim();
  const catId = (url.searchParams.get('cat') || '').trim();
  if (!pSlug && (!catId || !CAT_MAP[catId])) return assetRes;

  let html = await assetRes.text();
  let pageTitle = 'QaiArzan — Сравнение цен в Казахстане';
  let pageDesc = 'Сравнение актуальных цен на электронику и бытовую технику в магазинах Казахстана.';
  let ogImage = '', jsonLd = null;

  try {
    if (pSlug) {
      const isNum = /^\d+$/.test(pSlug);
      const prod = await env.DB.prepare(isNum ? 'SELECT * FROM master_products WHERE id = ?' : 'SELECT * FROM master_products WHERE slug = ?')
        .bind(isNum ? parseInt(pSlug, 10) : pSlug).first();
      if (prod) {
        pageTitle = `${prod.title} — от ${fmtKzt(prod.min_price)} | QaiArzan РК`;
        pageDesc = `Сравнить цены на ${prod.title} в Казахстане: от ${fmtKzt(prod.min_price)} (${prod.offers_count} предл.).`;
        ogImage = !isMissingOrPlaceholderImg(prod.img_url, prod.category_id) ? prod.img_url : '';
        jsonLd = {
          '@context': 'https://schema.org', '@type': 'Product', name: prod.title,
          image: ogImage ? [ogImage] : undefined, brand: { '@type': 'Brand', name: prod.brand },
          sku: prod.mpn || String(prod.id),
          offers: { '@type': 'AggregateOffer', priceCurrency: 'KZT', lowPrice: prod.min_price, highPrice: prod.max_price || prod.min_price, offerCount: prod.offers_count || 1, availability: prod.in_stock === 1 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', url: url.href }
        };
      }
    } else if (catId && CAT_MAP[catId]) {
      pageTitle = `${CAT_MAP[catId]} — сравнение цен в Казахстане | QaiArzan`;
      pageDesc = `Актуальные цены на ${CAT_MAP[catId].toLowerCase()} в Technodom, Sulpak, Белый Ветер, Alser.`;
    }
  } catch {}

  const extraHead = [
    `<meta property="og:type" content="${pSlug ? 'product' : 'website'}" />`,
    `<meta property="og:site_name" content="QaiArzan" />`,
    `<meta property="og:title" content="${escAttr(pageTitle)}" />`,
    `<meta property="og:description" content="${escAttr(pageDesc)}" />`,
    `<meta property="og:url" content="${escAttr(url.href)}" />`,
    ogImage ? `<meta property="og:image" content="${escAttr(ogImage)}" />` : '',
    `<link rel="canonical" href="${escAttr(url.href)}" />`,
    jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/<\/script/gi, '<\\/script')}</script>` : ''
  ].filter(Boolean).join('\n  ');

  html = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escAttr(pageTitle)}</title>`)
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${escAttr(pageDesc)}" />`)
    .replace('</head>', `  ${extraHead}\n</head>`);

  const headers = new Headers(assetRes.headers);
  headers.set('Cache-Control', 'public, max-age=120');
  return new Response(html, { status: assetRes.status, headers });
}

async function handleSitemap(origin, env) {
  const rows = await env.DB.prepare('SELECT slug, updated_at FROM master_products ORDER BY offers_count DESC, popularity DESC, id DESC LIMIT 10000').all();
  const today = new Date().toISOString().slice(0, 10);
  const parts = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `<url><loc>${origin}/</loc><lastmod>${today}</lastmod><changefreq>hourly</changefreq><priority>1.0</priority></url>`
  ];
  for (const c of ALL_CATEGORIES) parts.push(`<url><loc>${origin}/?cat=${c.id}</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`);
  for (const r of (rows.results || [])) parts.push(`<url><loc>${origin}/?p=${encodeURIComponent(r.slug)}</loc><lastmod>${String(r.updated_at || today).slice(0, 10)}</lastmod><changefreq>daily</changefreq><priority>0.6</priority></url>`);
  parts.push('</urlset>');
  return new Response(parts.join('\n'), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=1800' } });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: JSON_HEADERS });

    const url = new URL(request.url);
    const { pathname, origin } = url;

    if (pathname === '/robots.txt') {
      return new Response(`User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${origin}/sitemap.xml\n`, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }
      });
    }
    if (pathname === '/sitemap.xml') return await handleSitemap(origin, env);

    if (pathname.startsWith('/api/')) {
      try {
        if (pathname === '/api/health') {
          const row = await env.DB.prepare("SELECT value FROM system_state WHERE key = 'schema_version'").first();
          return jsonRes({ ok: true, version: '3.7.0', schema: row ? row.value : 'unknown', telegram: Boolean(env.TELEGRAM_BOT_TOKEN) });
        }
        if (pathname === '/api/telegram/webhook' && request.method === 'POST') return await handleTelegramWebhook(request, env, origin);
        if (pathname === '/api/admin/telegram-setup' && request.method === 'POST') return await handleTelegramSetup(request, env, origin);
        if (pathname === '/api/admin/overview' && request.method === 'GET') return await handleAdminOverview(request, env);
        if (pathname === '/api/admin/feeds' || pathname.startsWith('/api/admin/feeds/')) return await handleAdminFeeds(request, url, env);
        if (pathname === '/api/admin/catalog-index' && request.method === 'GET') return await handleAdminCatalogIndex(request, url, env);
        if (pathname === '/api/admin/merge' && request.method === 'POST') return await handleAdminMerge(request, env);
        if (pathname === '/api/admin/ingest' && request.method === 'POST') return await handleBulkIngest(request, env, ctx, origin);
        if (pathname === '/api/admin/thin' && request.method === 'GET') return await handleAdminThin(request, url, env);
        if (pathname === '/api/admin/enrich' && request.method === 'POST') return await handleAdminEnrich(request, env);

        if (pathname === '/api/products' && request.method === 'GET') return await handleGetProducts(url, env);
        if (pathname === '/api/products/batch' && request.method === 'GET') return await handleGetProductsBatch(url, env);
        if (pathname === '/api/suggest' && request.method === 'GET') return await handleSuggest(url, env);

        const prodMatch = pathname.match(/^\/api\/products\/([^/]+)$/);
        if (prodMatch && request.method === 'GET') return await handleGetProductDetail(decodeURIComponent(prodMatch[1]), env);

        if (pathname === '/api/stores' && request.method === 'GET') {
          const [countsRes, logsRes] = await Promise.all([
            env.DB.prepare('SELECT store_id, COUNT(*) AS cnt, MAX(updated_at) AS last_upd FROM store_offers WHERE is_stale = 0 GROUP BY store_id').all(),
            env.DB.prepare('SELECT * FROM ingest_logs ORDER BY id DESC LIMIT 20').all()
          ]);
          const byStore = Object.fromEntries((countsRes.results || []).map((r) => [r.store_id, r]));
          const stores = STORES.map((s) => ({ ...s, offersCount: byStore[s.id]?.cnt || 0, lastSync: byStore[s.id]?.last_upd || null }));
          return jsonRes({ stores, recentLogs: logsRes.results || [] }, 200, 15);
        }

        if (pathname === '/api/alerts' && request.method === 'GET') {
          const res = await env.DB.prepare(
            `SELECT a.*, p.title AS product_title, p.slug AS product_slug, p.img_url, p.min_price AS live_min_price
             FROM price_alerts a JOIN master_products p ON p.id = a.product_id ORDER BY a.id DESC LIMIT 50`
          ).all();
          return jsonRes({ alerts: res.results || [], telegramEnabled: Boolean(env.TELEGRAM_BOT_TOKEN) });
        }

        if (pathname === '/api/alerts' && request.method === 'POST') {
          const b = await request.json();
          const pid = parseInt(b.productId, 10), target = parseInt(b.targetPrice, 10);
          const contact = String(b.contact || '').trim().slice(0, 80);
          if (!pid || !target || target < 500) return jsonRes({ error: 'Неверные параметры подписки' }, 400);
          const p = await env.DB.prepare('SELECT id, title, slug, min_price FROM master_products WHERE id = ?').bind(pid).first();
          if (!p) return jsonRes({ error: 'Товар не найден' }, 404);
          const nowIso = new Date().toISOString();
          const status = p.min_price <= target ? 'triggered' : 'active';
          await env.DB.prepare(
            `INSERT INTO price_alerts (product_id, target_price, current_price, contact, city, status, created_at, triggered_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(pid, target, p.min_price, contact, String(b.city || 'Балхаш').slice(0, 40), status, nowIso, status === 'triggered' ? nowIso : null).run();

          let tgSent = false;
          if (env.TELEGRAM_BOT_TOKEN && (contact || env.TELEGRAM_ADMIN_CHAT_ID)) {
            const link = `${origin}/?p=${encodeURIComponent(p.slug)}`;
            const msgText = status === 'triggered'
              ? `🔔 <b>Цена уже достигла цели!</b>\n\n📦 <b>${escAttr(p.title)}</b>\n💸 Сейчас: <b>${fmtKzt(p.min_price)}</b>\n👉 <a href="${link}">Открыть на QaiArzan</a>`
              : `✅ <b>Подписка на цену активна!</b>\n\n📦 <b>${escAttr(p.title)}</b>\n💰 Сейчас: ${fmtKzt(p.min_price)}\n🎯 Цель: <b>${fmtKzt(target)}</b>\n👉 <a href="${link}">Карточка товара</a>`;
            tgSent = (await sendTelegramMessage(env, contact, msgText)).ok;
          }
          return jsonRes({ ok: true, status, tgSent });
        }

        const delAlert = pathname.match(/^\/api\/alerts\/(\d+)$/);
        if (delAlert && request.method === 'DELETE') {
          await env.DB.prepare('DELETE FROM price_alerts WHERE id = ?').bind(parseInt(delAlert[1], 10)).run();
          return jsonRes({ ok: true });
        }

        if (pathname === '/api/bundle/optimize' && request.method === 'POST') {
          const b = await request.json();
          const ids = Array.isArray(b.ids) ? b.ids.map((x) => parseInt(x, 10)).filter(Boolean).slice(0, 20) : [];
          if (!ids.length) return jsonRes({ splitTotal: 0, singleStoreOptions: [], items: [] });

          const ph = ids.map(() => '?').join(',');
          const [pRes, oRes] = await Promise.all([
            env.DB.prepare(`SELECT id, title, category_id, img_url, min_price FROM master_products WHERE id IN (${ph})`).bind(...ids).all(),
            env.DB.prepare(`SELECT product_id, store_id, store_name, price, url FROM store_offers WHERE product_id IN (${ph}) AND is_stale = 0 AND in_stock = 1 ORDER BY price ASC`).bind(...ids).all()
          ]);
          const offersByProd = {};
          for (const o of (oRes.results || [])) {
            if (!offersByProd[o.product_id]) offersByProd[o.product_id] = [];
            offersByProd[o.product_id].push(o);
          }

          let splitTotal = 0;
          const itemsOut = (pRes.results || []).map((p) => {
            const best = (offersByProd[p.id] || [])[0];
            const bestPrice = best ? best.price : p.min_price;
            splitTotal += bestPrice;
            return { id: p.id, title: p.title, cat: p.category_id, img: p.img_url, bestPrice, bestStore: best ? best.store_name : '—', bestUrl: best ? best.url : '#' };
          });

          const singleStoreOptions = STORES.map((st) => {
            let total = 0, covered = 0;
            for (const pid of ids) {
              const found = (offersByProd[pid] || []).find((o) => o.store_id === st.id);
              if (found) { total += found.price; covered++; }
            }
            return { storeId: st.id, storeName: st.name, color: st.color, total, covered, totalRequested: ids.length };
          }).filter((x) => x.covered > 0).sort((a, b) => (b.covered - a.covered) || (a.total - b.total)).slice(0, 5);

          return jsonRes({ splitTotal, items: itemsOut, singleStoreOptions });
        }

        return jsonRes({ error: 'API маршрут не найден' }, 404);
      } catch (err) {
        return jsonRes({ error: String(err && err.message ? err.message : err) }, 500);
      }
    }

    if (env.ASSETS) {
      if (pathname === '/admin' || pathname === '/admin/') {
        return env.ASSETS.fetch(new Request(new URL('/admin.html', origin), request));
      }
      if (pathname === '/' || pathname === '/index.html') {
        return await handleSeoHtml(request, url, env);
      }
      return env.ASSETS.fetch(request);
    }
    return new Response('QaiArzan 3.7 API ready', { status: 200 });
  },

  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    ctx.waitUntil((async () => {
      const cutoff = new Date(Date.now() - 168 * 3600 * 1000).toISOString();
      await env.DB.prepare('UPDATE store_offers SET is_stale = 1 WHERE updated_at < ? AND is_stale = 0').bind(cutoff).run();
    })());
  }
};