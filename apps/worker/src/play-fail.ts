import { jsonResp } from './http'
import { decodeId, ID_KIND } from './id'
import { invalidateSourceCache } from './source'

/**
 * 播放失败自动熔断
 *
 * 前端 audio 播放失败时上报歌曲 id，这里按播放源统计：
 * 短时间内同一源有多首「不同歌曲」失败，说明该源整体不可用，自动禁用该播放源。
 * 同一首歌在窗口内只记一条，避免重复上报把阈值刷满。
 */
const FAIL_WINDOW_MINUTES = 5
const FAIL_SONG_THRESHOLD = 3
/** 失败记录保留时长，超出后清理 */
const FAIL_RECORD_KEEP_DAYS = 1

/** 播放失败上报 POST /api/song/play-fail { id } —— 需要登录（由入口统一校验 token） */
export async function handleReportPlayFail(request, env) {
  const body = await request.json().catch(() => ({}))
  const songId = decodeId(ID_KIND.song, body.id)
  if (!songId)
    return jsonResp({ code: 400, msg: '参数错误' })

  const song = await env.DB.prepare('SELECT source FROM songs WHERE id = ?').bind(songId).first()
  const source = String(song?.source || '')
  if (!source)
    return jsonResp({ code: 200, msg: '已忽略' })

  // 统计表未建时静默忽略，不影响播放主流程
  try {
    const dup = await env.DB.prepare(
      `SELECT id FROM song_source_fail
       WHERE source = ? AND song_id = ? AND create_time >= DATETIME('now', '-${FAIL_WINDOW_MINUTES} minute')
       LIMIT 1`,
    ).bind(source, songId).first()
    if (!dup?.id) {
      await env.DB.prepare(
        `INSERT INTO song_source_fail (source, song_id, create_time)
         VALUES (?, ?, DATETIME('now'))`,
      ).bind(source, songId).run()
    }

    // 顺带清理过期记录，避免表无限增长
    await env.DB.prepare(
      `DELETE FROM song_source_fail WHERE create_time < DATETIME('now', '-${FAIL_RECORD_KEEP_DAYS} day')`,
    ).run()

    const countRow = await env.DB.prepare(
      `SELECT COUNT(DISTINCT song_id) AS count FROM song_source_fail
       WHERE source = ? AND create_time >= DATETIME('now', '-${FAIL_WINDOW_MINUTES} minute')`,
    ).bind(source).first()
    const failSongs = Number(countRow?.count) || 0
    if (failSongs < FAIL_SONG_THRESHOLD)
      return jsonResp({ code: 200, data: { disabled: false, failSongs } })

    // 达到阈值：自动禁用该播放源（标记为 2，探测恢复后由 /api/status 自动重新启用）
    const result = await env.DB.prepare(
      'UPDATE song_sources SET enabled = 2 WHERE source = ? AND enabled = 1',
    ).bind(source).run()
    if (result.meta.changes) {
      invalidateSourceCache()
      console.error('[play-fail] 播放失败达到阈值，自动禁用播放源', { source, failSongs })
    }
    return jsonResp({ code: 200, data: { disabled: !!result.meta.changes, failSongs } })
  } catch (err) {
    console.error('[play-fail] 统计失败', err)
    return jsonResp({ code: 200, msg: '已忽略' })
  }
}
