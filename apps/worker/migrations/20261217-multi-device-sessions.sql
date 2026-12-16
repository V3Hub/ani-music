-- 2026-12-17 多设备会话：access token 2 小时 + refresh token 30 天滑动续期。
-- 按设备类型互斥：同类型后登录踢前登录，不同类型（手机 / 平板 / 电脑 / 电视）可同时在线。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261217-multi-device-sessions.sql
-- 说明：历史 users.token / token_expires_at / refresh_token 不再使用；
--       老会话因查不到 session 会一次性失效，用户通过指纹自动登录 / 重新登录拿到新会话即可。

CREATE TABLE IF NOT EXISTS user_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,                        -- users.id
  device_type TEXT NOT NULL,                       -- phone / tablet / desktop / tv
  token TEXT NOT NULL,                             -- access token，存 sha256$摘要
  token_expires_at TEXT NOT NULL,                  -- UTC 19 位字符串，为空视为已过期
  refresh_token TEXT NOT NULL,                     -- 存 sha256$摘要
  refresh_expires_at TEXT NOT NULL,                -- 滑动续期
  created_at DATETIME NOT NULL DEFAULT (DATETIME('now')),
  UNIQUE (user_id, device_type)                    -- 同类型只保留一条：后登录覆盖前登录
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions(token);
CREATE INDEX IF NOT EXISTS idx_user_sessions_refresh_token ON user_sessions(refresh_token);
