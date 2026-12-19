const KNOWN_BRANDS = [
  'Apple', 'Samsung', 'Xiaomi', 'Redmi', 'POCO', 'Huawei', 'Honor', 'Realme', 'OPPO', 'Vivo', 'TECNO', 'Infinix', 'Google', 'OnePlus', 'Nothing', 'Motorola',
  'ASUS', 'Acer', 'Lenovo', 'HP', 'Dell', 'MSI', 'Gigabyte', 'Palit', 'Sapphire', 'ASRock', 'Inno3D', 'Zotac', 'AMD', 'Intel',
  'Kingston', 'Corsair', 'Lexar', 'Netac', 'Crucial', 'SanDisk', 'WD', 'Western Digital', 'Seagate', 'Toshiba', 'Hiksemi', 'ADATA', 'Patriot',
  'DeepCool', 'ID-Cooling', 'Arctic', 'be quiet!', 'Gamemax', 'Cougar', 'Lian Li', 'NZXT', 'PCCooler', 'Ocypus', 'Montech', 'Zalman',
  'LG', 'Sony', 'Philips', 'AOC', 'BenQ', 'TCL', 'Hisense', 'Haier', 'Яндекс', 'Sber', 'Arg', 'Elenberg',
  'Logitech', 'Razer', 'HyperX', 'SteelSeries', 'A4Tech', 'Defender', 'Keychron', 'Ajazz', 'VGN', 'Fifine', 'Rode', 'JBL', 'Marshall', 'Soundcore', 'Jabra', 'Edifier', 'Sven',
  'TP-Link', 'Keenetic', 'MikroTik', 'Mercusys', 'D-Link', 'Tenda',
  'Canon', 'Epson', 'Brother', 'Pantum', 'Baseus', 'Ugreen', 'Anker', 'Unitek', 'Vention', 'Hoco',
  'Dyson', 'Roborock', 'Dreame', 'Bosch', 'Gorenje', 'Atlant', 'Beko', 'Midea', 'Indesit', 'Tefal', 'Braun', 'Redmond', 'Kitfort', 'DeLonghi', 'Nespresso', 'Remington', 'GoPro', 'DJI', 'Insta360', 'Nintendo', 'Microsoft', 'Garmin', 'Amazfit', 'Electrolux', 'Candy', 'Whirlpool', 'Biryusa', 'Бирюса', 'Атлант'
];

const SPEC_KEY_ALIASES = {
  'объем встроенной памяти': 'Память',
  'встроенная память': 'Память',
  'внутренняя память': 'Память',
  'объем оперативной памяти': 'ОЗУ',
  'оперативная память': 'ОЗУ',
  'диагональ экрана': 'Экран',
  'диагональ': 'Экран',
  'частота обновления': 'Частота экрана',
  'частота обновления экрана': 'Частота экрана',
  'разрешение экрана': 'Разрешение',
  'емкость аккумулятора': 'Аккумулятор',
  'ёмкость аккумулятора': 'Аккумулятор',
  'процессор': 'Процессор',
  'видеокарта': 'Видеокарта',
  'объем видеопамяти': 'Видеопамять',
  'тип матрицы': 'Матрица',
  'цвет': 'Цвет',
  'гарантия': 'Гарантия',
  'габариты (в х ш х г)': 'Габариты'
};

const COLOR_MAP = {
  'черный': 'black', 'чёрный': 'black', 'черная': 'black', 'черное': 'black',
  'белый': 'white', 'белая': 'white', 'белое': 'white',
  'серый': 'gray', 'серая': 'gray', 'grey': 'gray',
  'серебристый': 'silver', 'серебряный': 'silver',
  'синий': 'blue', 'голубой': 'blue', 'темно-синий': 'blue',
  'зеленый': 'green', 'зелёный': 'green', 'темно-зеленый': 'green',
  'красный': 'red', 'бордовый': 'burgundy',
  'золотой': 'gold', 'золотистый': 'gold',
  'розовый': 'pink', 'фиолетовый': 'purple', 'лавандовый': 'lavender', 'сиреневый': 'purple',
  'оранжевый': 'orange', 'графитовый': 'graphite', 'графит': 'graphite',
  'титановый': 'titanium', 'титан': 'titanium', 'бежевый': 'beige', 'коричневый': 'brown'
};

const COLOR_RU_LABELS = [
  [/\b(black|черн\w*|чёрн\w*|obsidian|midnight)\b/i, 'Чёрный'],
  [/\b(white|бел\w*|starlight|ivory)\b/i, 'Белый'],
  [/\b(silver|серебр\w*)\b/i, 'Серебристый'],
  [/\b(gray|grey|сер\w*|graphite|графит\w*|titanium|титан\w*)\b/i, 'Серый / Титан'],
  [/\b(blue|син\w*|голуб\w*|cyan|ultramarine)\b/i, 'Синий'],
  [/\b(green|зелен\w*|зелён\w*|olive|teal)\b/i, 'Зелёный'],
  [/\b(burgundy|бордов\w*)\b/i, 'Бордовый'],
  [/\b(red|красн\w*)\b/i, 'Красный'],
  [/\b(gold|золот\w*|desert)\b/i, 'Золотой'],
  [/\b(pink|розов\w*)\b/i, 'Розовый'],
  [/\b(purple|violet|lavender|фиолет\w*|лаванд\w*)\b/i, 'Фиолетовый'],
  [/\b(orange|оранжев\w*)\b/i, 'Оранжевый'],
  [/\b(beige|бежев\w*)\b/i, 'Бежевый']
];

const STOP_TITLE_WORDS = new Set([
  'смартфон', 'телефон', 'мобильный', 'ноутбук', 'ультрабук', 'игровой', 'монитор', 'видеокарта', 'процессор',
  'материнская', 'плата', 'оперативная', 'память', 'накопитель', 'твердотельный', 'жесткий', 'жёсткий', 'диск',
  'блок', 'питания', 'корпус', 'кулер', 'мышь', 'компьютерная', 'клавиатура', 'механическая', 'наушники',
  'беспроводные', 'гарнитура', 'колонка', 'портативная', 'умная', 'телевизор', 'холодильник', 'стиральная',
  'машина', 'пылесос', 'робот', 'микроволновая', 'печь', 'чайник', 'электрический', 'электрочайник',
  'кофемашина', 'кофеварка', 'фен', 'стайлер', 'утюг', 'отпариватель', 'планшет', 'часы', 'смарт', 'роутер',
  'маршрутизатор', 'принтер', 'мфу', 'сканер', 'проектор', 'геймпад', 'консоль', 'приставка',
  'для', 'пк', 'с', 'и', 'в', 'на', 'от', 'по', 'new', 'official', 'kz', 'eac', 'global', 'ru', 'eu', 'cn',
  'ram', 'rom', 'dual', 'sim', '5g', '4g', 'lte', 'nfc', 'box', 'oem', 'ret', 'bulk', 'original',
  'awesome', 'midnight', 'starlight', 'cosmic', 'natural', 'desert', 'phantom', 'starry', 'sky', 'obsidian', 'titanium'
]);

const TRANSLIT = {
  а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',
  р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'
};

export function toSlug(str) {
  return String(str || '')
    .toLowerCase()
    .split('')
    .map((ch) => (TRANSLIT[ch] !== undefined ? TRANSLIT[ch] : ch))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function detectBrand(title, rawBrand = '') {
  const rb = String(rawBrand || '').trim();
  if (rb && rb.length >= 2 && !/^нет|unknown|other|без бренда$/i.test(rb)) {
    const matchKnown = KNOWN_BRANDS.find((b) => b.toLowerCase() === rb.toLowerCase());
    return matchKnown || rb;
  }
  const low = String(title || '').toLowerCase();
  for (const b of KNOWN_BRANDS) {
    const rx = new RegExp(`(^|[\\s/("'])${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\s/)"']|$)`, 'i');
    if (rx.test(low)) return b;
  }
  const words = String(title || '').split(/\s+/).filter(Boolean);
  const pick = words[1] || words[0] || 'KZ';
  return pick.replace(/[^a-zа-яё0-9-]/gi, '').slice(0, 24) || 'KZ';
}

export function extractSpecsFromTitle(categoryId, title, brand = '') {
  const t = String(title || '');
  const out = {};
  if (brand && brand !== 'KZ') out['Бренд'] = brand;

  // Память вида 12/256GB или 8/128 GB
  const ramRom = t.match(/\b(\d{1,2})\s*(?:gb|гб)?\s*\/\s*(\d{2,4})\s*(gb|гб|tb|тб)\b/i)
    || t.match(/\b(\d{1,2})\s*(?:gb|гб)\s*ram\s+(\d{2,4})\s*(gb|гб|tb|тб)\s*rom\b/i);
  if (ramRom) {
    out['ОЗУ'] = `${ramRom[1]} ГБ`;
    const u = /t|т/i.test(ramRom[3]) ? 'ТБ' : 'ГБ';
    out['Память'] = `${ramRom[2]} ${u}`;
  } else {
    const cap = t.match(/\b(32|64|128|256|512|1024)\s*(gb|гб)\b/i) || t.match(/\b([1-9]|1[0-8])\s*(tb|тб)\b/i);
    if (cap) {
      const u = /t|т/i.test(cap[2]) ? 'ТБ' : 'ГБ';
      if (categoryId === 'gpus') out['Видеопамять'] = `${cap[1]} ${u}`;
      else if (categoryId === 'ram') out['ОЗУ'] = `${cap[1]} ${u}`;
      else out['Память'] = `${cap[1]} ${u}`;
    } else if (categoryId === 'gpus') {
      const vram = t.match(/\b(4|6|8|12|16|24|32)\s*(gb|гб)\b/i);
      if (vram) out['Видеопамять'] = `${vram[1]} ГБ`;
    } else if (categoryId === 'ram') {
      const ramSz = t.match(/\b(4|8|16|32|64)\s*(gb|гб)\b/i);
      if (ramSz) out['ОЗУ'] = `${ramSz[1]} ГБ`;
    }
  }

  // Диагональ экрана
  const diag = t.match(/\b(\d{1,2}(?:[.,]\d)?)\s*(?:"|''|дюйм)/i) || t.match(/\/(\d\.\d)\/\d{2}/);
  if (diag) out['Экран'] = `${diag[1].replace(',', '.')}"`;

  // Частота обновления
  const hz = t.match(/\b(60|75|90|100|120|144|165|180|200|240|260|280|300|360)\s*(?:hz|гц)\b/i);
  if (hz) out['Частота экрана'] = `${hz[1]} Гц`;

  // Матрица
  const panel = t.match(/\b(QD-OLED|AMOLED|OLED|Mini[\s-]?LED|QLED|NanoCell|Fast\s*IPS|IPS|VA)\b/i);
  if (panel) out['Матрица'] = panel[1].toUpperCase();

  // Разрешение
  const res = t.match(/\b(8K|4K\s*UHD|4K|UHD|QHD|WQHD|2K|Full\s*HD|FHD\+?)\b/i);
  if (res) out['Разрешение'] = res[1].toUpperCase();

  // Процессор
  const cpu = t.match(/\b(Apple\s*M[1-5](?:\s*(?:Pro|Max|Ultra))?|Ryzen\s*[3579]\s*\d{4}[A-Z0-9]*|Core\s*(?:i[3579]|Ultra\s*[579])[\s-]*\d{3,5}[A-Z0-9]*)\b/i);
  if (cpu) out['Процессор'] = cpu[1].replace(/\s+/g, ' ');

  // Видеокарта
  const gpu = t.match(/\b(RTX\s*\d{4}(?:\s*(?:Ti|Super))?|GTX\s*\d{4}|RX\s*\d{4}(?:\s*(?:XT|XTX))?)\b/i);
  if (gpu) out['Видеокарта'] = gpu[1].toUpperCase().replace(/\s+/g, ' ');

  // DDR / NVMe / SATA / Wi-Fi / 5G
  const ddr = t.match(/\b(DDR[45]|LPDDR5X?)\b/i);
  if (ddr) out['Тип памяти'] = ddr[1].toUpperCase();
  const iface = t.match(/\b(NVMe|PCIe\s*[45]\.0|SATA\s*III?|M\.2)\b/i);
  if (iface && ['ssd', 'hdd', 'motherboards'].includes(categoryId)) out['Интерфейс'] = iface[1];
  const wifi = t.match(/\b(Wi-Fi\s*[567]E?|AX\d{4}|BE\d{4})\b/i);
  if (wifi) out['Беспроводная связь'] = wifi[1];
  if (/\b5G\b/i.test(t) && ['smartphones', 'tablets', 'routers'].includes(categoryId)) out['Стандарт связи'] = '5G';
  if (/\bANC\b|шумоподавлен/i.test(t)) out['Шумоподавление'] = 'Активное (ANC)';

  // Мощность / ёмкость / бытовая техника
  const mah = t.match(/\b(\d{4,5})\s*(?:mah|мач)\b/i);
  if (mah) out['Аккумулятор'] = `${mah[1]} мАч`;
  const watt = t.match(/\b(\d{2,4})\s*(?:w|вт)\b/i);
  if (watt && ['psu', 'chargers', 'powerbanks', 'microwaves', 'kettles', 'steamers', 'stylers', 'speakers', 'robots'].includes(categoryId)) {
    out['Мощность'] = `${watt[1]} Вт`;
  }
  const kg = t.match(/\b(\d{1,2}(?:[.,]\d)?)\s*кг\b/i);
  if (kg && categoryId === 'washers') out['Загрузка'] = `${kg[1]} кг`;
  const lit = t.match(/\b(\d{1,3}(?:[.,]\d)?)\s*л\b/i);
  if (lit && ['fridges', 'microwaves', 'kettles'].includes(categoryId)) out['Объём'] = `${lit[1]} л`;
  if (/no\s*frost/i.test(t) && categoryId === 'fridges') out['Разморозка'] = 'No Frost';

  // Цвет
  for (const [rx, label] of COLOR_RU_LABELS) {
    if (rx.test(t)) { out['Цвет'] = label; break; }
  }

  return out;
}

export function normalizeSpecs(rawSpecs = {}, categoryId = '', title = '', brand = '') {
  const auto = title ? extractSpecsFromTitle(categoryId, title, brand) : {};
  const merged = { ...auto };
  for (const [k, v] of Object.entries(rawSpecs || {})) {
    const cleanK = String(k || '').trim();
    const cleanV = String(v || '').trim();
    if (!cleanK || !cleanV || cleanV === '-' || cleanV.length > 140) continue;
    const mappedKey = SPEC_KEY_ALIASES[cleanK.toLowerCase()] || cleanK;
    merged[mappedKey] = cleanV;
    if (Object.keys(merged).length >= 16) break;
  }
  return merged;
}

export function buildMatchKey(categoryId, brand, title) {
  let clean = String(title || '').toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(\d+\s*(?:гб|gb|тб|tb))\/\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)*/gi, '$1 ')
    .replace(/\b\d{1,2}\s*(?:gb|гб)?\s*(?:ram\s*)?\/\s*(\d{2,4})\s*(gb|гб)\b/gi, ' $1gb ')
    .replace(/\b\d{1,2}\s*(?:gb|гб)\s*ram\s+(\d{2,4})\s*(gb|гб)\s*rom\b/gi, ' $1gb ')
    .replace(/\b(\d+)\s*(гб|gb)\b/gi, '$1gb')
    .replace(/\b(\d+)\s*(тб|tb)\b/gi, '$1tb')
    .replace(/\b(\d+)\s*(гц|hz)\b/gi, '$1hz')
    .replace(/\b(\d+)\s*(вт|w)\b/gi, '$1w')
    .replace(/\b(\d{2}(?:\.\d)?)\s*(?:"|''|дюйм\w*)/gi, '$1in')
    .replace(/[^a-zа-яё0-9.\s-]+/g, ' ');

  const brandSlug = toSlug(brand || 'kz') || 'kz';
  const rawTokens = clean.split(/\s+/).filter(Boolean);
  const normTokens = [];

  for (const rawT of rawTokens) {
    let t = COLOR_MAP[rawT] || rawT;
    if (STOP_TITLE_WORDS.has(t)) continue;
    if (toSlug(t) === brandSlug) continue;
    if (t.length === 1 && !/^[samxgzv\d]$/i.test(t)) continue;
    if (!normTokens.includes(t)) normTokens.push(t);
    if (normTokens.length >= 6) break;
  }

  const bodyPart = toSlug(normTokens.join(' ')) || toSlug(title);
  return `${categoryId}|${brandSlug}|${bodyPart}`.slice(0, 120);
}