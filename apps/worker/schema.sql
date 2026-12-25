-- ani-music D1 表结构（与线上库一致，可重复执行）
-- 用法：wrangler d1 execute music-core-db --remote --file apps/worker/schema.sql
-- 说明：新环境执行本文件即可建全表 / 索引；已有库执行只会补齐缺失对象。
-- 历史列变更与表重建见 apps/worker/migrations/，摘要写在文件末尾。

CREATE TABLE IF NOT EXISTS "direct_message" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id INTEGER NOT NULL,               -- users.id，0 表示管理员侧
  to_user_id INTEGER NOT NULL,                 -- users.id，0 表示管理员信箱
  parent_id INTEGER NOT NULL DEFAULT 0 CHECK (parent_id >= 0),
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

CREATE TABLE IF NOT EXISTS "ip_blacklist" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL UNIQUE CHECK (ip <> ''),
  reason TEXT DEFAULT '',
  expire_time TEXT DEFAULT NULL,
  create_time TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS playlist_song (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  playlist_id INTEGER NOT NULL,
  song_id INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0 CHECK (sort >= 0),
  added_by INTEGER NOT NULL DEFAULT 0,       -- 加入者 users.id，0 表示系统导入
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (playlist_id, song_id),
  UNIQUE (playlist_id, sort),                -- 顺序不重复，避免重排后顺序不确定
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

CREATE TABLE IF NOT EXISTS "search_log" (
  keyword TEXT PRIMARY KEY CHECK (keyword <> ''),
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  last_time DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "share_user" (
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                    -- users.id
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now')),
  PRIMARY KEY (target_type, target_id, user_id)
);

CREATE TABLE IF NOT EXISTS "song_comment" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  parent_id INTEGER NOT NULL DEFAULT 0 CHECK (parent_id >= 0),
  like_count INTEGER NOT NULL DEFAULT 0 CHECK (like_count >= 0),
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now'))
);

CREATE TABLE IF NOT EXISTS "song_comment_like" (
  comment_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                 -- users.id
  PRIMARY KEY (comment_id, user_id)
);

CREATE TABLE IF NOT EXISTS song_lyric (
  artist TEXT NOT NULL,
  title TEXT NOT NULL,
  lyric TEXT NOT NULL,
  updated_at DATETIME DEFAULT (DATETIME('now')),
  PRIMARY KEY (artist, title)
);

CREATE TABLE IF NOT EXISTS song_source_fail (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, song_id INTEGER NOT NULL, create_time DATETIME NOT NULL DEFAULT (DATETIME('now')));

CREATE TABLE IF NOT EXISTS "song_sources" (
  source TEXT PRIMARY KEY CHECK (source <> ''),
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1, 2)),
  sort INTEGER NOT NULL DEFAULT 0,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "song_tag" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL,
  tag TEXT NOT NULL CHECK (tag <> ''),
  user_id INTEGER NOT NULL,
  create_time DATETIME DEFAULT (DATETIME('now'))
);

CREATE TABLE IF NOT EXISTS songs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  album TEXT,
  duration INTEGER NOT NULL DEFAULT 0 CHECK (duration >= 0), -- 0 表示时长未知
  cover_url TEXT,
  genre TEXT,                                -- 归一化后的小写、逗号分隔
  release_time DATETIME,                     -- 上游未提供时写 NULL，不再默认入库时间
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME,
  source_song_id TEXT NOT NULL DEFAULT '',
  theme_color TEXT,
  source TEXT,
  play_count INTEGER NOT NULL DEFAULT 0 CHECK (play_count >= 0)
);

CREATE TABLE IF NOT EXISTS "user_blacklist" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,                    -- users.id
  blocked_user_id INTEGER NOT NULL,            -- users.id
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, blocked_user_id),
  CHECK (user_id <> blocked_user_id)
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

CREATE TABLE IF NOT EXISTS user_playlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  desc TEXT CHECK (desc IS NULL OR length(desc) <= 100),
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_playlist_sub (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  playlist_id INTEGER NOT NULL,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, playlist_id),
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

CREATE TABLE IF NOT EXISTS user_song_state (
  user_id INTEGER NOT NULL,
  song_id INTEGER NOT NULL,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  favorite_sort INTEGER NOT NULL DEFAULT 0 CHECK (favorite_sort >= 0), -- 收藏顺序，越大越新
  favorite_time DATETIME,                                             -- 收藏时间
  play_count INTEGER NOT NULL DEFAULT 0 CHECK (play_count >= 0),      -- 累计播放次数
  play_sort INTEGER NOT NULL DEFAULT 0 CHECK (play_sort >= 0),        -- 最近播放顺序，0 表示不在历史里
  last_play_time DATETIME,                                            -- 最后一次播放时间
  PRIMARY KEY (user_id, song_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,                      -- 游客为 NULL，不再写空串
  password TEXT,                             -- PBKDF2：pbkdf2$迭代数$盐$摘要
  nickname TEXT,
  avatar_url TEXT,
  finger_id TEXT,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  last_login_time DATETIME,
  phone TEXT,
  email TEXT,
  is_admin INTEGER DEFAULT 0 CHECK (is_admin IN (0, 1)),
  vip_level INTEGER DEFAULT 0 CHECK (vip_level BETWEEN 0 AND 9),
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'banned')),
  ban_reason TEXT DEFAULT '',
  ban_until TEXT DEFAULT NULL,               -- 统一 19 位 UTC 字符串比较
  id_card TEXT
);

-- 多设备会话：access token 2 小时 + refresh token 30 天滑动续期；
-- 同账号按设备类型互斥（user_id + device_type 唯一），同类型后登录踢前登录；
-- 登录时从 User-Agent 解析并记录机型 / 系统 / 浏览器，便于审计与设备识别
CREATE TABLE IF NOT EXISTS user_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  device_type TEXT NOT NULL,                 -- phone / tablet / desktop / tv
  device_model TEXT,                         -- 机型（iPhone / Pixel 8 Pro / Desktop 等）
  os TEXT,                                   -- 系统及版本（iOS 17.2 / Android 14 / Windows 10/11）
  browser TEXT,                              -- 浏览器及版本（Chrome 120 / 微信 8.0.47 / Safari 17）
  token TEXT NOT NULL,                       -- access token，存 sha256$摘要
  token_expires_at TEXT NOT NULL,            -- access token 过期时间（UTC 19 位字符串）
  refresh_token TEXT NOT NULL,               -- 存 sha256$摘要
  refresh_expires_at TEXT NOT NULL,          -- refresh token 过期时间（滑动续期）
  created_at DATETIME NOT NULL DEFAULT (DATETIME('now')),
  UNIQUE (user_id, device_type)
);

CREATE TABLE IF NOT EXISTS "vip_record" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  from_level INTEGER NOT NULL DEFAULT 0 CHECK (from_level BETWEEN 0 AND 9),
  to_level INTEGER NOT NULL CHECK (to_level BETWEEN 0 AND 9),
  change_type TEXT NOT NULL DEFAULT 'admin' CHECK (change_type IN ('register', 'admin')),
  remark TEXT,
  operator_id INTEGER,
  create_time DATETIME DEFAULT (DATETIME('now'))
);

CREATE TABLE IF NOT EXISTS "wish" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  like_count INTEGER NOT NULL DEFAULT 0 CHECK (like_count >= 0),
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

CREATE INDEX IF NOT EXISTS idx_error_log_url ON error_log(url);

CREATE INDEX IF NOT EXISTS idx_error_log_user ON error_log(user_id);

CREATE INDEX IF NOT EXISTS idx_ip_blacklist_ip ON ip_blacklist(ip);

CREATE INDEX IF NOT EXISTS idx_notification_sender ON user_notification(sender_id);

CREATE INDEX IF NOT EXISTS idx_notification_user ON user_notification(user_id, id);

CREATE INDEX IF NOT EXISTS idx_notification_user_read ON user_notification(user_id, is_read, id);

CREATE INDEX IF NOT EXISTS idx_play_daily_song ON user_play_daily(song_id);

CREATE INDEX IF NOT EXISTS idx_playlist_song_rel ON playlist_song(playlist_id, sort);

CREATE INDEX IF NOT EXISTS idx_playlist_song_song ON playlist_song(song_id);

CREATE INDEX IF NOT EXISTS idx_playlist_sub_playlist ON user_playlist_sub(playlist_id);

CREATE INDEX IF NOT EXISTS idx_playlist_sub_user ON user_playlist_sub(user_id);

CREATE INDEX IF NOT EXISTS idx_registration_status ON registration_request(status);

CREATE INDEX IF NOT EXISTS idx_registration_user ON registration_request(user_id);

CREATE INDEX IF NOT EXISTS idx_registration_username ON registration_request(username);

CREATE INDEX IF NOT EXISTS idx_search_log_count ON search_log(count DESC);

CREATE INDEX IF NOT EXISTS idx_share_user_user ON share_user(user_id);

CREATE INDEX IF NOT EXISTS idx_song_tag_tag ON song_tag(tag);

CREATE INDEX IF NOT EXISTS idx_song_tag_user ON song_tag(user_id);

CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist);

CREATE INDEX IF NOT EXISTS idx_songs_play_count ON songs(play_count DESC);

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

CREATE INDEX IF NOT EXISTS idx_users_id_card ON users(id_card) WHERE id_card IS NOT NULL AND id_card <> '';

CREATE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions(token);

CREATE INDEX IF NOT EXISTS idx_user_sessions_refresh_token ON user_sessions(refresh_token);

CREATE INDEX IF NOT EXISTS idx_uss_last_play ON user_song_state(last_play_time);

CREATE INDEX IF NOT EXISTS idx_uss_song ON user_song_state(song_id);

CREATE INDEX IF NOT EXISTS idx_uss_user_fav ON user_song_state(user_id, favorite, favorite_sort);

CREATE INDEX IF NOT EXISTS idx_uss_user_play ON user_song_state(user_id, play_sort);

CREATE INDEX IF NOT EXISTS idx_vip_record_user ON vip_record(user_id);

CREATE INDEX IF NOT EXISTS idx_wish_like_user ON wish_like(user_id);

CREATE INDEX IF NOT EXISTS idx_wish_msg_user ON wish_message(user_id);

CREATE INDEX IF NOT EXISTS idx_wish_msg_wish ON wish_message(wish_id, create_time);

CREATE INDEX IF NOT EXISTS idx_wish_time ON wish(create_time);

CREATE INDEX IF NOT EXISTS idx_wish_user ON wish(user_id);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_song_tag ON song_tag(song_id, tag, user_id);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_songs_source ON songs(source, source_song_id) WHERE source_song_id <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uniq_users_email ON users(email) WHERE email IS NOT NULL AND email <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uniq_users_phone ON users(phone) WHERE phone IS NOT NULL AND phone <> '';

-- ============ 变更记录 ============
-- 2026-12-25
--   drop-users-updated-at
--     * 删除 users.updated_at 无用列（代码中无任何读写，长期为 NULL）
--   normalize-cover-url
--     * songs.cover_url 历史 http:// / // 统一升级为 https://，避免 HTTPS 页面混合内容拦截
--
-- 2026-12-21
--   drop-users-token
--     * 删除 users.token 兼容列及其索引 idx_users_token（新会话已迁移至 user_sessions）
--   lyric-by-artist-title
--     * song_lyric 由 song_id 1:1 改为 (artist, title) 唯一，同名同歌手跨播放源共享一份歌词
--   trim-artist-title
--     * songs / song_lyric 的 artist、title 统一 trim，修复历史数据前后空格导致歌词匹配失败
--
-- 2026-12-17
--   fix-song-sources-enabled
--     * song_sources.enabled 约束从 (0, 1) 放开为 (0, 1, 2)，支持自动禁用状态
--
-- 2026-12-15
--   unify-user-id / fix-remaining-tables / tighten-constraints
--     * 评论、心愿、通知等 user_id 统一为 INTEGER，状态字段补 CHECK
--     * direct_message 的 'admin' 哨兵改为 0
--   rebuild-core-tables
--     * users：游客 username 写 NULL，phone / email 部分唯一索引
--     * songs：release_time 不再默认入库时间，duration >= 0（0 表示未知）
--     * playlist_song：added_by + UNIQUE(playlist_id, sort)
--   merge-user-song-state
--     * 收藏与播放历史合并为 user_song_state，读写全部走该表
--     * 超限淘汰只清标记，播放次数不再丢失
--   split-song-lyric
--     * 歌词拆到 song_lyric（1:1），songs.lyric 已删除
--   add-user-id-card
--     * users 新增 id_card（允许重复），支持身份证号登录
--   add-uss-index / drop-legacy-views
--     * user_song_state 补 last_play_time 索引
--     * 删除 user_favorite / user_play_record 兼容视图
--     * 会员永久制，删除 users.vip_expire_time
--
-- 约定
--   * 收藏 / 播放统一写 user_song_state：favorite = 1 表示收藏，play_sort > 0 表示在最近播放里
--   * playlist_song.sort 必须唯一：重排先把整单 sort +100000，再写目标顺序
--   * direct_message 用 0 表示管理员侧；songs.duration = 0 表示时长未知
--   * 画像与年度报告的歌手统计按 / 、 & feat. 等分隔符拆开计权
--   * 保留策略由 index.ts 定时任务执行：user_play_daily 24 个月、error_log 30 天、
--     通知 30/90 天、搜索词长尾 90 天、已审批付款截图 90 天、无主 user_song_state 90 天
