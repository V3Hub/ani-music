-- 2026-12-15 用户 id 类型统一 + 状态字段 CHECK 约束
-- 背景：song_comment / wish / user_notification 等表的 user_id 为 TEXT，而 users.id 是 INTEGER，
--       跨表比较依赖 SQLite 亲和性转换，索引容易失效、也容易写错查询。
-- 本次用「新建表 → 拷贝 → 删旧表 → 改名」的方式重建为 INTEGER，并给状态字段加 CHECK。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261215-unify-user-id.sql

-- ============ song_comment ============
CREATE TABLE song_comment_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                 -- users.id
  content TEXT NOT NULL,
  parent_id INTEGER NOT NULL DEFAULT 0,
  like_count INTEGER NOT NULL DEFAULT 0,
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now'))
);
INSERT INTO song_comment_new (id, song_id, user_id, content, parent_id, like_count, create_time)
  SELECT id, song_id, CAST(user_id AS INTEGER), content, parent_id, like_count, create_time
  FROM song_comment WHERE user_id GLOB '[0-9]*';
DROP TABLE song_comment;
ALTER TABLE song_comment_new RENAME TO song_comment;
CREATE INDEX IF NOT EXISTS idx_comment_song ON song_comment(song_id, create_time);
CREATE INDEX IF NOT EXISTS idx_comment_parent ON song_comment(parent_id);
CREATE INDEX IF NOT EXISTS idx_comment_user ON song_comment(user_id);

-- ============ song_comment_like ============
CREATE TABLE song_comment_like_new (
  comment_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                 -- users.id
  PRIMARY KEY (comment_id, user_id)
);
INSERT OR IGNORE INTO song_comment_like_new (comment_id, user_id)
  SELECT comment_id, CAST(user_id AS INTEGER) FROM song_comment_like WHERE user_id GLOB '[0-9]*';
DROP TABLE song_comment_like;
ALTER TABLE song_comment_like_new RENAME TO song_comment_like;
CREATE INDEX IF NOT EXISTS idx_comment_like_user ON song_comment_like(user_id);

-- ============ wish ============
CREATE TABLE wish_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,                 -- users.id
  content TEXT NOT NULL,
  like_count INTEGER NOT NULL DEFAULT 0,
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now'))
);
INSERT INTO wish_new (id, user_id, content, like_count, create_time)
  SELECT id, CAST(user_id AS INTEGER), content, like_count, create_time
  FROM wish WHERE user_id GLOB '[0-9]*';
DROP TABLE wish;
ALTER TABLE wish_new RENAME TO wish;
CREATE INDEX IF NOT EXISTS idx_wish_time ON wish(create_time);
CREATE INDEX IF NOT EXISTS idx_wish_user ON wish(user_id);

-- ============ wish_like ============
CREATE TABLE wish_like_new (
  wish_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                 -- users.id
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now')),
  PRIMARY KEY (wish_id, user_id)
);
INSERT OR IGNORE INTO wish_like_new (wish_id, user_id, create_time)
  SELECT wish_id, CAST(user_id AS INTEGER), create_time FROM wish_like WHERE user_id GLOB '[0-9]*';
DROP TABLE wish_like;
ALTER TABLE wish_like_new RENAME TO wish_like;
CREATE INDEX IF NOT EXISTS idx_wish_like_user ON wish_like(user_id);

-- ============ wish_message ============
CREATE TABLE wish_message_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wish_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                 -- users.id
  content TEXT NOT NULL,
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now'))
);
INSERT INTO wish_message_new (id, wish_id, user_id, content, create_time)
  SELECT id, wish_id, CAST(user_id AS INTEGER), content, create_time
  FROM wish_message WHERE user_id GLOB '[0-9]*';
DROP TABLE wish_message;
ALTER TABLE wish_message_new RENAME TO wish_message;
CREATE INDEX IF NOT EXISTS idx_wish_msg_wish ON wish_message(wish_id, create_time);
CREATE INDEX IF NOT EXISTS idx_wish_msg_user ON wish_message(user_id);

-- ============ user_notification ============
CREATE TABLE user_notification_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,                 -- 接收者 users.id
  type TEXT NOT NULL,                       -- comment_reply / wish_message / user_message
  sender_id INTEGER NOT NULL DEFAULT 0,     -- 触发者 users.id，0 表示系统
  sender_name TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  target_id INTEGER NOT NULL DEFAULT 0,
  target_title TEXT NOT NULL DEFAULT '',
  ref_id INTEGER NOT NULL DEFAULT 0,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO user_notification_new
  (id, user_id, type, sender_id, sender_name, content, target_id, target_title, ref_id, is_read, create_time)
  SELECT id, CAST(user_id AS INTEGER), type,
         COALESCE(CAST(NULLIF(sender_id, '') AS INTEGER), 0),
         sender_name, content, target_id, target_title, ref_id,
         CASE WHEN is_read IN (0, 1) THEN is_read ELSE 0 END,
         create_time
  FROM user_notification WHERE user_id GLOB '[0-9]*';
DROP TABLE user_notification;
ALTER TABLE user_notification_new RENAME TO user_notification;
CREATE INDEX IF NOT EXISTS idx_notification_user ON user_notification(user_id, id);
CREATE INDEX IF NOT EXISTS idx_notification_user_read ON user_notification(user_id, is_read, id);
CREATE INDEX IF NOT EXISTS idx_notification_sender ON user_notification(sender_id);

-- ============ error_log：status 限定枚举 ============
CREATE TABLE error_log_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  username TEXT,
  url TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'GET',
  http_status INTEGER DEFAULT 0,
  biz_code INTEGER,
  message TEXT,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'resolved')),
  create_time DATETIME DEFAULT (DATETIME('now'))
);
INSERT INTO error_log_new
  (id, user_id, username, url, method, http_status, biz_code, message, detail, status, create_time)
  SELECT id, user_id, username, url, method, http_status, biz_code, message, detail,
         CASE WHEN status IN ('new', 'resolved') THEN status ELSE 'new' END,
         create_time
  FROM error_log;
DROP TABLE error_log;
ALTER TABLE error_log_new RENAME TO error_log;
CREATE INDEX IF NOT EXISTS idx_error_log_create_time ON error_log(create_time);
CREATE INDEX IF NOT EXISTS idx_error_log_status ON error_log(status);
CREATE INDEX IF NOT EXISTS idx_error_log_user ON error_log(user_id);

-- ============ user_report：user_id 类型 + status 枚举 ============
CREATE TABLE user_report_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL,             -- users.id
  target_user_id INTEGER NOT NULL,          -- users.id
  reason TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved')),
  create_time DATETIME DEFAULT (DATETIME('now')),
  handle_time DATETIME
);
INSERT INTO user_report_new
  (id, reporter_id, target_user_id, reason, detail, status, create_time, handle_time)
  SELECT id, CAST(reporter_id AS INTEGER), CAST(target_user_id AS INTEGER), reason, detail,
         CASE WHEN status IN ('pending', 'resolved') THEN status ELSE 'pending' END,
         create_time, handle_time
  FROM user_report WHERE reporter_id GLOB '[0-9]*';
DROP TABLE user_report;
ALTER TABLE user_report_new RENAME TO user_report;
CREATE INDEX IF NOT EXISTS idx_user_report_status ON user_report(status, id);
CREATE INDEX IF NOT EXISTS idx_user_report_target ON user_report(target_user_id);

-- ============ registration_request：status 枚举 ============
CREATE TABLE registration_request_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  username TEXT NOT NULL,
  nickname TEXT NOT NULL,
  password TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  payment_screenshot TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reject_reason TEXT,
  create_time DATETIME DEFAULT (DATETIME('now')),
  review_time DATETIME
);
INSERT INTO registration_request_new
  (id, user_id, username, nickname, password, phone, email, payment_screenshot,
   status, reject_reason, create_time, review_time)
  SELECT id, user_id, username, nickname, password, phone, email, payment_screenshot,
         CASE WHEN status IN ('pending', 'approved', 'rejected') THEN status ELSE 'pending' END,
         reject_reason, create_time, review_time
  FROM registration_request;
DROP TABLE registration_request;
ALTER TABLE registration_request_new RENAME TO registration_request;
CREATE INDEX IF NOT EXISTS idx_registration_status ON registration_request(status);
CREATE INDEX IF NOT EXISTS idx_registration_user ON registration_request(user_id);
CREATE INDEX IF NOT EXISTS idx_registration_username ON registration_request(username);
