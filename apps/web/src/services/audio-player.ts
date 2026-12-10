import type { Song } from '@/types/music'
/**
 * 播放器服务层 —— 单一事实来源
 *
 * 设计要点（见项目经验）：
 *  - 全局唯一 HTMLAudioElement 实例，禁止组件自行 new
 *  - 所有播放意图仅通过 play / pause / seek / next / prev 等方法触发
 *  - 进度、时长、播放状态由 audio 事件驱动，避免定时器漂移
 *  - 组件只与 Pinia store 响应式引用绑定，不直接操作 audio
 */
import { addSongToPlayRecord, getRecommendList, reportPlayFail } from '@/api/music'
import { reportSongDuration } from '@/services/song-meta-reporter'
import { usePlayerStore } from '@/stores/player'
import { useUserStore } from '@/stores/user'
import { watch } from 'vue'

/**
 * 双 audio 元素无缝轮播：
 * iOS 在「一首播完 → 下一首尚未开始」的空隙里会挂起页面，导致后台自动切歌失败。
 * 这里用备用元素提前预载下一首，并在当前歌结束前直接接力播放，
 * 让音频永不中断，锁屏后也能连续播下去。
 */
function createAudioElement() {
  const el = new Audio()
  el.preload = 'auto'
  return el
}
let audio = createAudioElement()
let standby = createAudioElement()
/** 正在执行无缝交接，避免 timeupdate 重复触发 */
let handoffInProgress = false

let bound = false
/** 连续播放失败的歌曲数，整轮都失败时停止自动切歌，避免死循环 */
let failedCount = 0
/** 用户是否发起过播放：未发起时加载失败不自动切歌，避免一进页面就狂跳 */
let playRequested = false

/** 播放器 store：在 initPlayerService() 中一次性赋值，之后全局直接使用 */
let playerStore!: ReturnType<typeof usePlayerStore>
/** 上次向锁屏同步进度的播放位置（秒），用于节流 */
let lastPositionSyncAt = 0
/**
 * 统一成绝对地址再比较：后端下发的是相对路径（/api/song/stream/xxx），
 * 而 audio.src 读回是绝对 URL，直接比较会永远不相等，导致每次切歌都重置音频源。
 */
function toAbsoluteUrl(url?: string) {
  if (!url)
    return ''
  try {
    return new URL(url, window.location.href).href
  } catch {
    return url
  }
}

/**
 * iOS 16.4+ 音频会话类型：默认 auto 在 PWA（描述文件/添加到主屏幕）锁屏、
 * 进入后台后会被系统中断，表现为当前歌播完不再自动下一首；
 * 设为 playback 让媒体会话在锁屏后继续存活。
 */
function ensurePlaybackAudioSession() {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
  if (!session)
    return
  try {
    if (session.type !== 'playback')
      session.type = 'playback'
  } catch {}
}

/** 本次会话已上报过播放失败的歌曲：同一首歌只报一次，避免刷屏 */
const reportedFailSongIds = new Set<string>()

/** 后台 play() 被系统拒绝或挂起时置位，回到前台自动续播 */
let pendingResume = false

/** 当前应播放的下一首（单曲循环 / 无下一首时返回 null） */
function nextSongInfo() {
  if (playerStore.playMode === 'loop')
    return null
  const idx = playerStore.nextIndex()
  if (idx < 0)
    return null
  const song = playerStore.playList[idx]
  const url = toAbsoluteUrl(song?.url)
  if (!song || !url)
    return null
  return { index: idx, song, url }
}

/** 用备用元素预缓冲下一首：切歌时可直接出声，不必回到前台再走网络 */
function maybePreloadNext() {
  const next = nextSongInfo()
  if (!next || standby.src === next.url)
    return
  try {
    standby.src = next.url
  } catch {}
}

/**
 * 无缝交接：当前歌剩不到 1 秒时，直接用已缓冲好的备用元素接力播放。
 * 此时页面仍有音频在播放（不会被系统挂起），play() 能成功；
 * 接力成功后才暂停旧元素，避免出现「静默间隙」被 iOS 冻结。
 */
async function handoffToNext() {
  if (handoffInProgress)
    return
  const next = nextSongInfo()
  if (!next || standby.src !== next.url || standby.readyState < 2)
    return
  handoffInProgress = true
  const previous = audio
  const previousIndex = playerStore.currentIndex
  audio = standby
  standby = previous
  audio.volume = playerStore.volume
  // 先切索引再播放：play 事件里的播放历史 / 锁屏信息才能取到正确的下一首
  playerStore.setCurrentIndex(next.index)
  // 备用元素是在「非活动」状态下预载的，其 loadedmetadata / canplay 事件都被忽略了，
  // 交接时必须手动把时长、进度、可播与缓冲状态同步给 store，否则进度条会沿用上一首的数据
  playerStore.setDuration(audio.duration || 0)
  playerStore.setCurrentTime(0)
  playerStore.setCanplay(audio.readyState >= 2)
  syncBuffered()
  lastPositionSyncAt = 0
  try {
    // 先停旧元素、再启动新元素：iOS 的 Now Playing 以「最后一次媒体事件」为准。
    // 若先 play 后 pause，系统会把锁屏状态定格为暂停、进度条继续绑定旧元素。
    previous.pause()
    await audio.play()
    updateMediaPositionState()
    syncMediaPlaybackState()
    // 重建一次元数据，强制系统刷新锁屏歌名 / 时长 / 进度
    updateMediaMetadata(playerStore.currentSong)
    reportSongDuration(playerStore.currentSong, audio.duration)
    // 系统更新锁屏状态有延迟，稍后再纠正一次
    window.setTimeout(() => {
      if (playerStore.isPlaying)
        syncMediaPlaybackState()
    }, 300)
  } catch {
    // 接力失败：回滚索引与元素，恢复旧元素播放，交给 ended 的常规切歌逻辑兜底
    playerStore.setCurrentIndex(previousIndex)
    playerStore.setDuration(previous.duration || 0)
    playerStore.setCurrentTime(previous.currentTime || 0)
    const failed = audio
    audio = previous
    standby = failed
    try {
      failed.pause()
      failed.removeAttribute('src')
      failed.load()
    } catch {}
    void previous.play().catch(() => {})
  } finally {
    handoffInProgress = false
  }
}

/**
 * 系统媒体控制（锁屏 / 通知栏 / 蓝牙耳机）
 * 接管播放暂停、上一首下一首，并同步歌曲信息与播放状态
 */
function setupMediaSession() {
  if (!('mediaSession' in navigator))
    return
  const session = navigator.mediaSession
  try {
    session.setActionHandler('play', () => {
      void playCurrent()
    })
    session.setActionHandler('pause', () => pause())
    session.setActionHandler('previoustrack', () => {
      void prev()
    })
    session.setActionHandler('nexttrack', () => {
      void next()
    })
    session.setActionHandler('stop', () => pause())
    // iOS 锁屏对网页音频固定显示「后退/前进 N 秒」，网页无法改成切歌按钮；
    // 这里保证这些按钮和进度条真实可用，切歌在控制中心 / 耳机按键上生效
    session.setActionHandler('seekbackward', (details) => {
      seek(audio.currentTime - (details.seekOffset || 10))
    })
    session.setActionHandler('seekforward', (details) => {
      seek(audio.currentTime + (details.seekOffset || 10))
    })
    session.setActionHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number')
        seek(details.seekTime)
    })
  } catch {
    // 部分浏览器不支持个别动作，忽略即可
  }
}

/** 更新锁屏 / 通知栏展示的歌名、歌手与封面 */
function updateMediaMetadata(song: Song | null | undefined) {
  if (!('mediaSession' in navigator))
    return
  if (!song || typeof MediaMetadata === 'undefined') {
    navigator.mediaSession.metadata = null
    return
  }
  let pic = ''
  if (song.pic) {
    try {
      pic = new URL(song.pic, window.location.origin).href
    } catch {
      pic = song.pic
    }
  }
  // 同一张图声明多个尺寸，系统会挑选合适的展示（iOS 锁屏要求较大尺寸）
  const artwork = pic
    ? ['96x96', '192x192', '384x384', '512x512'].map(sizes => ({ src: pic, sizes }))
    : []
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: song.title || '未知歌曲',
      artist: song.singer || '未知歌手',
      album: song.album || '',
      artwork,
    })
  } catch {}
}

/** 同步播放状态，让锁屏按钮与系统媒体面板保持正确 */
function syncMediaPlaybackState() {
  if (!('mediaSession' in navigator))
    return
  navigator.mediaSession.playbackState = playerStore.isPlaying ? 'playing' : 'paused'
  updateMediaPositionState()
}

/** 同步播放进度，驱动锁屏进度条 */
function updateMediaPositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState)
    return
  if (!(audio.duration > 0) || !Number.isFinite(audio.duration))
    return
  try {
    navigator.mediaSession.setPositionState({
      duration: audio.duration,
      position: Math.min(audio.currentTime, audio.duration),
      playbackRate: audio.playbackRate || 1,
    })
  } catch {}
}

function reportPlayFailOnce(songId: number | string) {
  // 上报接口需要登录，未登录直接跳过，避免触发 401 重登流程
  if (!useUserStore().isLoggedIn)
    return
  const key = String(songId)
  if (reportedFailSongIds.has(key))
    return
  reportedFailSongIds.add(key)
  void reportPlayFail(songId)
}

/**
 * 绑定媒体事件：两个 audio 元素都绑，但只有当前活动元素（audio 变量指向的那个）
 * 才允许更新 store；备用元素只负责静默预缓冲。
 */
function bindAudio(el: HTMLAudioElement) {
  const isActive = () => el === audio

  // 已拿到音频元数据：写入总时长（进度条最大值），并同步一次缓冲进度
  el.addEventListener('loadedmetadata', () => {
    if (!isActive())
      return
    playerStore.setDuration(audio.duration || 0)
    syncBuffered()
    updateMediaPositionState()
    // 库里没有总时长的歌曲，把客户端拿到的真实时长回报后端
    reportSongDuration(playerStore.currentSong, audio.duration)
  })

  // 浏览器下载/缓冲有进展：刷新已缓冲秒数，用于进度条的浅色缓冲段
  el.addEventListener('progress', () => {
    if (isActive())
      syncBuffered()
  })

  // 当前帧已可播放：解锁进度条拖动（canplay=true）
  el.addEventListener('canplay', () => {
    if (isActive())
      playerStore.setCanplay(true)
  })

  // 拖动进度：活动元素被拖动后立刻回写 store（不依赖 timeupdate 的下一次触发）
  el.addEventListener('seeked', () => {
    if (isActive()) {
      playerStore.setCurrentTime(el.currentTime)
      updateMediaPositionState()
      syncMediaPlaybackState()
      return
    }
    // 双元素方案下，系统（锁屏进度条）可能拖动的是非活动的旧元素，
    // 这里把位置镜像到真正在播放的元素，保证声音与播放界面都跟着跳转
    if (handoffInProgress || !playerStore.currentSong || audio.readyState < 1)
      return
    if (Math.abs(el.currentTime - audio.currentTime) < 1.5)
      return
    seek(el.currentTime)
  })

  // 播放中约每秒触发 4 次：同步播放进度，驱动进度条与歌词高亮滚动
  el.addEventListener('timeupdate', () => {
    if (!isActive())
      return
    playerStore.setCurrentTime(audio.currentTime)
    // 锁屏进度条每秒同步一次即可，避免频繁调用 setPositionState
    if (Math.abs(audio.currentTime - lastPositionSyncAt) >= 1) {
      lastPositionSyncAt = audio.currentTime
      updateMediaPositionState()
    }
    // 双元素交接后系统可能把会话状态标成 paused，导致锁屏进度条停走，这里持续纠正
    if ('mediaSession' in navigator && playerStore.isPlaying && navigator.mediaSession.playbackState !== 'playing')
      navigator.mediaSession.playbackState = 'playing'
    // 接近结尾：用预载好的备用元素无缝接力，避免中途静默被系统冻结
    if (audio.duration > 0 && audio.duration - audio.currentTime <= 0.6)
      void handoffToNext()
    // 平时持续把下一首缓冲好
    maybePreloadNext()
  })

  // 开始播放（含恢复播放）：置为播放态，切换按钮图标与唱片动画
  el.addEventListener('play', () => {
    if (!isActive())
      return
    ensurePlaybackAudioSession()
    playerStore.setPlaying(true)
    recordPlayHistory()
    syncMediaPlaybackState()
  })

  // 暂停（含切歌、锁屏暂停）：置为暂停态
  el.addEventListener('pause', () => {
    if (!isActive())
      return
    playerStore.setPlaying(false)
    syncMediaPlaybackState()
  })

  // 当前歌曲自然播放结束：单曲循环则重播，否则按模式切下一首
  // （无缝接力未成功时的兜底路径）
  el.addEventListener('ended', () => {
    if (!isActive())
      return
    playerStore.setPlaying(false)
    handleEnded()
  })

  // 播放中被缓冲卡住（readyState 掉档）：暂时禁止拖动，等 canplay 恢复
  el.addEventListener('waiting', () => {
    if (isActive())
      playerStore.setCanplay(false)
  })

  // 真正出声、缓冲跟上：解除等待态、清零连续失败计数
  el.addEventListener('playing', () => {
    if (!isActive())
      return
    playerStore.setCanplay(true)
    failedCount = 0
  })

  // 加载/解码失败（404、格式不支持、网络中断）：复位播放与拖动状态
  // 仅在用户已发起播放时自动切下一首，否则保持当前歌曲不动
  el.addEventListener('error', () => {
    if (!isActive())
      return
    playerStore.setPlaying(false)
    playerStore.setCanplay(false)
    console.warn('[player] audio error', playerStore.currentSong?.url, audio.error)
    if (playRequested) {
      const song = playerStore.currentSong
      if (song)
        reportPlayFailOnce(song.id)
      autoNextOnError()
    }
  })

  // 设置新 src 开始加载：缓冲进度归零、锁定拖动，直到新歌 canplay
  el.addEventListener('loadstart', () => {
    if (!isActive())
      return
    playerStore.setBuffered(0)
    playerStore.setCanplay(false)
    lastPositionSyncAt = 0
  })
}

function bindEvents() {
  if (bound)
    return
  bound = true
  bindAudio(audio)
  bindAudio(standby)
}

/** 已写入播放历史的歌曲 id，避免同一首暂停/恢复时重复上报 */
let lastRecordedSongId: number | string | null = null

/** 各听歌模式本次会话已播放过的歌曲：一轮 30 首放完后换新批次时排除，避免重复 */
const modePlayedIds = new Map<string, Set<string>>()
/** 正在换批次：避免 ended 连续触发导致并发请求 */
let switchingBatch = false

/** 记录听歌模式下已播放的歌曲（切歌与手动选歌都会走到这里） */
function recordModePlayed(songId: number | string) {
  const source = playerStore.queueSource
  if (source?.type !== 'mode')
    return
  const played = modePlayedIds.get(source.mode) || new Set<string>()
  played.add(String(songId))
  modePlayedIds.set(source.mode, played)
}

/** 写入播放历史：真正开始播放时上报一次，失败静默并允许下次重试 */
function recordPlayHistory() {
  const song = playerStore.currentSong
  if (!song)
    return
  recordModePlayed(song.id)
  if (song.id === lastRecordedSongId)
    return
  lastRecordedSongId = song.id
  addSongToPlayRecord(song.id).catch(() => {
    lastRecordedSongId = null
  })
}

/** 同步已缓冲时长；readyState 足够时直接放开拖动 */
function syncBuffered() {
  const ranges = audio.buffered
  playerStore.setBuffered(ranges.length ? ranges.end(ranges.length - 1) : 0)
  if (audio.readyState >= audio.HAVE_CURRENT_DATA)
    playerStore.setCanplay(true)
}

function handleEnded() {
  if (playerStore.playMode === 'loop') {
    // 单曲循环
    audio.currentTime = 0
    audio.play().catch(() => {})
    return
  }

  // 听歌模式：30 首放完自动换一批新的最热歌曲继续，而不是从头循环
  const source = playerStore.queueSource
  if (source?.type === 'mode' && playerStore.currentIndex >= playerStore.playList.length - 1) {
    loadNextModeBatch(source.mode)
    return
  }

  // 列表顺序/随机：切到下一首
  const next = playerStore.nextIndex()
  if (next >= 0) {
    playerStore.setCurrentIndex(next)
    playCurrent().catch(() => {})
  }
}

/**
 * 一轮听歌模式播完：按当前模式重新拉取 30 首，排除本模式已播放过的歌曲；
 * 候选太少时清空本模式播放记录，重新开始一轮，避免无歌可放
 */
async function loadNextModeBatch(mode: string) {
  if (switchingBatch)
    return
  switchingBatch = true
  const played = modePlayedIds.get(mode) || new Set<string>()
  try {
    let songs = await getRecommendList(mode, [...played])
    if (songs.length < 5 && played.size) {
      played.clear()
      songs = await getRecommendList(mode)
    }
    if (!songs.length)
      return
    // 新批次从第一首开始播放，队列来源保持当前听歌模式
    await play(songs[0], songs)
  } finally {
    switchingBatch = false
  }
}

/** 当前歌曲播放失败时：把它调到列表最后，并自动播放原位置的下一首 */
async function autoNextOnError() {
  const total = playerStore.playList.length
  if (total === 0)
    return

  failedCount += 1
  if (failedCount >= total) {
    failedCount = 0
    console.warn('[player] 所有歌曲均播放失败，停止自动切歌')
    return
  }

  const failedSong = playerStore.currentSong
  const nextIdx = playerStore.nextIndex()
  if (!failedSong || nextIdx < 0)
    return

  // 先记下下一首的 id：失败歌曲移到末尾后，索引会整体变化
  const nextSongId = playerStore.playList[nextIdx]?.id
  playerStore.moveSongToEnd(failedSong.id)
  const targetIdx = playerStore.playList.findIndex(item => item.id === nextSongId)
  if (targetIdx >= 0)
    playerStore.setCurrentIndex(targetIdx)
  playCurrent().catch(() => {})
}

// 确保事件只绑定一次（在应用启动时调用，必须早于其它导出方法）
export function initPlayerService() {
  playerStore = usePlayerStore()
  bindEvents()
  setupMediaSession()
  ensurePlaybackAudioSession()
  audio.volume = playerStore.volume
  standby.volume = playerStore.volume

  // 回到前台时校正状态：后台被系统中断导致实际已暂停，但 store 仍认为在播放，尝试恢复
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible')
      return
    const shouldResume = pendingResume || (playerStore.isPlaying && audio.paused)
    if (!shouldResume || !playerStore.currentSong)
      return
    pendingResume = false
    ensurePlaybackAudioSession()
    void playCurrent()
  })

  // 当前歌曲变化（含 setPlayList 设好歌单）后立即加载 src 预缓冲，不播放
  watch(() => playerStore.currentSong?.url, (url) => {
    loadSource(url)
  }, { immediate: true })

  // 同步锁屏 / 通知栏展示的歌曲信息（歌名、歌手、封面）
  watch(() => playerStore.currentSong, (song) => {
    updateMediaMetadata(song)
  }, { immediate: true })
}

/** 为指定地址预加载音频资源：只缓冲，不触发播放 */
function loadSource(url?: string) {
  const absolute = toAbsoluteUrl(url)
  if (!absolute || audio.src === absolute)
    return
  playerStore.setCanplay(false)
  playerStore.setBuffered(0)
  audio.src = absolute
  audio.load()
}

/** 设置音量 */
export function setVolume(v: number) {
  playerStore.setVolume(v)
  audio.volume = v
}

/** 播放指定歌曲（加入/替换歌单并播放） */
export async function play(song: Song, list?: Song[]) {
  if (list) {
    const idx = list.findIndex(s => s.id === song.id)
    playerStore.setPlayList(list, idx >= 0
      ? idx
      : 0)
  } else {
    // 如果当前歌单里已经有这首歌，直接定位
    const idx = playerStore.playList.findIndex(s => s.id === song.id)
    if (idx >= 0) {
      playerStore.setCurrentIndex(idx)
    } else {
      playerStore.setPlayList([song], 0)
    }
  }
  await playCurrent()
}

/** 按索引播放当前歌单 */
export async function playByIndex(index: number) {
  playerStore.setCurrentIndex(index)
  await playCurrent()
}

/** 播放当前 store 中 currentSong */
let unavailableSkipCount = 0
async function playCurrent() {
  const song = playerStore.currentSong
  if (!song)
    return

  // 播放源已停用的歌曲不发起播放，顺序跳到下一首（跳过整轮后停止，避免死循环）
  if (song.unavailable) {
    if (unavailableSkipCount >= playerStore.playList.length) {
      unavailableSkipCount = 0
      playerStore.setPlaying(false)
      return
    }
    const nextIdx = playerStore.nextIndex()
    if (nextIdx < 0)
      return
    unavailableSkipCount += 1
    playerStore.setCurrentIndex(nextIdx)
    return playCurrent()
  }
  unavailableSkipCount = 0

  // 记录播放意图：此后加载失败才允许自动切歌
  playRequested = true
  ensurePlaybackAudioSession()

  const absolute = toAbsoluteUrl(song.url)
  if (audio.src !== absolute) {
    playerStore.setCanplay(false)
    audio.src = absolute
  }

  try {
    await audio.play()
  } catch (err) {
    console.warn('[player] play failed', err)
    // 后台（锁屏）被系统拒绝时先不判死，回到前台再自动续播
    if (document.visibilityState === 'hidden')
      pendingResume = true
    else
      playerStore.setPlaying(false)
  }
}

/** 暂停 */
export function pause() {
  audio.pause()
}

/** 切换播放/暂停 */
export async function toggle() {
  if (!playerStore.currentSong)
    return
  if (playerStore.isPlaying) {
    pause()
  } else {
    await playCurrent()
  }
}

/** 上一首 */
export async function prev() {
  const idx = playerStore.prevIndex()
  if (idx >= 0) {
    playerStore.setCurrentIndex(idx)
    await playCurrent()
  }
}

/** 下一首 */
export async function next() {
  const idx = playerStore.nextIndex()
  if (idx >= 0) {
    playerStore.setCurrentIndex(idx)
    await playCurrent()
  }
}

/** 跳转进度（秒） */
export function seek(seconds: number) {
  if (!playerStore.currentSong)
    return
  audio.currentTime = Math.max(0, Math.min(seconds, audio.duration || seconds))
  playerStore.setCurrentTime(audio.currentTime)
  updateMediaPositionState()
  // 系统拖动进度后偶尔会把会话标记为暂停，这里顺手纠正
  syncMediaPlaybackState()
}

/** 按百分比跳转 (0-100) */
export function seekByPercent(percent: number) {
  if (!playerStore.duration)
    return
  seek((percent / 100) * playerStore.duration)
}

/** 销毁（SSR/卸载场景） */
export function dispose() {
  playRequested = false
  for (const el of [audio, standby]) {
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
}
