import fs from 'node:fs';
import { Readable } from 'node:stream';
import { classifyProduct } from './classifier.js';
import { detectBrand, normalizeSpecs, buildMatchKey, toSlug } from './matcher.js';

function decodeXml(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

function toKzt(price, currency) {
  const c = (currency || 'KZT').toUpperCase();
  if (c === 'KZT' || c === 'ТГ') return Math.round(price);
  if (c === 'RUB' || c === 'RUR') return Math.round(price * 5.2);
  if (c === 'USD') return Math.round(price * 515);
  if (c === 'EUR') return Math.round(price * 555);
  return Math.round(price);
}

/**
 * Потоковый парсер YML/XML фидов любого размера (10 МБ — 300+ МБ).
 * Не грузит весь файл в ОЗУ, отдаёт товары пачками через onBatch(items).
 */
export async function streamYmlSource({ url, filePath, storeId, batchSize = 50, maxItems = 50000, onBatch }) {
  let nodeStream;
  if (filePath) {
    nodeStream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 128 * 1024 });
  } else {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'QaiArzan-Harvester/3.0 (+https://qaiarzan.kz)' }
    });
    if (!res.ok) throw new Error(`Ошибка загрузки YML HTTP ${res.status}`);
    nodeStream = Readable.fromWeb(res.body);
    nodeStream.setEncoding('utf8');
  }

  const categories = {};
  let buffer = '';
  let batch = [];
  let seen = 0;
  let accepted = 0;
  let rejected = 0;

  for await (const chunk of nodeStream) {
    buffer += chunk;

    // Извлекаем словарь <category id="...">...</category> из шапки YML
    if (seen === 0 && buffer.includes('</categories>')) {
      const catMatches = buffer.matchAll(/<category\s+[^>]*id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/category>/gi);
      for (const m of catMatches) {
        categories[m[1]] = decodeXml(m[2]);
      }
    }

    let endIdx;
    while ((endIdx = buffer.indexOf('</offer>')) !== -1) {
      const startIdx = buffer.indexOf('<offer');
      if (startIdx === -1 || startIdx > endIdx) {
        buffer = buffer.slice(endIdx + 8);
        continue;
      }

      const offerXml = buffer.slice(startIdx, endIdx + 8);
      buffer = buffer.slice(endIdx + 8);
      seen++;

      const idAttr = (offerXml.match(/<offer[^>]*\bid=["']([^"']+)["']/i) || [])[1] || String(seen);
      const availAttr = (offerXml.match(/<offer[^>]*\bavailable=["']([^"']+)["']/i) || [])[1] || 'true';
      const inStock = availAttr.toLowerCase() !== 'false';

      const name = getTag(offerXml, 'name') || `${getTag(offerXml, 'vendor')} ${getTag(offerXml, 'model')}`.trim();
      const rawPrice = parseFloat(getTag(offerXml, 'price').replace(/[^\d.]/g, '')) || 0;
      const rawOldPrice = parseFloat(getTag(offerXml, 'oldprice').replace(/[^\d.]/g, '')) || 0;
      const currency = getTag(offerXml, 'currencyId') || 'KZT';
      const price = toKzt(rawPrice, currency);
      const oldPrice = rawOldPrice > rawPrice ? toKzt(rawOldPrice, currency) : null;
      const catIdXml = getTag(offerXml, 'categoryId');
      const sourceCatName = categories[catIdXml] || '';
      const offerUrl = getTag(offerXml, 'url');
      const imgUrl = getTag(offerXml, 'picture');
      const vendor = getTag(offerXml, 'vendor');
      const barcode = getTag(offerXml, 'barcode');
      const vendorCode = getTag(offerXml, 'vendorCode');

      const cls = classifyProduct(name, sourceCatName, price);
      if (!cls || !offerUrl || price < 300) {
        rejected++;
        continue;
      }

      const rawSpecs = {};
      const paramMatches = offerXml.matchAll(/<param\s+[^>]*name=["']([^"']+)["'][^>]*>([\s\S]*?)<\/param>/gi);
      for (const pm of paramMatches) {
        rawSpecs[decodeXml(pm[1])] = decodeXml(pm[2]);
      }

      const brand = detectBrand(name, vendor);
      const specs = normalizeSpecs(rawSpecs);

      batch.push({
        externalId: idAttr,
        matchKey: buildMatchKey(cls.id, brand, name),
        slug: toSlug(`${brand} ${name}`),
        gtinEan: barcode || null,
        mpn: vendorCode || null,
        title: name,
        brand,
        categoryId: cls.id,
        imgUrl,
        specs,
        price,
        oldPrice,
        inStock,
        delivery: '1–3 дня',
        url: offerUrl,
        popularity: 100
      });
      accepted++;

      if (batch.length >= batchSize) {
        await onBatch(batch, { seen, accepted, rejected });
        batch = [];
      }

      if (accepted >= maxItems) {
        nodeStream.destroy();
        break;
      }
    }

    if (buffer.length > 2 * 1024 * 1024) {
      buffer = buffer.slice(-512 * 1024);
    }
  }

  if (batch.length > 0) {
    await onBatch(batch, { seen, accepted, rejected });
  }

  return { seen, accepted, rejected };
}