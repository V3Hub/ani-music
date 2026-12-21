-- 2026-12-21 删除 users.token 兼容列
-- 背景：多设备会话已迁移至 user_sessions（20261217-multi-device-sessions.sql），users.token
--       仅为历史兼容保留，代码中已无任何读写（仅存在 idx_users_token 索引）。删除该列及其索引，
--       减少 users 表存储与索引维护开销。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261221-drop-users-token.sql
-- 说明：SQLite DROP COLUMN 前需先删除引用该列的索引。

DROP INDEX IF EXISTS idx_users_token;
ALTER TABLE users DROP COLUMN token;
