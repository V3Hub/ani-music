-- 2026-12-25 normalize-cover-url
-- 线上大量历史歌曲封面仍是 http:// 或协议相对 //，在 HTTPS 页面会被浏览器按混合内容拦截/升级失败，
-- 导致封面偶尔加载不出来。统一升级为 https://（上游 NetEase / QQ 等 CDN 均支持 https）。
-- 用法：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261225-normalize-cover-url.sql

UPDATE songs
SET cover_url = 'https:' || cover_url
WHERE cover_url LIKE '//%';

UPDATE songs
SET cover_url = 'https://' || substr(cover_url, 8)
WHERE cover_url LIKE 'http://%';
