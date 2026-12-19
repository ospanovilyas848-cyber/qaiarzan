export const STORES = [
  { id: 'kaspi', name: 'Kaspi.kz', color: '#f14635', searchUrl: 'https://kaspi.kz/shop/search/?text=', installMonths: 12, mode: 'top-tracker' },
  { id: 'shopkz', name: 'Белый Ветер', color: '#2563eb', searchUrl: 'https://shop.kz/search/?q=', installMonths: 12, mode: 'yml-and-api' },
  { id: 'sulpak', name: 'Sulpak', color: '#ef4444', searchUrl: 'https://www.sulpak.kz/Search?q=', installMonths: 12, mode: 'yml-and-api' },
  { id: 'technodom', name: 'Technodom', color: '#f97316', searchUrl: 'https://www.technodom.kz/search?recommended_by=instant_search&r46_search_query=', installMonths: 24, mode: 'api-and-yml' },
  { id: 'mechta', name: 'Мечта', color: '#db2777', searchUrl: 'https://www.mechta.kz/search/?q=', installMonths: 12, mode: 'api-and-yml' },
  { id: 'alser', name: 'Alser', color: '#ea580c', searchUrl: 'https://alser.kz/search?q=', installMonths: 12, mode: 'yml-and-api' },
  { id: 'ozon', name: 'Ozon.kz', color: '#005bff', searchUrl: 'https://ozon.kz/search/?text=', installMonths: 0, mode: 'yml' },
  { id: 'wb', name: 'Wildberries KZ', color: '#a855f7', searchUrl: 'https://www.wildberries.kz/catalog/0/search.aspx?search=', installMonths: 0, mode: 'api' },
  { id: 'fora', name: 'Fora', color: '#10b981', searchUrl: 'https://fora.kz/search?q=', installMonths: 12, mode: 'yml-and-api' },
  { id: 'ali', name: 'AliExpress', color: '#dc2626', searchUrl: 'https://aliexpress.ru/wholesale?SearchText=', installMonths: 0, mode: 'yml' },
  { id: 'ipmatika', name: 'IPmatika', color: '#0284c7', searchUrl: 'https://ipmatika.kz/search/?q=', installMonths: 0, mode: 'yml' }
];

export const STORE_MAP = Object.fromEntries(STORES.map((s) => [s.id, s]));

export const CATEGORY_GROUPS = [
  {
    id: 'mobile',
    title: 'Смартфоны и гаджеты',
    icon: 'smartphone',
    cats: [
      { id: 'smartphones', name: 'Смартфоны' },
      { id: 'tablets', name: 'Планшеты' },
      { id: 'smartwatches', name: 'Смарт-часы' },
      { id: 'powerbanks', name: 'Пауэрбанки' },
      { id: 'chargers', name: 'Зарядные устройства' },
      { id: 'cables', name: 'Кабели и переходники' },
      { id: 'memorycards', name: 'Карты памяти' }
    ]
  },
  {
    id: 'computers',
    title: 'Компьютеры и экраны',
    icon: 'laptop',
    cats: [
      { id: 'laptops', name: 'Ноутбуки' },
      { id: 'monitors', name: 'Мониторы' },
      { id: 'pcs', name: 'Игровые и офисные ПК' },
      { id: 'tvs', name: 'Телевизоры' },
      { id: 'projectors', name: 'Проекторы' },
      { id: 'mfu', name: 'Принтеры и МФУ' },
      { id: 'scanners', name: 'Сканеры' }
    ]
  },
  {
    id: 'components',
    title: 'Комплектующие ПК',
    icon: 'cpu',
    cats: [
      { id: 'gpus', name: 'Видеокарты' },
      { id: 'cpus', name: 'Процессоры' },
      { id: 'motherboards', name: 'Материнские платы' },
      { id: 'ram', name: 'Оперативная память' },
      { id: 'ssd', name: 'SSD накопители' },
      { id: 'hdd', name: 'Жёсткие диски HDD' },
      { id: 'psu', name: 'Блоки питания' },
      { id: 'cases', name: 'Корпуса ПК' },
      { id: 'coolers', name: 'Кулеры и СЖО' }
    ]
  },
  {
    id: 'gaming',
    title: 'Игровая периферия и консоли',
    icon: 'gamepad',
    cats: [
      { id: 'mice', name: 'Игровые и офисные мыши' },
      { id: 'keyboards', name: 'Клавиатуры' },
      { id: 'mousepads', name: 'Коврики для мыши' },
      { id: 'gamepads', name: 'Геймпады и консоли' },
      { id: 'gaming_headsets', name: 'Игровые гарнитуры' },
      { id: 'actioncams', name: 'Экшн-камеры и фото' }
    ]
  },
  {
    id: 'audio_net',
    title: 'Звук, видео и сеть',
    icon: 'headphones',
    cats: [
      { id: 'headphones', name: 'Наушники' },
      { id: 'speakers', name: 'Колонки и умные станции' },
      { id: 'microphones', name: 'Микрофоны' },
      { id: 'webcams', name: 'Веб-камеры' },
      { id: 'routers', name: 'Wi-Fi роутеры и сеть' }
    ]
  },
  {
    id: 'home',
    title: 'Техника для дома',
    icon: 'home',
    cats: [
      { id: 'fridges', name: 'Холодильники' },
      { id: 'washers', name: 'Стиральные машины' },
      { id: 'robots', name: 'Пылесосы и роботы' },
      { id: 'microwaves', name: 'Микроволновые печи' },
      { id: 'kettles', name: 'Электрочайники' },
      { id: 'coffee', name: 'Кофемашины и кофеварки' },
      { id: 'steamers', name: 'Утюги и отпариватели' },
      { id: 'stylers', name: 'Фены и стайлеры' }
    ]
  }
];

export const ALL_CATEGORIES = CATEGORY_GROUPS.flatMap((g) => g.cats);
export const CAT_MAP = Object.fromEntries(ALL_CATEGORIES.map((c) => [c.id, c.name]));