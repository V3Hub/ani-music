-- 2026-12-25 删除 users.updated_at 无用列
-- 背景：users.updated_at 仅存在于建表结构，代码中无任何读写（资料修改 / 封禁 / 审批均不更新），
--       列值长期为 NULL，删除该列减少 users 表存储开销。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261225-drop-users-updated-at.sql

ALTER TABLE users DROP COLUMN updated_at;
