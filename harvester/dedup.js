/**
 * QaiArzan 4.2 — Умный склейщик дублей между магазинами РК (Dedup Engine)
 *
 * Режимы:
 *   node harvester/dedup.js --dry-run   (показывает найденные пары без изменений в D1)
 *   node harvester/dedup.js --apply     (объединяет дубли в D1 и растит число карточек "2+ магазина")
 */
import fs from 'node:fs';
import path from 'node:path';
import { toSlug } from './matcher.js';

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

const COLOR_TOKENS = {
  black: 'black', 'черный': 'black', 'чёрный': 'black', 'черная': 'black', 'черное': 'black', obsidian: 'black', midnight: 'black', phantom: 'black', onyx: 'black', jet: 'black',
  white: 'white', 'белый': 'white', 'белая': 'white', 'белое': 'white', starlight: 'white', ivory: 'white', pearl: 'white', porcelain: 'white',
  gray: 'gray', grey: 'gray', 'серый': 'gray', 'серая': 'gray', 'серое': 'gray', graphite: 'gray', 'графитовый': 'gray', 'графит': 'gray', titanium: 'gray', 'титановый': 'gray',
  silver: 'silver', 'серебристый': 'silver', 'серебряный': 'silver',
  blue: 'blue', 'синий': 'blue', 'синяя': 'blue', 'голубой': 'blue', 'темно-синий': 'blue', ultramarine: 'blue', navy: 'blue', sky: 'blue', cyan: 'blue', glacier: 'blue',
  green: 'green', 'зеленый': 'green', 'зелёный': 'green', 'зеленая': 'green', olive: 'green', teal: 'green', mint: 'green', emerald: 'green',
  red: 'red', 'красный': 'red', 'красная': 'red',
  burgundy: 'burgundy', 'бордовый': 'burgundy',
  gold: 'gold', 'золотой': 'gold', 'золотистый': 'gold', desert: 'gold', champagne: 'gold',
  pink: 'pink', 'розовый': 'pink', 'розовая': 'pink', rose: 'pink',
  purple: 'purple', violet: 'purple', lavender: 'purple', 'фиолетовый': 'purple', 'лавандовый': 'purple', 'сиреневый': 'purple',
  orange: 'orange', 'оранжевый': 'orange', cosmic: 'orange',
  beige: 'beige', 'бежевый': 'beige', brown: 'brown', 'коричневый': 'brown', yellow: 'yellow', 'желтый': 'yellow', 'жёлтый': 'yellow'
};

const COLOR_SENSITIVE_CATS = new Set(['smartphones', 'tablets', 'smartwatches', 'headphones', 'fridges', 'washers', 'kettles', 'microwaves']);

const TIER_WORDS = new Set(['pro', 'max', 'plus', 'ultra', 'mini', 'lite', 'fe', 'se', 'air', 'ti', 'super', 'xt', 'xtx', 'xl', 'xxl', 'fold', 'flip', 'slim', 'neo', 'edge', 'note']);

const NOISE_WORDS = new Set([
  'смартфон', 'телефон', 'мобильный', 'ноутбук', 'ультрабук', 'игровой', 'игровая', 'игровые', 'монитор', 'видеокарта', 'процессор',
  'материнская', 'плата', 'оперативная', 'память', 'модуль', 'памяти', 'комплект', 'модулей', 'накопитель', 'твердотельный', 'внутренний',
  'жесткий', 'жёсткий', 'диск', 'блок', 'питания', 'корпус', 'компьютерный', 'кулер', 'мышь', 'компьютерная', 'клавиатура', 'механическая',
  'наушники', 'беспроводные', 'гарнитура', 'колонка', 'портативная', 'умная', 'телевизор', 'холодильник', 'стиральная', 'машина',
  'пылесос', 'робот', 'микроволновая', 'печь', 'чайник', 'электрический', 'электрочайник', 'кофемашина', 'кофеварка', 'фен',
  'стайлер', 'утюг', 'отпариватель', 'планшет', 'часы', 'смарт', 'роутер', 'маршрутизатор', 'принтер', 'мфу', 'сканер', 'проектор',
  'геймпад', 'консоль', 'приставка', 'для', 'пк', 'ноутбука', 'с', 'и', 'в', 'на', 'от', 'по', 'без', 'new', 'official', 'kz', 'eac',
  'global', 'ru', 'eu', 'cn', 'ram', 'rom', 'dual', 'sim', '5g', '4g', 'lte', 'nfc', 'box', 'oem', 'original', 'awesome', 'light', 'dark', 'deep', 'bright', 'natural', 'space', 'mist'
]);

function extractRealMpn(title, rawMpn) {
  const candidates = [];
  if (rawMpn) candidates.push(String(rawMpn).trim());
  for (const m of String(title || '').matchAll(/\(([A-Z0-9][A-Z0-9\-/_]{4,24})\)/g)) candidates.push(m[1]);
  for (const m of String(title || '').matchAll(/\b([A-Z]{2,5}[0-9]{2,}[A-Z0-9-]{2,18})\b/g)) candidates.push(m[1]);

  for (const c of candidates) {
    const clean = c.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    // Настоящий MPN содержит И буквы, И цифры, длиной >= 6 (отсекаем чисто числовые коды магазинов)
    if (clean.length >= 6 && /[A-Z]/.test(clean) && /\d/.test(clean) && !/^(DDR[45]|RTX\d|GTX\d|USB\d|HDMI\d|WIFI\d|IP6\d|128GB|256GB|512GB|1000W|\d+MHZ|\d+GB|\d+TB)$/i.test(clean)) {
      return clean;
    }
  }
  return null;
}

function buildStrictSignature(item) {
  const brandSlug = toSlug(item.brand || 'kz') || 'kz';
  if (brandSlug === 'kz' || brandSlug.length < 2) return null;

  let t = String(item.title || '').toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    // Срезаем технодомовский хвост "/6.9/48" после памяти
    .replace(/(\d+\s*(?:гб|gb|тб|tb))\/\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)*/gi, '$1 ')
    // Стандартизируем единицы
    .replace(/\b(\d{1,2})\s*(?:gb|гб)?\s*\/\s*(32|64|128|256|512|1024)\s*(gb|гб)?\b/gi, ' $1ram $2gb ').replace(/\b(\d{1,2})\s*(?:gb|гб)?\s*\/\s*(\d{1,2})\s*(tb|тб)\b/gi, ' $1ram $2tb ')
    .replace(/\b(\d+)\s*(гб|gb)\b/gi, ' $1gb ')
    .replace(/\b(\d+)\s*(тб|tb)\b/gi, ' $1tb ')
    .replace(/\b(\d+)\s*(гц|hz)\b/gi, ' $1hz ')
    .replace(/\b(\d+)\s*(мгц|mhz)\b/gi, ' $1mhz ')
    .replace(/\b(\d+)\s*(вт|w)\b/gi, ' $1w ')
    .replace(/\b(\d{2}(?:\.\d)?)\s*(?:"|''|дюйм\w*)/gi, ' $1in ')
    .replace(/[^a-zа-яё0-9.+\s-]/g, ' ');

  const rawTokens = t.split(/\s+/).filter(Boolean);
  let color = '';
  const capacities = [];
  const tiers = new Set();
  const coreTokens = [];

  for (const tok of rawTokens) {
    if (tok.endsWith('ram') && /^\d+ram$/.test(tok)) continue; // ОЗУ не ломает склейку, если один магазин её не указал
    if (COLOR_TOKENS[tok]) {
      if (!color) color = COLOR_TOKENS[tok];
      continue;
    }
    if (/^\d+(gb|tb)$/.test(tok)) {
      capacities.push(tok);
      continue;
    }
    if (TIER_WORDS.has(tok)) {
      tiers.add(tok);
      continue;
    }
    if (NOISE_WORDS.has(tok)) continue;
    const sl = toSlug(tok);
    if (!sl || sl === brandSlug) continue;
    if (sl.length === 1 && !/^[samxgzv\d]$/.test(sl)) continue;
    if (!coreTokens.includes(sl)) coreTokens.push(sl);
  }

  // Выбираем основной объём накопителя (наибольший из GB/TB, чтобы отделить RAM от ROM)
  let mainCap = '';
  if (capacities.length > 0) {
    const scored = capacities.map((c) => ({
      c,
      val: c.endsWith('tb') ? parseInt(c, 10) * 1024 : parseInt(c, 10)
    })).sort((a, b) => b.val - a.val);
    mainCap = scored[0].c;
  }

  // Требуем хотя бы 2 смысловых токена или 1 токен с цифрой (чтобы не склеить случайные общие названия)
  const hasModelNum = coreTokens.some((x) => /\d/.test(x));
  if (coreTokens.length < 1 || (!hasModelNum && coreTokens.length < 2)) return null;

  const coreKey = coreTokens.slice(0, 5).sort().join('-');
  const tierKey = [...tiers].sort().join('-');
  const colorKey = COLOR_SENSITIVE_CATS.has(item.categoryId) ? color : '';

  return {
    strictKey: `${item.categoryId}|${brandSlug}|${coreKey}|${tierKey}|${mainCap}|${colorKey}`,
    mpnKey: extractRealMpn(item.title, item.mpn) ? `${item.categoryId}|${brandSlug}|MPN:${extractRealMpn(item.title, item.mpn)}` : null,
    mainCap,
    tierKey,
    color
  };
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
  const apply = process.argv.includes('--apply');

  console.log(`\n🔎 Сканирование каталога D1 на дубли между магазинами (режим: ${apply ? 'ПРИМЕНЕНИЕ (--apply)' : 'ПРЕДПРОСМОТР (--dry-run)'})...\n`);

  const all = [];
  let offset = 0;
  while (true) {
    const data = await apiGet(`/api/admin/catalog-index?limit=800&offset=${offset}`);
    const items = data.items || [];
    all.push(...items);
    process.stdout.write(`   Загружено карточек из D1: ${all.length}/${data.total}   \r`);
    if (all.length >= data.total || items.length === 0) break;
    offset += items.length;
  }
  console.log(`\n   Всего проанализировано карточек: ${all.length}`);

  const groupsByMpn = new Map();
  const groupsBySig = new Map();
  const sigById = new Map();

  for (const it of all) {
    const sig = buildStrictSignature(it);
    if (!sig) continue;
    sigById.set(it.id, sig);
    if (sig.mpnKey) {
      if (!groupsByMpn.has(sig.mpnKey)) groupsByMpn.set(sig.mpnKey, []);
      groupsByMpn.get(sig.mpnKey).push(it);
    }
    if (!groupsBySig.has(sig.strictKey)) groupsBySig.set(sig.strictKey, []);
    groupsBySig.get(sig.strictKey).push(it);
  }

  const droppedIds = new Set();
  const pairsToMerge = [];

  const collectFromGroups = (groupsMap, reasonLabel) => {
    for (const [, list] of groupsMap.entries()) {
      const alive = list.filter((x) => !droppedIds.has(x.id));
      if (alive.length < 2) continue;

      // Сортируем: оставляем карточку с большим числом магазинов, хорошим фото и богатыми спеками
      alive.sort((a, b) =>
        (b.offersCount - a.offersCount) ||
        ((b.hasGoodImg ? 1 : 0) - (a.hasGoodImg ? 1 : 0)) ||
        (b.specsLen - a.specsLen) ||
        (a.id - b.id)
      );

      const keep = alive[0];
      const keepStores = new Set(keep.stores);
      const keepSig = sigById.get(keep.id);

      for (let i = 1; i < alive.length; i++) {
        const cand = alive[i];
        if (droppedIds.has(cand.id)) continue;

        // Защита от ошибочной склейки разных модификаций по цене (> 38% разницы)
        const minP = Math.min(keep.minPrice, cand.minPrice);
        const maxP = Math.max(keep.minPrice, cand.minPrice);
        if (minP <= 0 || maxP / minP > 1.38) continue;

        // Проверка совместимости объёма и тира
        const candSig = sigById.get(cand.id);
        if (keepSig.mainCap !== candSig.mainCap) continue;
        if (COLOR_SENSITIVE_CATS.has(keep.categoryId) && keepSig.color && candSig.color && keepSig.color !== candSig.color) continue;
        if (keepSig.tierKey !== candSig.tierKey) continue;

        // Склеиваем только если это реально добавит новый магазин к карточке (либо 100% совпадение MPN)
        const addsNewStore = cand.stores.some((s) => !keepStores.has(s));
        if (!addsNewStore && reasonLabel !== 'MPN') continue;

        droppedIds.add(cand.id);
        cand.stores.forEach((s) => keepStores.add(s));
        pairsToMerge.push({ keepId: keep.id, dropId: cand.id, keepTitle: keep.title, dropTitle: cand.title, keepPrice: keep.minPrice, dropPrice: cand.minPrice, reason: reasonLabel });
      }
    }
  };

  collectFromGroups(groupsByMpn, 'MPN');
  collectFromGroups(groupsBySig, 'MODEL');

  console.log(`\n✨ Найдено точных пар для склейки: ${pairsToMerge.length}`);
  if (pairsToMerge.length > 0) {
    console.log('\nПримеры найденных склеек (первые 12):');
    for (const p of pairsToMerge.slice(0, 12)) {
      console.log(`  [${p.reason}] #${p.keepId} (${p.keepPrice}₸) "${p.keepTitle.slice(0, 44)}"  <==  #${p.dropId} (${p.dropPrice}₸) "${p.dropTitle.slice(0, 44)}"`);
    }
  }

  if (!apply) {
    console.log('\n💡 Это был режим предпросмотра (--dry-run). Чтобы выполнить склейку в базе D1, запусти:');
    console.log('   node harvester/dedup.js --apply\n');
    return;
  }

  let totalMerged = 0;
  for (let i = 0; i < pairsToMerge.length; i += 20) {
    const chunk = pairsToMerge.slice(i, i + 20).map(({ keepId, dropId }) => ({ keepId, dropId }));
    const res = await apiPost('/api/admin/merge', { pairs: chunk });
    totalMerged += res.merged || 0;
    process.stdout.write(`   Склеено: ${totalMerged}/${pairsToMerge.length}   \r`);
  }

  console.log(`\n\n🎉 Готово! Успешно склеено дублей в D1: ${totalMerged}\n`);
}

main().catch((err) => { console.error('❌ Ошибка Dedup:', err.message); process.exit(1); });