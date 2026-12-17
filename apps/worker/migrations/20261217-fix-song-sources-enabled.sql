-- 2026-12-17 修复播放源自动禁用：enabled 放开到 (0, 1, 2)
-- 背景：此前 song_sources.enabled 带 CHECK (enabled IN (0, 1))，而 play-fail 与 /api/status
--       自动禁用时写入 enabled = 2，被 CHECK 约束拒绝并静默吞错，导致播放失败熔断与探测熔断
--       实际从未生效。现放开约束，允许 2 表示「自动禁用（恢复后自动启用）」。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261217-fix-song-sources-enabled.sql
-- 说明：song_sources 无入向外键引用，可直接重建；现有数据 enabled 均为 0/1，无需归一化。

CREATE TABLE song_sources_new (
  source TEXT PRIMARY KEY CHECK (source <> ''),
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1, 2)),
  sort INTEGER NOT NULL DEFAULT 0,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO song_sources_new (source, name, enabled, sort, create_time)
  SELECT source, name, enabled, sort, create_time
  FROM song_sources WHERE TRIM(source) <> '';

DROP TABLE song_sources;
ALTER TABLE song_sources_new RENAME TO song_sources;
