-- 2026-12-21 歌词去重：song_lyric 由 song_id 1:1 改为按 (artist, title) 唯一存储
-- 背景：同一首歌（同名同歌手）跨播放源会重复入库多次，歌词内容相同却各存一份；
--       改为按 (歌手, 歌名) 唯一，忽略播放源差异，同名同歌手直接复用同一份歌词。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261221-lyric-by-artist-title.sql

CREATE TABLE song_lyric_new (
  artist TEXT NOT NULL,
  title TEXT NOT NULL,
  lyric TEXT NOT NULL,
  updated_at DATETIME DEFAULT (DATETIME('now')),
  PRIMARY KEY (artist, title)
);

-- 旧数据迁移：同名同歌手保留最早入库那条的歌词，其余丢弃
INSERT INTO song_lyric_new (artist, title, lyric, updated_at)
SELECT s.artist, s.title, l.lyric, l.updated_at
FROM song_lyric l
JOIN songs s ON s.id = l.song_id
WHERE TRIM(s.artist) <> '' AND TRIM(s.title) <> ''
  AND l.song_id = (
    SELECT MIN(l2.song_id)
    FROM song_lyric l2
    JOIN songs s2 ON s2.id = l2.song_id
    WHERE s2.artist = s.artist AND s2.title = s.title
  );

DROP TABLE song_lyric;
ALTER TABLE song_lyric_new RENAME TO song_lyric;
