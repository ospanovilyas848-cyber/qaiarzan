import { classifyProduct } from '../classifier.js';
import { detectBrand, normalizeSpecs, buildMatchKey, toSlug } from '../matcher.js';

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  'Accept-Language': 'ru-RU,ru;q=0.9,kk;q=0.8,en-US;q=0.7',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8'
};

export async function fetchWithTimeout(url, extraHeaders = {}, timeoutMs = 14000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { ...BROWSER_HEADERS, ...extraHeaders },
      redirect: 'follow',
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtml(s) {
  return String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getAttr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}=["']([^"']+)["']`, 'i'));
  return m ? decodeHtml(m[1]) : '';
}

function extractMpnFromTitle(title) {
  const m = String(title || '').match(/\(([A-Z0-9][A-Z0-9\-/]{4,24})\)\s*$/);
  return m ? m[1] : null;
}

function extractPricesNoInstallment(htmlSnippet) {
  // Сначала убираем HTML-теги, чтобы "13 966 ₸</span><span>× 24 мес" склеилось в одну строку
  const textOnly = decodeHtml(htmlSnippet)
    .replace(/в\s*рассрочку[^₸]{0,40}\d[\d\s\u00A0]{1,10}\s*(?:₸|тг)(?:\s*[xх×]\s*\d+)?/gi, ' ')
    .replace(/(?:от\s*)?\d[\d\s\u00A0]{1,10}\s*(?:₸|тг)\s*(?:[xх×]\s*\d+|\/\s*мес|в\s*мес)/gi, ' ')
    .replace(/\d+\s*(?:мес|месяц\w*)\s*(?:по\s*)?\d[\d\s\u00A0]{1,10}\s*(?:₸|тг)/gi, ' ');

  const found = [];
  for (const m of textOnly.matchAll(/(\d{1,3}(?:[\s\u00A0]\d{3})+|\d{4,7})\s*(?:₸|тг|KZT)/gi)) {
    const val = parseInt(m[1].replace(/[^\d]/g, ''), 10);
    if (val >= 500 && val <= 20000000) found.push(val);
  }
  return found;
}

function extractBestImage(htmlBlock, baseOrigin, preferredHostRx = null) {
  const candidates = [];
  const patterns = [
    /(?:data-src|data-original|data-lazy|data-srcset|srcset|src)=["']([^"']+\.(?:webp|jpg|jpeg|png)[^"']*)["']/gi,
    /background-image:\s*url\(["']?([^"')]+?\.(?:webp|jpg|jpeg|png)[^"')]*?)["']?\)/gi
  ];

  for (const rx of patterns) {
    for (const m of htmlBlock.matchAll(rx)) {
      let raw = m[1].split(',')[0].trim().split(/\s+/)[0];
      if (!raw || /data:image|spacer|pixel|logo|icon|sprite|no_photo|placeholder|badge|gift|sticker|sbonus|s-bonus|bonus|cashback|credit|installment|halyk|freedom|jusan|banner|promo|\.svg(\?|$)/i.test(raw)) continue;
      if (raw.startsWith('//')) raw = 'https:' + raw;
      else if (raw.startsWith('/')) raw = baseOrigin + raw;
      if (!raw.startsWith('http')) continue;
      candidates.push(raw);
    }
  }
  if (!candidates.length) return '';
  if (preferredHostRx) {
    const pref = candidates.find((u) => preferredHostRx.test(u));
    if (pref) return pref;
  }
  return candidates[0];
}

function parseJsonLdProducts(html, baseOrigin, forcedCategoryId = null) {
  const found = [];
  const scripts = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of scripts) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const nodes = [];
      const walk = (obj) => {
        if (!obj || typeof obj !== 'object') return;
        if (Array.isArray(obj)) { obj.forEach(walk); return; }
        if (obj['@type'] === 'Product' || obj['@type'] === 'ListItem') nodes.push(obj);
        if (obj.itemListElement) walk(obj.itemListElement);
        if (obj['@graph']) walk(obj['@graph']);
        if (obj.item && typeof obj.item === 'object') walk(obj.item);
      };
      walk(parsed);

      for (const n of nodes) {
        const prod = n['@type'] === 'Product' ? n : (n.item && n.item['@type'] === 'Product' ? n.item : null);
        if (!prod || !prod.name) continue;
        const off = Array.isArray(prod.offers) ? prod.offers[0] : prod.offers;
        const price = parseInt(String(off?.price || off?.lowPrice || 0).replace(/[^\d]/g, ''), 10);
        if (!price || price < 500) continue;

        const title = decodeHtml(prod.name);
        const cls = forcedCategoryId ? { id: forcedCategoryId } : classifyProduct(title, '', price);
        if (!cls) continue;
        const brandName = typeof prod.brand === 'object' ? prod.brand?.name : prod.brand;
        const brand = detectBrand(title, brandName || '');
        let url = prod.url || off?.url || '';
        if (url && !url.startsWith('http')) url = baseOrigin + (url.startsWith('/') ? '' : '/') + url;
        if (!url) continue;
        let img = Array.isArray(prod.image) ? prod.image[0] : (typeof prod.image === 'object' ? prod.image?.url : prod.image);
        if (img && !String(img).startsWith('http')) img = baseOrigin + (String(img).startsWith('/') ? '' : '/') + img;

        found.push({
          externalId: String(prod.sku || prod.mpn || toSlug(url)).slice(0, 80),
          gtinEan: prod.gtin13 || prod.gtin || null,
          mpn: prod.mpn || prod.sku || extractMpnFromTitle(title),
          matchKey: buildMatchKey(cls.id, brand, title),
          slug: toSlug(title),
          title,
          brand,
          categoryId: cls.id,
          imgUrl: img || '',
          specs: normalizeSpecs({}, cls.id, title, brand),
          price,
          oldPrice: null,
          inStock: !off?.availability || !String(off.availability).includes('OutOfStock'),
          delivery: '1–3 дня',
          url,
          popularity: 200
        });
      }
    } catch {}
  }
  return found;
}

const TECHNODOM_CATEGORIES = [
  ['smartfony', 'smartphones'], ['planshety', 'tablets'], ['smart-chasy', 'smartwatches'],
  ['vneshnie-akkumuljatory', 'powerbanks'], ['zarjadnye-ustrojstva', 'chargers'],
  ['kabeli-i-perehodniki', 'cables'], ['karty-pamjati', 'memorycards'],
  ['noutbuki', 'laptops'], ['monitory', 'monitors'], ['sistemnye-bloki', 'pcs'],
  ['televizory', 'tvs'], ['proektory', 'projectors'], ['mfu', 'mfu'], ['printery', 'mfu'], ['skanery', 'scanners'],
  ['videokarty', 'gpus'], ['processory', 'cpus'], ['materinskie-platy', 'motherboards'],
  ['operativnaja-pamjat', 'ram'], ['ssd-nakopiteli', 'ssd'], ['zhestkie-diski', 'hdd'],
  ['bloki-pitanija', 'psu'], ['korpusa', 'cases'], ['kulery-dlja-processorov', 'coolers'],
  ['myshi', 'mice'], ['klaviatury', 'keyboards'], ['kovriki-dlja-myshi', 'mousepads'],
  ['igrovye-pristavki', 'gamepads'], ['gejmpady', 'gamepads'], ['igrovye-naushniki', 'gaming_headsets'], ['jekshn-kamery', 'actioncams'],
  ['naushniki', 'headphones'], ['portativnaja-akustika', 'speakers'], ['mikrofony', 'microphones'],
  ['veb-kamery', 'webcams'], ['wi-fi-routery', 'routers'],
  ['holodil-niki', 'fridges'], ['stiral-nye-mashiny', 'washers'], ['pylesosy', 'robots'], ['roboty-pylesosy', 'robots'],
  ['mikrovolnovye-pechi', 'microwaves'], ['jelektrochajniki', 'kettles'], ['kofemashiny', 'coffee'],
  ['utjugi', 'steamers'], ['otparivateli', 'steamers'], ['feny', 'stylers']
];

// Проверенные рабочие разделы Sulpak (без 404)
const SULPAK_CATEGORIES = [
  ['smartfoniy', 'smartphones'], ['planshetiy', 'tablets'], ['smart_chasiy', 'smartwatches'],
  ['noutbuki', 'laptops'], ['monitoriy', 'monitors'], ['televizoriy', 'tvs'],
  ['mfu', 'mfu'], ['videokartiy', 'gpus'], ['processoriy', 'cpus'],
  ['ssd_nakopiteli', 'ssd'], ['naushniki', 'headphones'], ['portativnaya_akustika', 'speakers'],
  ['wi_fi_routeriy', 'routers'], ['holodilniki', 'fridges'], ['stiralniye_mashiniy', 'washers'],
  ['pilesosiy', 'robots'], ['mikrovolnoviye_pechi', 'microwaves'], ['elektrochayniki', 'kettles'],
  ['kofemashiniy', 'coffee'], ['utyugi', 'steamers'], ['feniy', 'stylers']
];

const SHOPKZ_CATEGORIES = [
  ['smartfony', 'smartphones'], ['planshety', 'tablets'], ['umnye-chasy', 'smartwatches'],
  ['portativnye-zaryadnye-ustroystva', 'powerbanks'], ['zaryadnye-ustroystva', 'chargers'],
  ['karty-pamyati', 'memorycards'], ['noutbuki', 'laptops'], ['monitory', 'monitors'],
  ['kompyutery', 'pcs'], ['televizory', 'tvs'], ['proektory', 'projectors'], ['mfu', 'mfu'], ['skanery', 'scanners'],
  ['videokarty', 'gpus'], ['protsessory', 'cpus'], ['materinskie-platy', 'motherboards'],
  ['operativnaya-pamyat', 'ram'], ['ssd-diski', 'ssd'], ['zhestkie-diski', 'hdd'],
  ['bloki-pitaniya', 'psu'], ['korpusa', 'cases'], ['kulery-dlya-protsessora', 'coolers'],
  ['myshi', 'mice'], ['klaviatury', 'keyboards'], ['kovriki-dlya-myshi', 'mousepads'],
  ['geympady', 'gamepads'], ['naushniki', 'headphones'], ['kolonki', 'speakers'],
  ['mikrofony', 'microphones'], ['veb-kamery', 'webcams'], ['marshrutizatory', 'routers'],
  ['holodilniki', 'fridges'], ['stiralnye-mashiny', 'washers'], ['pylesosy', 'robots'],
  ['mikrovolnovye-pechi', 'microwaves'], ['elektrochayniki', 'kettles'], ['kofemashiny', 'coffee']
];

const ALSER_CATEGORIES = [
  ['smartfony', 'smartphones'], ['planshety', 'tablets'], ['smart-casy', 'smartwatches'],
  ['noutbuki', 'laptops'], ['monitory', 'monitors'], ['televizory', 'tvs'],
  ['nausniki', 'headphones'], ['holodilniki', 'fridges'], ['stiralnye-masiny', 'washers'],
  ['pylesosy', 'robots'], ['mikrovolnovye-peci', 'microwaves'], ['kofemasiny', 'coffee']
];

export const ADAPTERS = {
  technodom: {
    storeId: 'technodom',
    name: 'Technodom',
    categories: TECHNODOM_CATEGORIES,
    testUrl: (slug, page = 1) => `https://api.technodom.kz/katalog/api/v1/products/category/${slug}?city_id=5f5f1e3b4c8a49e692fefd70&limit=48&page=${page}&sorting=score`,
    async fetchPage(slug, catId, page = 1) {
      const url = this.testUrl(slug, page);
      const res = await fetchWithTimeout(url, {
        Accept: 'application/json',
        Origin: 'https://www.technodom.kz',
        Referer: 'https://www.technodom.kz/'
      });
      const data = await res.json();
      const list = data?.payload || [];
      const out = [];
      for (const it of list) {
        const price = parseInt(String(it.price || 0).replace(/[^\d]/g, ''), 10);
        const oldPrice = parseInt(String(it.old_price || 0).replace(/[^\d]/g, ''), 10) || null;
        const title = String(it.title || '').trim();
        if (!title || price < 500) continue;
        const brand = detectBrand(title, it.brand || '');
        const imgRaw = Array.isArray(it.images) ? it.images[0] : '';
        const imgUrl = imgRaw
          ? (String(imgRaw).startsWith('http') ? imgRaw : `https://api.technodom.kz/f3/api/v1/images/800/800/${imgRaw}.jpg`)
          : '';
        const rawSpecs = {};
        if (Array.isArray(it.short_description)) {
          for (const sd of it.short_description) {
            if (sd?.title && sd?.values?.length) {
              rawSpecs[sd.title] = sd.values.map((v) => v.value_ru || v.value).filter(Boolean).join(', ');
            }
          }
        }
        out.push({
          externalId: String(it.sku || it.id || toSlug(title)),
          mpn: it.sku ? String(it.sku) : extractMpnFromTitle(title),
          matchKey: buildMatchKey(catId, brand, title),
          slug: toSlug(title),
          title,
          brand,
          categoryId: catId,
          imgUrl,
          specs: normalizeSpecs(rawSpecs, catId, title, brand),
          price,
          oldPrice: oldPrice && oldPrice > price ? oldPrice : null,
          inStock: it.in_stock !== false,
          delivery: '1–2 дня',
          url: it.uri ? `https://www.technodom.kz/p/${it.uri}` : `https://www.technodom.kz/search?r46_search_query=${encodeURIComponent(title)}`,
          popularity: Math.min(5000, 150 + (it.reviews || 0) * 10 + (it.rating ? Math.round(it.rating * 20) : 0))
        });
      }
      return out;
    }
  },

  sulpak: {
    storeId: 'sulpak',
    name: 'Sulpak',
    categories: SULPAK_CATEGORIES,
    testUrl: (slug, page = 1) => `https://www.sulpak.kz/f/${slug}?page=${page}`,
    async fetchPage(slug, catId, page = 1) {
      const url = this.testUrl(slug, page);
      const res = await fetchWithTimeout(url);
      const html = await res.text();

      const fromLd = parseJsonLdProducts(html, 'https://www.sulpak.kz', catId);
      if (fromLd.length > 0) return fromLd;

      const out = [];
      const seen = new Set();
      const chunks = html.split(/(?=<div[^>]+class=["'][^"']*\bproduct__item\b[^"']*product__item-js)/i);
      const cardBlocks = chunks.length > 1
        ? chunks.slice(1)
        : html.split(/(?=<div[^>]+class=["'][^"']*\bproduct__item\b(?![-_]))/i).slice(1);

      for (const rawBlk of cardBlocks) {
        const blk = rawBlk.slice(0, 10000);
        const openTag = blk.slice(0, 700);

        let title = getAttr(openTag, 'data-name');
        let price = parseInt(getAttr(openTag, 'data-price').replace(/[^\d]/g, ''), 10) || 0;
        let oldPrice = null;
        let code = getAttr(openTag, 'data-code') || getAttr(openTag, 'data-id');
        const rawBrand = getAttr(openTag, 'data-brand');

        const linkM = blk.match(/<a[^>]+href=["'](\/g\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/i)
          || blk.match(/href=["'](\/g\/[^"'#?]+)["']/i);
        const href = linkM ? linkM[1] : '';

        if (!title) {
          const titleDiv = blk.match(/class=["'][^"']*product__item-name[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/i);
          if (titleDiv) title = decodeHtml(titleDiv[1]);
          else if (linkM && linkM[2]) title = decodeHtml(linkM[2]);
          else {
            const altM = blk.match(/alt=["']([^"']{8,160})["']/i);
            if (altM) title = decodeHtml(altM[1]).replace(/\s*-\s*фото\s*\d+$/i, '');
          }
        }

        if (!price) {
          const prices = extractPricesNoInstallment(blk);
          if (prices.length >= 2) {
            price = Math.min(...prices);
            const mx = Math.max(...prices);
            if (mx > price && mx < price * 2.2) oldPrice = mx;
          } else if (prices.length === 1) {
            price = prices[0];
          }
        }

        if (!title || title.length < 5 || !price || price < 500) continue;
        const keyId = code || href || toSlug(title);
        if (seen.has(keyId)) continue;
        seen.add(keyId);

        const imgUrl = extractBestImage(blk, 'https://www.sulpak.kz', /(cms\/Photo|object\.pscloud\.io\/cms|cdn\.sulpak\.kz\/p\/)/i);

        const rawSpecs = {};
        const descM = blk.match(/class=["'][^"']*product__item-description[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
        if (descM) {
          const parts = decodeHtml(descM[1]).split(/\s*\/\s*/);
          for (const p of parts) {
            const ci = p.indexOf(':');
            if (ci > 2 && ci < 45) rawSpecs[p.slice(0, ci).trim()] = p.slice(ci + 1).trim();
          }
        }

        const brand = detectBrand(title, rawBrand);
        out.push({
          externalId: String(code || toSlug(href).slice(-50)),
          mpn: code ? String(code) : extractMpnFromTitle(title),
          matchKey: buildMatchKey(catId, brand, title),
          slug: toSlug(title),
          title,
          brand,
          categoryId: catId,
          imgUrl,
          specs: normalizeSpecs(rawSpecs, catId, title, brand),
          price,
          oldPrice,
          inStock: !/нет в наличии|товар закончился/i.test(blk),
          delivery: '1–3 дня',
          url: href ? `https://www.sulpak.kz${href}` : `https://www.sulpak.kz/Search?q=${encodeURIComponent(title)}`,
          popularity: 240
        });
      }
      return out;
    }
  },

  shopkz: {
    storeId: 'shopkz',
    name: 'Белый Ветер',
    categories: SHOPKZ_CATEGORIES,
    testUrl: (slug, page = 1) => `https://shop.kz/offers/${slug}/?PAGEN_1=${page}`,
    async fetchPage(slug, catId, page = 1) {
      const url = this.testUrl(slug, page);
      const res = await fetchWithTimeout(url);
      const html = await res.text();

      const out = [];
      const seen = new Set();

      let cardBlocks = html.split(/(?=<div[^>]+class=["'][^"']*\bbx_catalog_item\b(?![_-]))/i).slice(1);
      if (cardBlocks.length < 2) {
        const offerLinks = [...html.matchAll(/<a[^>]+href=["'](\/offer\/[^"'#?]+)["'][^>]*>/gi)];
        const uniquePositions = [];
        const seenHrefPos = new Set();
        for (const m of offerLinks) {
          if (seenHrefPos.has(m[1])) continue;
          seenHrefPos.add(m[1]);
          uniquePositions.push({ href: m[1], idx: m.index });
        }
        cardBlocks = uniquePositions.map((pos, i) => {
          const start = Math.max(0, pos.idx - 800);
          const nextIdx = uniquePositions[i + 1] ? Math.max(pos.idx + 100, uniquePositions[i + 1].idx - 400) : pos.idx + 20000;
          return html.slice(start, Math.min(html.length, nextIdx, pos.idx + 24000));
        });
      }

      for (const rawBlk of cardBlocks) {
        const blk = rawBlk.slice(0, 24000);
        const linkMatches = [...blk.matchAll(/<a[^>]+href=["'](\/offer\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
        if (!linkMatches.length) continue;

        const href = linkMatches[0][1];
        if (seen.has(href)) continue;

        let title = '';
        for (const lm of linkMatches) {
          const txt = decodeHtml(lm[2]);
          const tAttr = getAttr(lm[0], 'title');
          if (txt.length >= 8 && txt.length > title.length) title = txt;
          else if (tAttr.length >= 8 && tAttr.length > title.length) title = tAttr;
        }
        if (!title) {
          const altM = blk.match(/<img[^>]+alt=["']([^"']{8,180})["']/i);
          if (altM) title = decodeHtml(altM[1]);
        }
        if (!title || title.length < 6) continue;

        const priceZoneM = blk.match(/bx_price[\s\S]{0,6000}/i);
        const prices = extractPricesNoInstallment(priceZoneM ? priceZoneM[0] : blk);
        if (!prices.length) continue;

        const price = Math.min(...prices);
        const maxP = Math.max(...prices);
        const oldPrice = maxP > price && maxP < price * 1.8 ? maxP : null;
        if (price < 500) continue;

        seen.add(href);

        const imgUrl = extractBestImage(blk, 'https://static.shop.kz', /(static\.shop\.kz|upload\/(?:iblock|resize_cache))/i);

        const rawSpecs = {};
        const propMatches = blk.matchAll(/class=["'][^"']*bx_catalog_item_prop_name[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>[\s\S]{0,160}?class=["'][^"']*bx_catalog_item_prop_val[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/gi);
        for (const pm of propMatches) {
          rawSpecs[decodeHtml(pm[1]).replace(/:$/, '')] = decodeHtml(pm[2]);
        }

        const brand = detectBrand(title);
        const mpn = extractMpnFromTitle(title);
        out.push({
          externalId: toSlug(href).slice(-60),
          mpn,
          matchKey: buildMatchKey(catId, brand, title),
          slug: toSlug(title),
          title,
          brand,
          categoryId: catId,
          imgUrl,
          specs: normalizeSpecs(rawSpecs, catId, title, brand),
          price,
          oldPrice,
          inStock: !/нет в наличии|ожидается поступление/i.test(blk),
          delivery: '1–2 дня',
          url: `https://shop.kz${href}`,
          popularity: 260
        });
      }
      return out;
    }
  },

  alser: {
    storeId: 'alser',
    name: 'Alser',
    categories: ALSER_CATEGORIES,
    testUrl: (slug, page = 1) => `https://alser.kz/c/${slug}?page=${page}`,
    async fetchPage(slug, catId, page = 1) {
      const url = this.testUrl(slug, page);
      const res = await fetchWithTimeout(url);
      const html = await res.text();

      const fromLd = parseJsonLdProducts(html, 'https://alser.kz', catId);
      if (fromLd.length > 0) return fromLd;

      const out = [];
      // Группируем все вхождения одной и той же ссылки /p/<slug> внутри одной карточки
      const linkMatches = [...html.matchAll(/<a[^>]+href=["'](\/p\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
      const groups = [];
      const byHref = new Map();

      for (const m of linkMatches) {
        const href = m[1];
        const txt = decodeHtml(m[2]);
        const tAttr = getAttr(m[0], 'title');
        const candTitle = txt.length >= tAttr.length ? txt : tAttr;

        if (!byHref.has(href)) {
          const g = { href, firstIdx: m.index, lastEnd: m.index + m[0].length, title: candTitle };
          byHref.set(href, g);
          groups.push(g);
        } else {
          const g = byHref.get(href);
          if (m.index - g.lastEnd < 4500) {
            g.lastEnd = m.index + m[0].length;
          }
          if (candTitle.length > g.title.length) g.title = candTitle;
        }
      }

      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        const prevEnd = i > 0 ? groups[i - 1].lastEnd : Math.max(0, g.firstIdx - 1200);
        const nextStart = i + 1 < groups.length ? groups[i + 1].firstIdx : Math.min(html.length, g.lastEnd + 2500);

        const cardStart = Math.max(prevEnd, g.firstIdx - 1000);
        const cardEnd = Math.min(html.length, nextStart, g.lastEnd + 2500);
        const cardHtml = html.slice(cardStart, cardEnd);

        let title = g.title;
        if (!title || title.length < 6) {
          const altM = cardHtml.match(/<img[^>]+alt=["']([^"']{8,180})["']/i);
          if (altM) title = decodeHtml(altM[1]);
        }
        if (!title || title.length < 6) continue;

        const prices = extractPricesNoInstallment(cardHtml);
        if (!prices.length) continue;

        // Берём минимальную полную цену (рассрочка уже вырезана), а старую цену если она выше
        const validPrices = prices.filter((p) => p >= 2500);
        if (!validPrices.length) continue;
        const price = Math.min(...validPrices);
        const maxP = Math.max(...validPrices);
        const oldPrice = maxP > price && maxP < price * 1.9 ? maxP : null;

        const imgUrl = extractBestImage(cardHtml, 'https://img.alser.kz', /(img\.alser\.kz|s3s\.alser\.kz|alser)/i);
        const brand = detectBrand(title);

        out.push({
          externalId: toSlug(g.href).slice(-60),
          mpn: extractMpnFromTitle(title),
          matchKey: buildMatchKey(catId, brand, title),
          slug: toSlug(title),
          title,
          brand,
          categoryId: catId,
          imgUrl,
          specs: normalizeSpecs({}, catId, title, brand),
          price,
          oldPrice,
          inStock: !/нет в наличии|товар закончился/i.test(cardHtml),
          delivery: '1–3 дня',
          url: `https://alser.kz${g.href}`,
          popularity: 210
        });
      }

      return out;
    }
  }
};