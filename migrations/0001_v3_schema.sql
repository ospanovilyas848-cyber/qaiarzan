DROP TRIGGER IF EXISTS trg_master_products_ai;
DROP TRIGGER IF EXISTS trg_master_products_ad;
DROP TRIGGER IF EXISTS trg_master_products_au;

DROP TABLE IF EXISTS products_fts;
DROP TABLE IF EXISTS offers;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS store_offers;
DROP TABLE IF EXISTS price_history;
DROP TABLE IF EXISTS price_alerts;
DROP TABLE IF EXISTS yml_feeds;
DROP TABLE IF EXISTS ingest_logs;
DROP TABLE IF EXISTS crawler_state;
DROP TABLE IF EXISTS system_state;
DROP TABLE IF EXISTS master_products;

CREATE TABLE master_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  match_key TEXT NOT NULL UNIQUE,
  gtin_ean TEXT,
  mpn TEXT,
  title TEXT NOT NULL,
  brand TEXT NOT NULL,
  category_id TEXT NOT NULL,
  cat_name TEXT NOT NULL,
  img_url TEXT NOT NULL,
  specs_json TEXT NOT NULL DEFAULT '{}',
  specs_text TEXT NOT NULL DEFAULT '',
  min_price INTEGER NOT NULL DEFAULT 0,
  max_price INTEGER NOT NULL DEFAULT 0,
  avg_price INTEGER NOT NULL DEFAULT 0,
  offers_count INTEGER NOT NULL DEFAULT 0,
  in_stock INTEGER NOT NULL DEFAULT 1,
  price_drop_pct INTEGER NOT NULL DEFAULT 0,
  popularity INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE store_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  store_id TEXT NOT NULL,
  external_id TEXT NOT NULL,
  store_name TEXT NOT NULL,
  price INTEGER NOT NULL,
  old_price INTEGER,
  in_stock INTEGER NOT NULL DEFAULT 1,
  delivery TEXT NOT NULL DEFAULT '1–3 дня',
  url TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'yml',
  is_stale INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  UNIQUE(product_id, store_id),
  FOREIGN KEY (product_id) REFERENCES master_products(id) ON DELETE CASCADE
);

CREATE VIRTUAL TABLE products_fts USING fts5(
  title,
  brand,
  cat_name,
  mpn,
  specs_text,
  content='master_products',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER trg_master_products_ai
AFTER INSERT ON master_products BEGIN
  INSERT INTO products_fts(rowid, title, brand, cat_name, mpn, specs_text)
  VALUES (new.id, new.title, new.brand, new.cat_name, COALESCE(new.mpn, ''), COALESCE(new.specs_text, ''));
END;

CREATE TRIGGER trg_master_products_ad
AFTER DELETE ON master_products BEGIN
  INSERT INTO products_fts(products_fts, rowid, title, brand, cat_name, mpn, specs_text)
  VALUES ('delete', old.id, old.title, old.brand, old.cat_name, COALESCE(old.mpn, ''), COALESCE(old.specs_text, ''));
END;

CREATE TRIGGER trg_master_products_au
AFTER UPDATE OF title, brand, cat_name, mpn, specs_text ON master_products BEGIN
  INSERT INTO products_fts(products_fts, rowid, title, brand, cat_name, mpn, specs_text)
  VALUES ('delete', old.id, old.title, old.brand, old.cat_name, COALESCE(old.mpn, ''), COALESCE(old.specs_text, ''));
  INSERT INTO products_fts(rowid, title, brand, cat_name, mpn, specs_text)
  VALUES (new.id, new.title, new.brand, new.cat_name, COALESCE(new.mpn, ''), COALESCE(new.specs_text, ''));
END;

CREATE TABLE price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  day_date TEXT NOT NULL,
  min_price INTEGER NOT NULL,
  avg_price INTEGER NOT NULL,
  offers_count INTEGER NOT NULL DEFAULT 1,
  UNIQUE(product_id, day_date),
  FOREIGN KEY (product_id) REFERENCES master_products(id) ON DELETE CASCADE
);

CREATE TABLE price_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  target_price INTEGER NOT NULL,
  current_price INTEGER NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT 'Балхаш',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  triggered_at TEXT,
  FOREIGN KEY (product_id) REFERENCES master_products(id) ON DELETE CASCADE
);

CREATE TABLE yml_feeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  store_id TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  format TEXT NOT NULL DEFAULT 'yml',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_status TEXT NOT NULL DEFAULT 'Ожидает запуска',
  total_seen INTEGER NOT NULL DEFAULT 0,
  total_imported INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT
);

CREATE TABLE ingest_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id TEXT NOT NULL,
  source_type TEXT NOT NULL,
  received_count INTEGER NOT NULL DEFAULT 0,
  created_products INTEGER NOT NULL DEFAULT 0,
  updated_offers INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE system_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_mp_category_price ON master_products(category_id, in_stock, min_price);
CREATE INDEX idx_mp_category_pop ON master_products(category_id, popularity DESC);
CREATE INDEX idx_mp_brand ON master_products(brand);
CREATE INDEX idx_mp_gtin ON master_products(gtin_ean) WHERE gtin_ean IS NOT NULL;
CREATE INDEX idx_mp_mpn ON master_products(mpn) WHERE mpn IS NOT NULL;
CREATE INDEX idx_mp_drop ON master_products(price_drop_pct DESC) WHERE price_drop_pct > 0;

CREATE INDEX idx_offers_product_price ON store_offers(product_id, price ASC);
CREATE INDEX idx_offers_store_ext ON store_offers(store_id, external_id);
CREATE INDEX idx_offers_store_updated ON store_offers(store_id, updated_at);

CREATE INDEX idx_history_product_day ON price_history(product_id, day_date DESC);
CREATE INDEX idx_alerts_active ON price_alerts(product_id, status) WHERE status = 'active';
CREATE INDEX idx_ingest_logs_created ON ingest_logs(created_at DESC);

INSERT INTO system_state (key, value, updated_at)
VALUES ('schema_version', '3.0.0', datetime('now'));