-- 2026-12-21 歌手/歌名标准化：统一 trim artist/title，修复历史数据前后空格导致的歌词匹配失败
-- 背景：历史入库（网易云歌单导入、早期入库）未对 artist/title 做 trim，与 trim 后入库的数据
--       在 song_lyric 按 (artist, title) 匹配时不一致，导致 api/song/lyric 查不到歌词。
-- 依赖：需在 20261221-lyric-by-artist-title.sql 之后执行（操作的是重建后的 song_lyric）。
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261221-trim-artist-title.sql

-- 1) songs 表：无唯一约束，直接 trim 即可
UPDATE songs
SET artist = TRIM(artist),
    title = TRIM(title)
WHERE TRIM(artist) <> artist OR TRIM(title) <> title;

-- 2) song_lyric 表：trim 后可能撞 (artist, title) 主键，需重建并去重（保留最早一条）
CREATE TABLE song_lyric_new (
  artist TEXT NOT NULL,
  title TEXT NOT NULL,
  lyric TEXT NOT NULL,
  updated_at DATETIME DEFAULT (DATETIME('now')),
  PRIMARY KEY (artist, title)
);

INSERT INTO song_lyric_new (artist, title, lyric, updated_at)
SELECT TRIM(l.artist), TRIM(l.title), l.lyric, l.updated_at
FROM song_lyric l
WHERE TRIM(l.artist) <> '' AND TRIM(l.title) <> ''
  AND l.rowid = (
    SELECT MIN(l2.rowid)
    FROM song_lyric l2
    WHERE TRIM(l2.artist) = TRIM(l.artist)
      AND TRIM(l2.title) = TRIM(l.title)
  );

DROP TABLE song_lyric;
ALTER TABLE song_lyric_new RENAME TO song_lyric;
