-- 2026-12-15 user_song_state 补索引
-- 热度 / 榜单按「最后播放时间」过滤，避免全表扫描
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261215-add-uss-index.sql

CREATE INDEX IF NOT EXISTS idx_uss_last_play ON user_song_state(last_play_time);
