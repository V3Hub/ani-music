-- 2026-12-15 剩余问题表一次修复
-- 覆盖：direct_message（admin 哨兵改 0）、share_user / user_blacklist（user_id 转 INTEGER）、
--       song_comment / wish 增加数值 CHECK、users 校验触发器、补齐高频查询索引、清理冗余索引
-- 说明：users / songs 被外键级联引用（收藏、播放、歌单），D1 无法关闭外键，
--       直接 DROP 会连带删除子表数据，因此改用触发器做同等校验、保持表结构不动。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261215-fix-remaining-tables.sql

-- ============ direct_message：'admin' 哨兵改为 0，id 列统一 INTEGER ============
CREATE TABLE direct_message_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id INTEGER NOT NULL,               -- users.id，0 表示管理员侧
  to_user_id INTEGER NOT NULL,                 -- users.id，0 表示管理员信箱
  parent_id INTEGER NOT NULL DEFAULT 0 CHECK (parent_id >= 0),
  content TEXT NOT NULL,
  create_time TEXT DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO direct_message_new (id, from_user_id, to_user_id, parent_id, content, create_time)
  SELECT id,
         CASE WHEN TRIM(from_user_id) = 'admin' THEN 0 ELSE CAST(from_user_id AS INTEGER) END,
         CASE WHEN TRIM(to_user_id) = 'admin' THEN 0 ELSE CAST(to_user_id AS INTEGER) END,
         CASE WHEN parent_id < 0 THEN 0 ELSE parent_id END,
         content,
         create_time
  FROM direct_message;
DROP TABLE direct_message;
ALTER TABLE direct_message_new RENAME TO direct_message;
CREATE INDEX IF NOT EXISTS idx_dm_pair ON direct_message(from_user_id, to_user_id);
CREATE INDEX IF NOT EXISTS idx_dm_parent ON direct_message(parent_id);
CREATE INDEX IF NOT EXISTS idx_dm_to ON direct_message(to_user_id, parent_id);

-- ============ share_user：user_id 转 INTEGER ============
CREATE TABLE share_user_new (
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,                    -- users.id
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now')),
  PRIMARY KEY (target_type, target_id, user_id)
);
INSERT OR IGNORE INTO share_user_new (target_type, target_id, user_id, create_time)
  SELECT target_type, target_id, CAST(user_id AS INTEGER), create_time
  FROM share_user WHERE TRIM(user_id) GLOB '[0-9]*';
DROP TABLE share_user;
ALTER TABLE share_user_new RENAME TO share_user;
CREATE INDEX IF NOT EXISTS idx_share_user_user ON share_user(user_id);

-- ============ user_blacklist：双向 user_id 转 INTEGER ============
CREATE TABLE user_blacklist_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,                    -- users.id
  blocked_user_id INTEGER NOT NULL,            -- users.id
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, blocked_user_id),
  CHECK (user_id <> blocked_user_id)
);
INSERT OR IGNORE INTO user_blacklist_new (id, user_id, blocked_user_id, create_time)
  SELECT id, CAST(user_id AS INTEGER), CAST(blocked_user_id AS INTEGER), create_time
  FROM user_blacklist
  WHERE TRIM(user_id) GLOB '[0-9]*' AND TRIM(blocked_user_id) GLOB '[0-9]*'
    AND TRIM(user_id) <> TRIM(blocked_user_id);
DROP TABLE user_blacklist;
ALTER TABLE user_blacklist_new RENAME TO user_blacklist;
CREATE INDEX IF NOT EXISTS idx_user_blacklist_user ON user_blacklist(user_id);
CREATE INDEX IF NOT EXISTS idx_user_blacklist_blocked ON user_blacklist(blocked_user_id);

-- ============ song_comment：补数值 CHECK ============
CREATE TABLE song_comment_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  parent_id INTEGER NOT NULL DEFAULT 0 CHECK (parent_id >= 0),
  like_count INTEGER NOT NULL DEFAULT 0 CHECK (like_count >= 0),
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now'))
);
INSERT INTO song_comment_new (id, song_id, user_id, content, parent_id, like_count, create_time)
  SELECT id, song_id, user_id, content,
         CASE WHEN parent_id < 0 THEN 0 ELSE parent_id END,
         CASE WHEN like_count < 0 THEN 0 ELSE like_count END,
         create_time
  FROM song_comment;
DROP TABLE song_comment;
ALTER TABLE song_comment_new RENAME TO song_comment;
CREATE INDEX IF NOT EXISTS idx_comment_song ON song_comment(song_id, create_time);
CREATE INDEX IF NOT EXISTS idx_comment_parent ON song_comment(parent_id);
CREATE INDEX IF NOT EXISTS idx_comment_user ON song_comment(user_id);

-- ============ wish：补数值 CHECK ============
CREATE TABLE wish_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  like_count INTEGER NOT NULL DEFAULT 0 CHECK (like_count >= 0),
  create_time DATETIME NOT NULL DEFAULT (DATETIME('now'))
);
INSERT INTO wish_new (id, user_id, content, like_count, create_time)
  SELECT id, user_id, content, CASE WHEN like_count < 0 THEN 0 ELSE like_count END, create_time
  FROM wish;
DROP TABLE wish;
ALTER TABLE wish_new RENAME TO wish;
CREATE INDEX IF NOT EXISTS idx_wish_time ON wish(create_time);
CREATE INDEX IF NOT EXISTS idx_wish_user ON wish(user_id);

-- ============ users：用触发器做 CHECK 等价校验（不能 DROP，避免级联清空子表）============
DROP TRIGGER IF EXISTS trg_users_status_ins;
DROP TRIGGER IF EXISTS trg_users_status_upd;
DROP TRIGGER IF EXISTS trg_users_flag_ins;
DROP TRIGGER IF EXISTS trg_users_flag_upd;
CREATE TRIGGER trg_users_status_ins BEFORE INSERT ON users
WHEN COALESCE(NEW.status, 'active') NOT IN ('active', 'banned')
BEGIN SELECT RAISE(ABORT, 'users.status 只能是 active / banned'); END;
CREATE TRIGGER trg_users_status_upd BEFORE UPDATE OF status ON users
WHEN COALESCE(NEW.status, 'active') NOT IN ('active', 'banned')
BEGIN SELECT RAISE(ABORT, 'users.status 只能是 active / banned'); END;
CREATE TRIGGER trg_users_flag_ins BEFORE INSERT ON users
WHEN COALESCE(NEW.is_admin, 0) NOT IN (0, 1)
  OR COALESCE(NEW.vip_level, 0) < 0
  OR COALESCE(NEW.vip_level, 0) > 9
BEGIN SELECT RAISE(ABORT, 'users.is_admin 只能是 0/1，vip_level 只能是 0-9'); END;
CREATE TRIGGER trg_users_flag_upd BEFORE UPDATE OF is_admin, vip_level ON users
WHEN COALESCE(NEW.is_admin, 0) NOT IN (0, 1)
  OR COALESCE(NEW.vip_level, 0) < 0
  OR COALESCE(NEW.vip_level, 0) > 9
BEGIN SELECT RAISE(ABORT, 'users.is_admin 只能是 0/1，vip_level 只能是 0-9'); END;

-- ============ 索引补齐与冗余清理 ============
-- 年度报告：按用户 + 时间查收藏 / 播放
CREATE INDEX IF NOT EXISTS idx_favorite_user_ctime ON user_favorite(user_id, create_time);
CREATE INDEX IF NOT EXISTS idx_play_record_user_ctime ON user_play_record(user_id, create_time);
-- 年度统计按歌聚合（可做全站榜单）
CREATE INDEX IF NOT EXISTS idx_play_daily_song ON user_play_daily(song_id);
-- 后台按接口筛选错误日志
CREATE INDEX IF NOT EXISTS idx_error_log_url ON error_log(url);
-- 热词按次数倒序取前 N
CREATE INDEX IF NOT EXISTS idx_search_log_count ON search_log(count DESC);
-- 我收藏的歌单
CREATE INDEX IF NOT EXISTS idx_playlist_sub_user ON user_playlist_sub(user_id);
-- 冗余：uniq_song_tag(song_id, tag, user_id) 已能覆盖 song_id 前缀查询
DROP INDEX IF EXISTS idx_song_tag_song;
