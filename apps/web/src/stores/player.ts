import type { PlayMode, PlaylistItem, Song } from '@/types/music'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

/** 当前播放队列的来源：听歌模式的最热歌曲、某个歌单，或搜索等临时列表 */
export type QueueSource
  = | { type: 'mode', mode: string }
    | { type: 'playlist', playlist: PlaylistItem }
    | { type: 'list', label: string }

export const usePlayerStore = defineStore('player', () => {
  // ------- state -------
  const playList = ref<Song[]>([])
  const currentIndex = ref(-1)
  const isPlaying = ref(false)
  const currentTime = ref(0)
  const duration = ref(0)
  const volume = ref(0.8)
  const playMode = ref<PlayMode>('list')
  /** 已缓冲时长（秒） */
  const buffered = ref(0)
  /** 是否已可播放：canplay 后为 true，切歌/等待/出错时为 false；同时决定进度条能否拖动 */
  const canplay = ref(false)
  /** 当前队列来源：用于听歌模式选中态与歌单波纹提示 */
  const queueSource = ref<QueueSource | null>(null)

  // ------- computed -------
  const currentSong = computed<Song | null>(() => {
    if (currentIndex.value < 0 || currentIndex.value >= playList.value.length)
      return null
    return playList.value[currentIndex.value]
  })

  const progress = computed(() => {
    if (duration.value === 0)
      return 0
    return (currentTime.value / duration.value) * 100
  })

  /** 缓冲进度百分比 */
  const bufferedPercent = computed(() => {
    if (duration.value === 0)
      return 0
    return Math.min(100, (buffered.value / duration.value) * 100)
  })

  // ------- actions（由 player service 调用以保持单一入口） -------
  function setPlayList(list: Song[], startIndex = 0) {
    playList.value = list
    currentIndex.value = startIndex
  }

  function setCurrentIndex(index: number) {
    if (index >= 0 && index < playList.value.length) {
      currentIndex.value = index
    }
  }

  /** 追加歌曲到队尾（按 id 去重），用于听歌模式提前补充下一批 */
  function appendSongs(list: Song[]) {
    const exist = new Set(playList.value.map(item => item.id))
    const extra = list.filter(item => !exist.has(item.id))
    if (extra.length)
      playList.value = [...playList.value, ...extra]
  }

  function setPlaying(value: boolean) {
    isPlaying.value = value
  }

  function setCurrentTime(t: number) {
    currentTime.value = t
  }

  function setDuration(d: number) {
    duration.value = d
  }

  function setVolume(v: number) {
    volume.value = Math.max(0, Math.min(1, v))
  }

  function setPlayMode(mode: PlayMode) {
    playMode.value = mode
  }

  function setBuffered(seconds: number) {
    buffered.value = seconds
  }

  function setCanplay(value: boolean) {
    canplay.value = value
  }

  function setQueueSource(source: QueueSource | null) {
    queueSource.value = source
  }

  function nextIndex(): number {
    if (playList.value.length === 0)
      return -1
    const next = currentIndex.value + 1
    return next >= playList.value.length
      ? 0
      : next
  }

  function prevIndex(): number {
    if (playList.value.length === 0)
      return -1
    const prev = currentIndex.value - 1
    return prev < 0
      ? playList.value.length - 1
      : prev
  }

  /** 把指定歌曲移到队列末尾（播放失败降序用），当前索引同步指向该歌曲 */
  function moveSongToEnd(songId: Song['id']) {
    const target = playList.value.find(item => item.id === songId)
    if (!target)
      return
    playList.value = [...playList.value.filter(item => item.id !== songId), target]
    currentIndex.value = playList.value.length - 1
  }

  /** 调整队列顺序：移动后保持当前播放歌曲与索引一致 */
  function moveSong(from: number, to: number) {
    const len = playList.value.length
    if (from === to || from < 0 || to < 0 || from >= len || to >= len)
      return
    const currentId = currentSong.value?.id
    const next = [...playList.value]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    playList.value = next
    if (currentId !== undefined) {
      const index = next.findIndex(item => item.id === currentId)
      if (index >= 0)
        currentIndex.value = index
    }
  }

  return {
    // state
    playList,
    currentIndex,
    isPlaying,
    currentTime,
    duration,
    volume,
    playMode,
    buffered,
    canplay,
    queueSource,
    // computed
    currentSong,
    progress,
    bufferedPercent,
    // actions
    setPlayList,
    setCurrentIndex,
    appendSongs,
    setPlaying,
    setCurrentTime,
    setDuration,
    setVolume,
    setPlayMode,
    setBuffered,
    setCanplay,
    setQueueSource,
    nextIndex,
    prevIndex,
    moveSongToEnd,
    moveSong,
  }
})
