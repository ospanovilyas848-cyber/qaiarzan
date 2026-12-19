/**
 * QaiArzan 3.3 — Консольный и облачный сборщик реальных товаров (Delta-Only + Auto-Enrich)
 */
import fs from 'node:fs';
import path from 'node:path';
import { ADAPTERS, fetchWithTimeout } from './adapters/live-kz.js';
import { streamYmlSource } from './yml-stream.js';

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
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

async function sendBatchToWorker(storeId, sourceType, items) {
  if (!INGEST_SECRET) {
    throw new Error('Не задан INGEST_SECRET в .env или переменных окружения');
  }
  const res = await fetch(`${API_URL}/api/admin/ingest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${INGEST_SECRET}`
    },
    body: JSON.stringify({ storeId, sourceType, items })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runProbe() {
  console.log('\n🔍 Диагностика 4 площадок Казахстана (1-я страница смартфонов):\n');
  for (const [id, adapter] of Object.entries(ADAPTERS)) {
    const [firstSlug, firstCat] = adapter.categories[0];
    const t0 = Date.now();
    try {
      const items = await adapter.fetchPage(firstSlug, firstCat, 1);
      const ms = Date.now() - t0;
      const withImg = items.filter((x) => x.imgUrl).length;
      const withSpecs = items.filter((x) => Object.keys(x.specs || {}).length >= 2).length;
      const sample = items[0]
        ? `${items[0].title.slice(0, 44)} — ${items[0].price.toLocaleString('ru-RU')} ₸`
        : '0 товаров (запусти --inspect=' + id + ')';
      const icon = items.length > 0 ? '✅' : '⚠️';
      console.log(`  ${icon} ${adapter.name.padEnd(13)} | ${String(items.length).padStart(2)} шт. (фото:${withImg}, спеки:${withSpecs}) | ${String(ms).padStart(4)} мс | ${sample}`);
    } catch (err) {
      console.log(`  ❌ ${adapter.name.padEnd(13)} | ошибка: ${err.message}`);
    }
  }
  console.log('');
}

async function runInspect(storeId) {
  const adapter = ADAPTERS[storeId];
  if (!adapter) {
    console.log('Доступные площадки:', Object.keys(ADAPTERS).join(', '));
    return;
  }
  const [slug] = adapter.categories[0];
  const url = adapter.testUrl(slug, 1);
  console.log(`\n🔬 Инспекция HTML: ${adapter.name} -> ${url}`);
  const res = await fetchWithTimeout(url);
  const html = await res.text();
  const bodyIdx = html.indexOf('<body');
  const body = bodyIdx !== -1 ? html.slice(bodyIdx) : html;
  console.log(`   Статус: ${res.status}, размер: ${html.length} байт, ссылок /p/: ${(body.match(/\/p\//g) || []).length}, __NUXT_DATA__: ${html.includes('__NUXT_DATA__')}`);
  const pIdx = body.indexOf('/p/');
  const tIdx = body.indexOf('₸');
  const anchor = pIdx !== -1 ? pIdx : tIdx;
  if (anchor !== -1) {
    console.log('\n--- Фрагмент карточки в <body> ---');
    console.log(body.slice(Math.max(0, anchor - 500), anchor + 700).replace(/\s+/g, ' '));
    console.log('----------------------------------\n');
  }
}

async function runLive(args) {
  const storeIds = String(args.stores || 'technodom,sulpak,shopkz,alser')
    .split(',').map((s) => s.trim()).filter((s) => ADAPTERS[s]);
  const pages = Math.max(1, parseInt(args.pages || '3', 10));

  console.log(`\n🚀 Старт сбора QaiArzan 3.3 (Delta-Only): площадки=[${storeIds.join(', ')}], страниц/раздел=${pages}\n`);

  let grandCreated = 0;
  let grandOffers = 0;
  let grandEnriched = 0;
  let grandSaved = 0;

  for (const sid of storeIds) {
    const adapter = ADAPTERS[sid];
    console.log(`📦 Площадка: ${adapter.name} (разделов: ${adapter.categories.length})`);
    let buffer = [];
    let storeCollected = 0;
    let storeCreated = 0;
    let storeOffers = 0;
    let storeEnriched = 0;
    let storeSaved = 0;
    let storeErr = 0;

    const flush = async (chunk) => {
      const res = await sendBatchToWorker(sid, 'api', chunk);
      storeCreated += res.created || 0;
      storeOffers += res.updatedOffers || 0;
      storeEnriched += res.enriched || 0;
      storeSaved += res.unchangedSkipped || 0;
    };

    for (let ci = 0; ci < adapter.categories.length; ci++) {
      const [slug, catId] = adapter.categories[ci];
      for (let p = 1; p <= pages; p++) {
        try {
          const found = await adapter.fetchPage(slug, catId, p);
          if (found.length === 0) break;
          storeCollected += found.length;
          buffer.push(...found);
          process.stdout.write(`   [${ci + 1}/${adapter.categories.length}] ${slug} (стр.${p}): +${found.length} | собрано: ${storeCollected}   \r`);

          while (buffer.length >= 50) {
            await flush(buffer.splice(0, 50));
          }
        } catch (err) {
          storeErr++;
          if (p === 1) break;
        }
        await sleep(250);
      }
    }

    if (buffer.length > 0) await flush(buffer);

    grandCreated += storeCreated;
    grandOffers += storeOffers;
    grandEnriched += storeEnriched;
    grandSaved += storeSaved;

    console.log(`\n   ✅ ${adapter.name}: собрано=${storeCollected}, ошибок=${storeErr}`);
    console.log(`      новых=${storeCreated} | обновл. цен=${storeOffers} | фото/спеки дополнены=${storeEnriched} | сэкономлено D1 (без изм.)=${storeSaved}\n`);
  }

  console.log(`🎉 Готово! Новых: ${grandCreated}, обновл. цен: ${grandOffers}, дополнено фото/спеков: ${grandEnriched}, сэкономлено записей (Delta-Only): ${grandSaved}\n`);
}

async function runYml(args) {
  const storeId = String(args.store || '').trim();
  if (!storeId) { console.error('❌ Укажи магазин: --store=technodom'); process.exit(1); }
  const sourceLabel = args['yml-file'] || args.yml;
  console.log(`\n📄 Потоковый импорт YML [${storeId}] из: ${sourceLabel}\n`);

  let totalCreated = 0, totalOffers = 0, totalEnriched = 0, batchNum = 0;
  const stats = await streamYmlSource({
    url: args.yml,
    filePath: args['yml-file'],
    storeId,
    batchSize: 50,
    maxItems: parseInt(args.limit || '100000', 10),
    async onBatch(items, progress) {
      batchNum++;
      const res = await sendBatchToWorker(storeId, 'yml', items);
      totalCreated += res.created || 0;
      totalOffers += res.updatedOffers || 0;
      totalEnriched += res.enriched || 0;
      console.log(`  Пачка #${batchNum}: просмотрено=${progress.seen}, принято=${progress.accepted}, нов=+${res.created}, цен=+${res.updatedOffers}, фото/спеки=+${res.enriched || 0} (${res.durationMs} мс)`);
    }
  });
  console.log(`\n🎉 YML завершён! Принято: ${stats.accepted}, отсеяно: ${stats.rejected} | новых=${totalCreated}, цен=${totalOffers}, дополнено=${totalEnriched}\n`);
}

async function runYmlAll(args) {
  if (!INGEST_SECRET) throw new Error('Не задан INGEST_SECRET');
  console.log('\n📡 Загрузка списка активных YML-фидов из админ-панели...');
  const res = await fetch(`${API_URL}/api/admin/feeds?enabled=1`, { headers: { Authorization: `Bearer ${INGEST_SECRET}` } });
  const data = await res.json();
  const feeds = data.feeds || [];
  if (!feeds.length) {
    console.log('   ℹ️ Активных YML-фидов пока нет (добавь их в /admin).\n');
    return;
  }
  for (const f of feeds) {
    console.log(`\n📄 Импорт фида: "${f.name}" [${f.store_id}] -> ${f.url}`);
    let totalCreated = 0, totalOffers = 0;
    try {
      const stats = await streamYmlSource({
        url: f.url,
        storeId: f.store_id,
        batchSize: 50,
        maxItems: parseInt(args.limit || '15000', 10),
        async onBatch(items) {
          const r = await sendBatchToWorker(f.store_id, 'yml', items);
          totalCreated += r.created || 0;
          totalOffers += r.updatedOffers || 0;
        }
      });
      const statusMsg = `OK · +${totalCreated} нов., ${totalOffers} цен`;
      await fetch(`${API_URL}/api/admin/feeds/${f.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${INGEST_SECRET}` },
        body: JSON.stringify({ lastStatus: statusMsg, totalSeen: stats.seen, totalImported: stats.accepted, touchRun: true })
      });
      console.log(`   ✅ ${statusMsg} (просмотрено ${stats.seen}, принято ${stats.accepted})`);
    } catch (err) {
      await fetch(`${API_URL}/api/admin/feeds/${f.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${INGEST_SECRET}` },
        body: JSON.stringify({ lastStatus: `Ошибка: ${err.message.slice(0, 80)}`, touchRun: true })
      });
      console.log(`   ❌ Ошибка фида: ${err.message}`);
    }
  }
  console.log('');
}
const args = parseArgs(process.argv);
if (args.probe) await runProbe();
else if (args.inspect) await runInspect(String(args.inspect));
else if (args['yml-all']) await runYmlAll(args);
else if (args.yml || args['yml-file']) await runYml(args);
else if (args.live) await runLive(args);
else {
  console.log('Использование:');
  console.log('  node harvester/run.js --probe');
  console.log('  node harvester/run.js --inspect=alser');
  console.log('  node harvester/run.js --live --stores=technodom,sulpak,shopkz,alser --pages=5');
}