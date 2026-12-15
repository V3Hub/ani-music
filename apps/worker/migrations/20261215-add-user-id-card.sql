-- 2026-12-15 users 增加身份证号（允许重复，仅用于登录匹配）
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261215-add-user-id-card.sql

ALTER TABLE users ADD COLUMN id_card TEXT;

-- 登录时按身份证号匹配，非空才建索引；不设唯一约束，允许多个账号填同一号码
CREATE INDEX IF NOT EXISTS idx_users_id_card ON users(id_card) WHERE id_card IS NOT NULL AND id_card <> '';
