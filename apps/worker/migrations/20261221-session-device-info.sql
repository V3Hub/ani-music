-- 2026-12-21 登录会话记录客户端信息：机型 / 系统 / 浏览器版本。
-- 从 User-Agent 解析，登录时写入 user_sessions，便于审计与设备识别。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261221-session-device-info.sql

ALTER TABLE user_sessions ADD COLUMN device_model TEXT;   -- 机型（iPhone / Pixel 8 Pro / Desktop 等）
ALTER TABLE user_sessions ADD COLUMN os TEXT;            -- 系统及版本（iOS 17.2 / Android 14 / Windows 10/11）
ALTER TABLE user_sessions ADD COLUMN browser TEXT;       -- 浏览器及版本（Chrome 120 / 微信 8.0.47 / Safari 17）
