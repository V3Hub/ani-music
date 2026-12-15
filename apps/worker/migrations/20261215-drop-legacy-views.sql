-- 2026-12-15 删除 user_favorite / user_play_record 兼容视图
-- 前提：所有读写已改为直接访问 user_song_state
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261215-drop-legacy-views.sql

DROP VIEW IF EXISTS user_favorite;
DROP VIEW IF EXISTS user_play_record;

-- 会员为永久制，无需到期时间字段
ALTER TABLE users DROP COLUMN vip_expire_time;
