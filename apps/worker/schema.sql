-- ani-music D1 表结构（与线上库保持一致，可重复执行）
-- 用法：wrangler d1 execute music-core-db --remote --file apps/worker/schema.sql
-- 说明：新环境直接执行本文件即可建全表；已有库执行时只会补齐缺失的表与索引。
-- 历史列变更与重建记录见 apps/worker/migrations/，变更摘要写在文件末尾。

CREATE TABLE IF NOT EXISTS direct_message (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id TEXT NOT NULL,
  to_user_id TEXT NOT NULL,
  parent_id INTEGER DEFAULT 0,
  content TEXT NOT NULL,
  create_time TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "error_log" (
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

CREATE TABLE IF NOT EXISTS ip_blacklist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL UNIQUE,
  reason TEXT DEFAULT '',
  expire_time TEXT DEFAULT NULL,
  create_time TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS playlist_song (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    playlist_id INTEGER NOT NULL,
    song_id INTEGER NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0, 
    create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(playlist_id, song_id),
    FOREIGN KEY (playlist_id) REFERENCES user_playlist(id) ON DELETE CASCADE,
    FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "registration_request" (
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

CREATE TABLE IF NOT EXISTS search_log (keyword TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0, last_time DATETIME DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE IF NOT EXISTS "share_user" (
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now')),
  PRIMARY KEY (target_type, target_id, user_id)
);

CREATE TABLE IF NOT EXISTS "song_comment" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                 -- users.id
  content TEXT NOT NULL,
  parent_id INTEGER NOT NULL DEFAULT 0,
  like_count INTEGER NOT NULL DEFAULT 0,
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now'))
);

CREATE TABLE IF NOT EXISTS "song_comment_like" (
  comment_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                 -- users.id
  PRIMARY KEY (comment_id, user_id)
);

CREATE TABLE IF NOT EXISTS song_source_fail (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, song_id INTEGER NOT NULL, create_time DATETIME NOT NULL DEFAULT (DATETIME('now')));

CREATE TABLE IF NOT EXISTS song_sources (
  source TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS song_tag (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL,              -- songs.id
  tag TEXT NOT NULL,                     -- 标签文本
  user_id INTEGER NOT NULL,              -- 打标签的 users.id
  create_time DATETIME DEFAULT (DATETIME('now')) -- 创建时间（UTC）
);

CREATE TABLE IF NOT EXISTS songs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  album TEXT,
  duration INTEGER NOT NULL,
  cover_url TEXT,
  genre TEXT,
  release_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP
, lyric TEXT, source_song_id TEXT NOT NULL DEFAULT '', theme_color TEXT, source TEXT, play_count INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS user_blacklist (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, blocked_user_id TEXT NOT NULL, create_time DATETIME DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id, blocked_user_id));

CREATE TABLE IF NOT EXISTS user_favorite (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  song_id INTEGER NOT NULL,
  sort INTEGER DEFAULT 0,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE,
  UNIQUE(user_id, song_id)
);

CREATE TABLE IF NOT EXISTS "user_notification" (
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

CREATE TABLE IF NOT EXISTS user_play_daily (user_id INTEGER NOT NULL, song_id INTEGER NOT NULL, play_date TEXT NOT NULL, plays INTEGER NOT NULL DEFAULT 1, seconds INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, song_id, play_date));

CREATE TABLE IF NOT EXISTS user_play_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  song_id INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0, 
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP, play_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE(user_id, song_id), 
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(song_id) REFERENCES songs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_playlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  desc TEXT,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_playlist_sub (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,         -- 当前用户
  playlist_id INTEGER NOT NULL,     -- 被分享/订阅的歌单id
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, playlist_id), -- 防止重复订阅同一个歌单
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (playlist_id) REFERENCES user_playlist(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "user_report" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL,             -- users.id
  target_user_id INTEGER NOT NULL,          -- users.id
  reason TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved')),
  create_time DATETIME DEFAULT (DATETIME('now')),
  handle_time DATETIME
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,      
  password TEXT,             
  nickname TEXT,
  avatar_url TEXT,
  finger_id TEXT,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  last_login_time DATETIME
, phone TEXT, email TEXT, is_admin INTEGER DEFAULT 0, vip_level INTEGER DEFAULT 0, status TEXT DEFAULT 'active', ban_reason TEXT DEFAULT '', ban_until TEXT DEFAULT NULL, token TEXT);

CREATE TABLE IF NOT EXISTS vip_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,              -- 用户 users.id
  from_level INTEGER NOT NULL DEFAULT 0, -- 变更前等级
  to_level INTEGER NOT NULL,             -- 变更后等级
  change_type TEXT NOT NULL DEFAULT 'admin', -- register 注册开通 / admin 管理员调级
  remark TEXT,                           -- 备注说明
  operator_id INTEGER,                   -- 操作人（管理员 users.id）
  create_time DATETIME DEFAULT (DATETIME('now')) -- 变更时间（UTC）
);

CREATE TABLE IF NOT EXISTS "wish" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,                 -- users.id
  content TEXT NOT NULL,
  like_count INTEGER NOT NULL DEFAULT 0,
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now'))
);

CREATE TABLE IF NOT EXISTS "wish_like" (
  wish_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                 -- users.id
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now')),
  PRIMARY KEY (wish_id, user_id)
);

CREATE TABLE IF NOT EXISTS "wish_message" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wish_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                 -- users.id
  content TEXT NOT NULL,
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now'))
);

CREATE INDEX IF NOT EXISTS idx_comment_like_user ON song_comment_like(user_id);

CREATE INDEX IF NOT EXISTS idx_comment_parent ON song_comment(parent_id);

CREATE INDEX IF NOT EXISTS idx_comment_song ON song_comment(song_id, create_time);

CREATE INDEX IF NOT EXISTS idx_comment_user ON song_comment(user_id);

CREATE INDEX IF NOT EXISTS idx_dm_pair ON direct_message(from_user_id, to_user_id);

CREATE INDEX IF NOT EXISTS idx_dm_parent ON direct_message(parent_id);

CREATE INDEX IF NOT EXISTS idx_dm_to ON direct_message(to_user_id, parent_id);

CREATE INDEX IF NOT EXISTS idx_error_log_create_time ON error_log(create_time);

CREATE INDEX IF NOT EXISTS idx_error_log_status ON error_log(status);

CREATE INDEX IF NOT EXISTS idx_error_log_user ON error_log(user_id);

CREATE INDEX IF NOT EXISTS idx_favorite_song ON user_favorite(song_id);

CREATE INDEX IF NOT EXISTS idx_favorite_user_sort ON user_favorite(user_id, sort);

CREATE INDEX IF NOT EXISTS idx_ip_blacklist_ip ON ip_blacklist(ip);

CREATE INDEX IF NOT EXISTS idx_notification_sender ON user_notification(sender_id);

CREATE INDEX IF NOT EXISTS idx_notification_user ON user_notification(user_id, id);

CREATE INDEX IF NOT EXISTS idx_notification_user_read ON user_notification(user_id, is_read, id);

CREATE INDEX IF NOT EXISTS idx_play_record_song ON user_play_record(song_id);

CREATE INDEX IF NOT EXISTS idx_play_record_time ON user_play_record(create_time);

CREATE INDEX IF NOT EXISTS idx_play_record_user_sort ON user_play_record(user_id, sort);

CREATE INDEX IF NOT EXISTS idx_playlist_song_rel ON playlist_song(playlist_id, sort);

CREATE INDEX IF NOT EXISTS idx_playlist_song_song ON playlist_song(song_id);

CREATE INDEX IF NOT EXISTS idx_playlist_sub_playlist ON user_playlist_sub(playlist_id);

CREATE INDEX IF NOT EXISTS idx_registration_status ON registration_request(status);

CREATE INDEX IF NOT EXISTS idx_registration_user ON registration_request(user_id);

CREATE INDEX IF NOT EXISTS idx_registration_username ON registration_request(username);

CREATE INDEX IF NOT EXISTS idx_share_user_user ON share_user(user_id);

CREATE INDEX IF NOT EXISTS idx_song_tag_song ON song_tag(song_id);

CREATE INDEX IF NOT EXISTS idx_song_tag_tag ON song_tag(tag);

CREATE INDEX IF NOT EXISTS idx_song_tag_user ON song_tag(user_id);

CREATE INDEX IF NOT EXISTS idx_songs_source_song ON songs(source, source_song_id);

CREATE INDEX IF NOT EXISTS idx_songs_source_song_id ON songs(source_song_id);

CREATE INDEX IF NOT EXISTS idx_source_fail_source_time ON song_source_fail(source, create_time);

CREATE INDEX IF NOT EXISTS idx_up_user_ctime ON user_playlist(user_id, create_time DESC);

CREATE INDEX IF NOT EXISTS idx_user_blacklist_blocked ON user_blacklist(blocked_user_id);

CREATE INDEX IF NOT EXISTS idx_user_blacklist_user ON user_blacklist(user_id);

CREATE INDEX IF NOT EXISTS idx_user_play_daily_date ON user_play_daily (user_id, play_date);

CREATE INDEX IF NOT EXISTS idx_user_play_daily_play_date ON user_play_daily(play_date);

CREATE INDEX IF NOT EXISTS idx_user_report_status ON user_report(status, id);

CREATE INDEX IF NOT EXISTS idx_user_report_target ON user_report(target_user_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_finger_id ON users(finger_id);

CREATE INDEX IF NOT EXISTS idx_users_token ON users(token);

CREATE INDEX IF NOT EXISTS idx_vip_record_user ON vip_record(user_id);

CREATE INDEX IF NOT EXISTS idx_wish_like_user ON wish_like(user_id);

CREATE INDEX IF NOT EXISTS idx_wish_msg_user ON wish_message(user_id);

CREATE INDEX IF NOT EXISTS idx_wish_msg_wish ON wish_message(wish_id, create_time);

CREATE INDEX IF NOT EXISTS idx_wish_time ON wish(create_time);

CREATE INDEX IF NOT EXISTS idx_wish_user ON wish(user_id);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_song_tag ON song_tag(song_id, tag, user_id);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_songs_source ON songs(source, source_song_id) WHERE source_song_id <> '';

-- ============ 变更记录 ============
-- 2026-12-15 已执行（脚本：migrations/20261215-unify-user-id.sql）
--   * song_comment / song_comment_like / wish / wish_like / wish_message / user_notification
--     的 user_id（含 sender_id / reporter_id / target_user_id）统一由 TEXT 重建为 INTEGER
--   * user_notification 增加 CHECK (is_read IN (0, 1))
--   * error_log.status 限定 ('new', 'resolved')
--   * user_report.status 限定 ('pending', 'resolved')
--   * registration_request.status 限定 ('pending', 'approved', 'rejected')
--   * 新增列：user_play_daily.seconds、user_play_record.play_count、songs.play_count
--   * 新增索引：idx_song_tag_song、idx_user_play_daily_play_date、uniq_songs_source（部分唯一）
--
-- 约定
--   * direct_message 的 to_user_id 用 'admin' 作哨兵值，保持 TEXT，不参与本次统一
--   * users 表因外键级联（收藏 / 播放 / 歌单）不做重建，状态校验放在代码侧
--   * songs.release_time：上游未提供发布时间时写 NULL，不要依赖列默认值
--   * 保留策略由 index.ts 定时任务执行：user_play_daily 24 个月、error_log 30 天、
--     通知 30/90 天、搜索词长尾 90 天、已审批付款截图 90 天后清空
