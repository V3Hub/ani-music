-- 2026-12-15 合并收藏与播放历史为 user_song_state（保留全部数据）
-- 设计：一条 (user_id, song_id) 记录同时保存收藏状态与播放统计；超限淘汰只清标记不删行，
--       播放次数不再随"最近播放"淘汰而丢失。
-- 兼容：user_favorite / user_play_record 改为只读视图，历史查询代码（热度、统计、偏好）无需改动；
--       写入路径统一改到 user_song_state。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261215-merge-user-song-state.sql

CREATE TABLE user_song_state (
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

-- 回灌：先收藏，再播放（同一首歌合并成一行）
INSERT INTO user_song_state (user_id, song_id, favorite, favorite_sort, favorite_time)
  SELECT user_id, song_id, 1, COALESCE(sort, 0), create_time FROM user_favorite;

INSERT INTO user_song_state (user_id, song_id, play_count, play_sort, last_play_time)
  SELECT user_id, song_id, COALESCE(play_count, 0), COALESCE(sort, 0), create_time FROM user_play_record
  WHERE 1
  ON CONFLICT(user_id, song_id) DO UPDATE SET
    play_count = excluded.play_count,
    play_sort = excluded.play_sort,
    last_play_time = excluded.last_play_time;

DROP TABLE user_favorite;
DROP TABLE user_play_record;

-- 只读视图：列名与原表一致，历史查询（热度统计、后台看板、偏好计算）保持可用
CREATE VIEW user_favorite AS
  SELECT favorite_sort + 1 AS id,
         user_id,
         song_id,
         favorite_sort AS sort,
         favorite_time AS create_time
  FROM user_song_state
  WHERE favorite = 1;

CREATE VIEW user_play_record AS
  SELECT play_sort + 1 AS id,
         user_id,
         song_id,
         play_sort AS sort,
         play_count,
         last_play_time AS create_time
  FROM user_song_state
  WHERE play_sort > 0;

CREATE INDEX idx_uss_user_fav ON user_song_state(user_id, favorite, favorite_sort);
CREATE INDEX idx_uss_user_play ON user_song_state(user_id, play_sort);
CREATE INDEX idx_uss_song ON user_song_state(song_id);
