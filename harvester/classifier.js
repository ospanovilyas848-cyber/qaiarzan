import { CAT_MAP } from '../shared/catalog-config.js';

// Отсекаем аксессуары-мусор, чтобы чехол за 1500 тг не попадал в "Смартфоны"
const JUNK_WORDS = [
  'чехол', 'бампер', 'накладка', 'защитное стекло', 'пленка защитная', 'плёнка защитная',
  'гидрогелевая', 'ремешок для часов', 'браслет для часов', 'амбушюры', 'подставка для',
  'держатель в авто', 'стилус наконечник', 'сумка для ноутбука', 'рюкзак для ноутбука',
  'салфетки чистящие', 'термопаста', 'кронштейн', 'картридж для', 'тонер-картридж',
  'чернила для', 'бумага фото', 'мешок для пылесоса', 'фильтр для пылесоса', 'щетка для робота',
  'тряпка для робота', 'насадка для фена', 'капсулы для кофе'
];

const CATEGORY_RULES = [
  { id: 'gpus', rx: /(видеокарт|geforce|radeon|\brtx\s*\d{4}|\bgtx\s*\d{3,4}|\brx\s*\d{4})/i, minP: 35000 },
  { id: 'cpus', rx: /(процессор|\bryzen\s*[3579]|\bcore\s*(i[3579]|ultra)\b|pentium|celeron|athlon)/i, minP: 18000 },
  { id: 'motherboards', rx: /(материнск|motherboard|\b(b650|b760|b550|h610|z790|x670|x870|a620)\b)/i, minP: 20000 },
  { id: 'ram', rx: /(оперативн.*памят|модуль памят|\bddr[45]\b.*\d+\s*g)/i, minP: 7000 },
  { id: 'ssd', rx: /(\bssd\b|твердотельн|nvme|m\.2\s*2280)/i, minP: 7000 },
  { id: 'hdd', rx: /(жесткий диск|жёсткий диск|\bhdd\b|skyhawk|barracuda|wd purple|wd blue|wd red)/i, minP: 14000 },
  { id: 'psu', rx: /(блок питания|power supply|\d{3,4}\s*w.*80\+|80\s*plus)/i, minP: 10000 },
  { id: 'cases', rx: /(корпус\s*(для\s*пк|пк|atx|matx|mid-tower|full-tower)|pc case)/i, minP: 8000 },
  { id: 'coolers', rx: /(кулер для процессора|система жидкостного охлаждения|\bсжо\b|water\s*cool|deepcool\s*ak|id-cooling)/i, minP: 3500 },

  { id: 'laptops', rx: /(ноутбук|ультрабук|macbook|thinkpad|vivobook|zenbook|ideapad|legion\s*[57]|rog\s*strix|victus|nitro\s*[5v]|aspire|pavilion)/i, minP: 110000 },
  { id: 'monitors', rx: /(монитор|odyssey\s*g|ultragear|proart\s*display)/i, minP: 30000 },
  { id: 'pcs', rx: /(системный блок|игровой пк|настольный пк|моноблок|неттоп|mac\s*mini|imac|thinkcentre)/i, minP: 90000 },
  { id: 'tvs', rx: /(телевизор|\bqled\b|\boled\s*tv\b|smart\s*tv|яндекс\s*тв\s*станц)/i, minP: 55000 },
  { id: 'projectors', rx: /(проектор|projector)/i, minP: 20000 },
  { id: 'mfu', rx: /(принтер|\bмфу\b|ecotank|laserjet|i-sensys|pixma)/i, minP: 25000 },
  { id: 'scanners', rx: /(сканер\b|canoscan|scanjet)/i, minP: 20000 },

  { id: 'smartphones', rx: /(смартфон|\biphone\b|galaxy\s*(s2|a[0-9]{2}|z\s*fold|z\s*flip)|redmi\s*note|poco\s*[xfm]|huawei\s*(pura|nova|mate)|honor\s*\d+|tecno\s*(spark|camon|pova)|pixel\s*\d|oneplus\s*\d)/i, minP: 32000 },
  { id: 'tablets', rx: /(планшет|\bipad\b|galaxy\s*tab|xiaomi\s*pad|matepad|redmi\s*pad)/i, minP: 35000 },
  { id: 'smartwatches', rx: /(смарт-часы|умные часы|apple\s*watch|galaxy\s*watch|huawei\s*watch|garmin\s*(forerunner|fenix|venu)|amazfit|фитнес-браслет|mi\s*band)/i, minP: 9000 },
  { id: 'powerbanks', rx: /(пауэрбанк|повербанк|power\s*bank|внешний аккумулятор)/i, minP: 3500 },
  { id: 'chargers', rx: /(зарядное устройство|сетевое зарядное|адаптер питания|gan\s*\d+w)/i, minP: 2000 },
  { id: 'cables', rx: /(кабель\s*(usb|type-c|hdmi|displayport|lightning)|переходник|хаб\s*usb|usb-c\s*hub)/i, minP: 1000 },
  { id: 'memorycards', rx: /(карта памяти|microsd|sdxc|флеш-накопитель|флешка\s*usb)/i, minP: 1800 },

  { id: 'mice', rx: /(игровая мышь|компьютерная мышь|офисная мышь|мышь\s*(беспроводн|проводн|usb|bluetooth)|mx\s*master|superlight|deathadder)/i, minP: 1500 },
  { id: 'keyboards', rx: /(клавиатура|keychron|mx\s*keys)/i, minP: 2500 },
  { id: 'mousepads', rx: /(коврик для мыши|игровой коврик)/i, minP: 1000 },
  { id: 'gamepads', rx: /(геймпад|джойстик|dualsense|xbox\s*wireless|playstation\s*5|nintendo\s*switch|steam\s*deck|игровая приставка|консоль)/i, minP: 6000 },
  { id: 'gaming_headsets', rx: /(игровая гарнитура|игровые наушники|hyperx\s*cloud|logitech\s*g\s*pro\s*x|razer\s*(blackshark|kraken|barracuda))/i, minP: 6000 },
  { id: 'actioncams', rx: /(экшн-камера|gopro|insta360|osmo\s*action|фотоаппарат|беззеркальн)/i, minP: 25000 },

  { id: 'headphones', rx: /(наушники|гарнитура|airpods|galaxy\s*buds|wh-1000|wf-1000|space\s*one|tune\s*\d{3})/i, minP: 3000 },
  { id: 'speakers', rx: /(колонка|умная колонка|яндекс\s*станция|jbl\s*(charge|flip|partybox|boombox|go|clip)|marshall\s*(stanmore|acton|emberton)|акустическая система|саундбар)/i, minP: 4500 },
  { id: 'microphones', rx: /(микрофон|quadcast|fifine|rode\s*nt|shure\s*mv)/i, minP: 4000 },
  { id: 'webcams', rx: /(веб-камера|webcam|logitech\s*(brio|c920|c270))/i, minP: 4000 },
  { id: 'routers', rx: /(роутер|маршрутизатор|wi-fi\s*(6|7|mesh)|keenetic|archer\s*ax)/i, minP: 6000 },

  { id: 'fridges', rx: /(холодильник|морозильная камера|морозильник)/i, minP: 75000 },
  { id: 'washers', rx: /(стиральная машина|сушильная машина)/i, minP: 80000 },
  { id: 'robots', rx: /(пылесос|робот-пылесос|dyson\s*v\d+|roborock|dreame\s*(l|x|z|r))/i, minP: 18000 },
  { id: 'microwaves', rx: /(микроволновая печь|микроволновка|\bсвч\b)/i, minP: 22000 },
  { id: 'kettles', rx: /(электрочайник|электрический чайник|чайник\s*электрическ|термопот)/i, minP: 4500 },
  { id: 'coffee', rx: /(кофемашина|кофеварка|капучинатор|delonghi\s*(magnifica|dinamica|dedica)|nespresso)/i, minP: 10000 },
  { id: 'steamers', rx: /(утюг\b|отпариватель|парогенератор)/i, minP: 7000 },
  { id: 'stylers', rx: /(фен\b|стайлер|выпрямитель для волос|плойка для волос|dyson\s*(airwrap|supersonic|airstrait))/i, minP: 6000 }
];

export function classifyProduct(title, sourceCategory = '', price = 0) {
  const full = `${sourceCategory} ${title}`.toLowerCase();

  for (const bad of JUNK_WORDS) {
    if (full.includes(bad)) return null;
  }

  for (const rule of CATEGORY_RULES) {
    if (rule.rx.test(full)) {
      if (price > 0 && price < rule.minP * 0.55) {
        return null; // Явно аксессуар или ошибка цены
      }
      return { id: rule.id, name: CAT_MAP[rule.id] };
    }
  }
  return null;
}