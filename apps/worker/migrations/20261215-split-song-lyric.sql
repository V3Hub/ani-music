-- 2026-12-15 歌词拆表：songs.lyric → song_lyric（1:1）
-- 目的：歌曲列表 / 详情查询不再携带大字段，行体与响应体积都变小。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261215-split-song-lyric.sql

CREATE TABLE song_lyric (
  song_id INTEGER PRIMARY KEY,
  lyric TEXT NOT NULL,
  updated_at DATETIME DEFAULT (DATETIME('now')),
  FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
);

INSERT INTO song_lyric (song_id, lyric)
  SELECT id, lyric FROM songs WHERE lyric IS NOT NULL AND TRIM(lyric) <> '';
