-- 2026-12-16 接口调用统计（按北京自然日、路径与方法聚合，不存用户与请求参数）
-- 执行：wrangler d1 execute music-core-db --remote --file apps/worker/migrations/20261216-api-request-stat.sql

CREATE TABLE IF NOT EXISTS api_request_stat (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  method TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0 CHECK (calls >= 0),
  errors INTEGER NOT NULL DEFAULT 0 CHECK (errors >= 0),
  total_ms INTEGER NOT NULL DEFAULT 0 CHECK (total_ms >= 0),
  max_ms INTEGER NOT NULL DEFAULT 0 CHECK (max_ms >= 0),
  PRIMARY KEY (day, path, method)
);

CREATE INDEX IF NOT EXISTS idx_api_request_stat_day ON api_request_stat(day);
