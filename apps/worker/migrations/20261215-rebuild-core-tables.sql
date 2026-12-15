-- 2026-12-15 核心表重建（保留用户 / 歌曲 / 歌单数据）
-- 目标：把外键锁死的 7 张表一次性换成最终结构，同时保住 users / songs / user_playlist 及其关系。
-- 手法：先用 CREATE TABLE AS SELECT 把数据抄到 *_tmp（无约束），按「子表→父表」顺序 DROP，
--       再按最终结构重建并回灌（父表先灌，子表后灌，FK 校验自然通过），最后删临时表。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261215-rebuild-core-tables.sql

-- ============ 1. 数据快照 ============
CREATE TABLE users_tmp AS SELECT * FROM users;
CREATE TABLE songs_tmp AS SELECT * FROM songs;
CREATE TABLE user_playlist_tmp AS SELECT * FROM user_playlist;
CREATE TABLE playlist_song_tmp AS SELECT * FROM playlist_song;
CREATE TABLE user_favorite_tmp AS SELECT * FROM user_favorite;
CREATE TABLE user_play_record_tmp AS SELECT * FROM user_play_record;
CREATE TABLE user_playlist_sub_tmp AS SELECT * FROM user_playlist_sub;

-- ============ 2. 删除旧表（先子后父，避免级联清空）============
DROP TABLE playlist_song;
DROP TABLE user_favorite;
DROP TABLE user_play_record;
DROP TABLE user_playlist_sub;
DROP TABLE user_playlist;
DROP TABLE songs;
DROP TABLE users;
-- 表重建后 users 的校验改由列约束承担，触发器不再需要
DROP TRIGGER IF EXISTS trg_users_status_ins;
DROP TRIGGER IF EXISTS trg_users_status_upd;
DROP TRIGGER IF EXISTS trg_users_flag_ins;
DROP TRIGGER IF EXISTS trg_users_flag_upd;

-- ============ 3. 按最终结构重建 ============
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,                      -- 游客为 NULL，不再写空串
  password TEXT,                             -- PBKDF2：pbkdf2$迭代数$盐$摘要
  nickname TEXT,
  avatar_url TEXT,
  finger_id TEXT,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  last_login_time DATETIME,
  updated_at DATETIME,                       -- 资料变更时间
  phone TEXT,
  email TEXT,
  is_admin INTEGER DEFAULT 0 CHECK (is_admin IN (0, 1)),
  vip_level INTEGER DEFAULT 0 CHECK (vip_level BETWEEN 0 AND 9),
  vip_expire_time DATETIME,                  -- 会员到期时间，NULL 表示永久
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'banned')),
  ban_reason TEXT DEFAULT '',
  ban_until TEXT DEFAULT NULL,               -- 统一 19 位 UTC 字符串比较
  token TEXT                                 -- 存 sha256$摘要
);

CREATE TABLE songs (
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
  lyric TEXT,
  source_song_id TEXT NOT NULL DEFAULT '',
  theme_color TEXT,
  source TEXT,
  play_count INTEGER NOT NULL DEFAULT 0 CHECK (play_count >= 0)
);

CREATE TABLE user_playlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  desc TEXT CHECK (desc IS NULL OR length(desc) <= 100),
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE playlist_song (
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

CREATE TABLE user_favorite (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  song_id INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0 CHECK (sort >= 0),
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, song_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
);

CREATE TABLE user_play_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  song_id INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  play_count INTEGER NOT NULL DEFAULT 0 CHECK (play_count >= 0),
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP, -- 最后一次播放时间
  UNIQUE (user_id, song_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
);

CREATE TABLE user_playlist_sub (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  playlist_id INTEGER NOT NULL,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, playlist_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (playlist_id) REFERENCES user_playlist(id) ON DELETE CASCADE
);

-- ============ 4. 回灌数据（父表先，子表后）============
INSERT INTO users
  (id, username, password, nickname, avatar_url, finger_id, create_time, last_login_time,
   phone, email, is_admin, vip_level, status, ban_reason, ban_until, token)
  SELECT id,
         NULLIF(TRIM(COALESCE(username, '')), ''),
         password, nickname, avatar_url, finger_id, create_time, last_login_time,
         NULLIF(TRIM(COALESCE(phone, '')), ''),
         NULLIF(TRIM(COALESCE(email, '')), ''),
         CASE WHEN is_admin IN (0, 1) THEN is_admin ELSE 0 END,
         CASE WHEN vip_level BETWEEN 0 AND 9 THEN vip_level ELSE 0 END,
         CASE WHEN status IN ('active', 'banned') THEN status ELSE 'active' END,
         ban_reason, ban_until, token
  FROM users_tmp;

INSERT INTO songs
  (id, title, artist, album, duration, cover_url, genre, release_time, create_time,
   lyric, source_song_id, theme_color, source, play_count)
  SELECT id, title, artist, album,
         CASE WHEN duration > 0 THEN duration ELSE 0 END,
         cover_url, genre, release_time, create_time,
         lyric, COALESCE(source_song_id, ''), theme_color, source,
         CASE WHEN play_count > 0 THEN play_count ELSE 0 END
  FROM songs_tmp;

INSERT INTO user_playlist (id, user_id, name, desc, create_time)
  SELECT id, user_id,
         CASE WHEN TRIM(COALESCE(name, '')) = '' THEN '未命名歌单'
              ELSE SUBSTR(TRIM(name), 1, 30) END,
         SUBSTR(desc, 1, 100),
         create_time
  FROM user_playlist_tmp;

-- 顺序按原 sort 重排成 0..n-1，顺便保证 UNIQUE(playlist_id, sort) 不冲突
INSERT INTO playlist_song (id, playlist_id, song_id, sort, create_time)
  SELECT id, playlist_id, song_id,
         ROW_NUMBER() OVER (PARTITION BY playlist_id ORDER BY sort, id) - 1,
         create_time
  FROM playlist_song_tmp;

INSERT INTO user_favorite (id, user_id, song_id, sort, create_time)
  SELECT id, user_id, song_id,
         CASE WHEN sort > 0 THEN sort ELSE 0 END,
         create_time
  FROM user_favorite_tmp;

INSERT INTO user_play_record (id, user_id, song_id, sort, play_count, create_time)
  SELECT id, user_id, song_id, sort,
         CASE WHEN play_count > 0 THEN play_count ELSE 0 END,
         create_time
  FROM user_play_record_tmp;

INSERT INTO user_playlist_sub (id, user_id, playlist_id, create_time)
  SELECT id, user_id, playlist_id, create_time FROM user_playlist_sub_tmp;

DROP TABLE users_tmp;
DROP TABLE songs_tmp;
DROP TABLE user_playlist_tmp;
DROP TABLE playlist_song_tmp;
DROP TABLE user_favorite_tmp;
DROP TABLE user_play_record_tmp;
DROP TABLE user_playlist_sub_tmp;

-- 手机号 / 邮箱去重：同一号码只保留最早注册的那个账号，其余置空（用户可重新绑定）
UPDATE users SET phone = NULL
WHERE phone IS NOT NULL AND phone <> ''
  AND id NOT IN (SELECT MIN(id) FROM users WHERE phone IS NOT NULL AND phone <> '' GROUP BY phone);
UPDATE users SET email = NULL
WHERE email IS NOT NULL AND email <> ''
  AND id NOT IN (SELECT MIN(id) FROM users WHERE email IS NOT NULL AND email <> '' GROUP BY email);

-- ============ 5. 索引重建 ============
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_finger_id ON users(finger_id);
CREATE INDEX IF NOT EXISTS idx_users_token ON users(token);
-- 手机号 / 邮箱非空时必须唯一：避免再次出现两个账号绑同一手机号
CREATE UNIQUE INDEX IF NOT EXISTS uniq_users_phone ON users(phone) WHERE phone IS NOT NULL AND phone <> '';
CREATE UNIQUE INDEX IF NOT EXISTS uniq_users_email ON users(email) WHERE email IS NOT NULL AND email <> '';

CREATE INDEX IF NOT EXISTS idx_songs_source_song ON songs(source, source_song_id);
CREATE INDEX IF NOT EXISTS idx_songs_source_song_id ON songs(source_song_id);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_songs_source ON songs(source, source_song_id) WHERE source_song_id <> '';
CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist);
CREATE INDEX IF NOT EXISTS idx_songs_play_count ON songs(play_count DESC);

CREATE INDEX IF NOT EXISTS idx_up_user_ctime ON user_playlist(user_id, create_time DESC);
CREATE INDEX IF NOT EXISTS idx_playlist_song_rel ON playlist_song(playlist_id, sort);
CREATE INDEX IF NOT EXISTS idx_playlist_song_song ON playlist_song(song_id);
CREATE INDEX IF NOT EXISTS idx_favorite_song ON user_favorite(song_id);
CREATE INDEX IF NOT EXISTS idx_favorite_user_sort ON user_favorite(user_id, sort);
CREATE INDEX IF NOT EXISTS idx_favorite_user_ctime ON user_favorite(user_id, create_time);
CREATE INDEX IF NOT EXISTS idx_play_record_song ON user_play_record(song_id);
CREATE INDEX IF NOT EXISTS idx_play_record_time ON user_play_record(create_time);
CREATE INDEX IF NOT EXISTS idx_play_record_user_sort ON user_play_record(user_id, sort);
CREATE INDEX IF NOT EXISTS idx_play_record_user_ctime ON user_play_record(user_id, create_time);
CREATE INDEX IF NOT EXISTS idx_playlist_sub_playlist ON user_playlist_sub(playlist_id);
CREATE INDEX IF NOT EXISTS idx_playlist_sub_user ON user_playlist_sub(user_id);
