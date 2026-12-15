-- 2026-12-15 收尾：其余可重建表的约束补齐
-- 范围：search_log / song_tag / song_sources / ip_blacklist / vip_record
-- 说明：这 5 张表没有入向外键引用，可直接重建；user_playlist 因被 playlist_song、
--       user_playlist_sub 外键引用不能重建，名称非空的校验继续放在代码侧。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261215-tighten-constraints.sql

-- ============ search_log ============
CREATE TABLE search_log_new (
  keyword TEXT PRIMARY KEY CHECK (keyword <> ''),
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  last_time DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO search_log_new (keyword, count, last_time)
  SELECT keyword, CASE WHEN count < 0 THEN 0 ELSE count END, last_time
  FROM search_log WHERE TRIM(keyword) <> '';

-- ============ song_tag ============
CREATE TABLE song_tag_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL,
  tag TEXT NOT NULL CHECK (tag <> ''),
  user_id INTEGER NOT NULL,
  create_time DATETIME DEFAULT (DATETIME('now'))
);
INSERT INTO song_tag_new (id, song_id, tag, user_id, create_time)
  SELECT id, song_id, tag, user_id, create_time
  FROM song_tag WHERE TRIM(tag) <> '';

-- ============ song_sources ============
CREATE TABLE song_sources_new (
  source TEXT PRIMARY KEY CHECK (source <> ''),
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  sort INTEGER NOT NULL DEFAULT 0,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO song_sources_new (source, name, enabled, sort, create_time)
  SELECT source, name, CASE WHEN enabled IN (0, 1) THEN enabled ELSE 1 END, sort, create_time
  FROM song_sources WHERE TRIM(source) <> '';

-- ============ ip_blacklist ============
CREATE TABLE ip_blacklist_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL UNIQUE CHECK (ip <> ''),
  reason TEXT DEFAULT '',
  expire_time TEXT DEFAULT NULL,
  create_time TEXT DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO ip_blacklist_new (id, ip, reason, expire_time, create_time)
  SELECT id, ip, reason, expire_time, create_time
  FROM ip_blacklist WHERE TRIM(ip) <> '';

-- ============ vip_record ============
CREATE TABLE vip_record_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  from_level INTEGER NOT NULL DEFAULT 0 CHECK (from_level BETWEEN 0 AND 9),
  to_level INTEGER NOT NULL CHECK (to_level BETWEEN 0 AND 9),
  change_type TEXT NOT NULL DEFAULT 'admin' CHECK (change_type IN ('register', 'admin')),
  remark TEXT,
  operator_id INTEGER,
  create_time DATETIME DEFAULT (DATETIME('now'))
);
INSERT INTO vip_record_new
  (id, user_id, from_level, to_level, change_type, remark, operator_id, create_time)
  SELECT id, user_id,
         CASE WHEN from_level BETWEEN 0 AND 9 THEN from_level ELSE 0 END,
         CASE WHEN to_level BETWEEN 0 AND 9 THEN to_level ELSE 1 END,
         CASE WHEN change_type IN ('register', 'admin') THEN change_type ELSE 'admin' END,
         remark, operator_id, create_time
  FROM vip_record;

-- 换表与重建索引（顺序：先建新表并灌数据，再删旧表改名，避免中间态丢表）
DROP TABLE search_log;
ALTER TABLE search_log_new RENAME TO search_log;
CREATE INDEX IF NOT EXISTS idx_search_log_count ON search_log(count DESC);

DROP TABLE song_tag;
ALTER TABLE song_tag_new RENAME TO song_tag;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_song_tag ON song_tag(song_id, tag, user_id);
CREATE INDEX IF NOT EXISTS idx_song_tag_tag ON song_tag(tag);
CREATE INDEX IF NOT EXISTS idx_song_tag_user ON song_tag(user_id);

DROP TABLE song_sources;
ALTER TABLE song_sources_new RENAME TO song_sources;

DROP TABLE ip_blacklist;
ALTER TABLE ip_blacklist_new RENAME TO ip_blacklist;
CREATE INDEX IF NOT EXISTS idx_ip_blacklist_ip ON ip_blacklist(ip);

DROP TABLE vip_record;
ALTER TABLE vip_record_new RENAME TO vip_record;
CREATE INDEX IF NOT EXISTS idx_vip_record_user ON vip_record(user_id);
