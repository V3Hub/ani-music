/**
 * 歌曲搜索 —— 搜索弹窗、结果列表与加入播放队列
 */
import type { Song } from '@/types/music'
import { addSearchSong, getHotKeywords, searchSongs } from '@/api/music'
import { getPlaybackSource } from '@/composables/player/usePlaybackSource'
import { playByIndex } from '@/services/audio-player'
import { usePlayerStore } from '@/stores/player'
import { showToast } from 'vant'
import type { Ref } from 'vue'
import { reactive, ref, watch } from 'vue'

/** 搜索列表：整个会话内共用，点击搜索结果持续往这里追加 */
const searchList = ref<Song[]>([])
/** 搜索项 id → 后端注册后的真实歌曲，避免重复调用 /api/song/add */
const resolvedSongs = new Map<string | number, Song>()
/** 搜索项 id → 正在进行的注册请求，避免并发重复注册 */
const pendingResolves = new Map<string | number, Promise<Song | null>>()

/** 是否为尚未入库的搜索结果：搜索结果带 source，入库歌曲没有该字段 */
export function isPendingSearchSong(song: Song): boolean {
  return Boolean(song.source)
}

/**
 * 注册搜索歌曲：命中缓存直接返回，否则共享同一个在途请求
 * 供外部（如歌单选择）在需要真实歌曲 id 时调用
 */
export function resolveSearchSong(song: Song): Promise<Song | null> {
  const cached = resolvedSongs.get(song.id)
  if (cached)
    return Promise.resolve(cached)

  const pending = pendingResolves.get(song.id)
  if (pending)
    return pending

  const task = (async () => {
    try {
      const realSong = await addSearchSong(song)
      if (!realSong?.id) {
        showToast('歌曲信息获取失败，请重试')
        return null
      }
      resolvedSongs.set(song.id, realSong)
      return realSong
    } catch (err) {
      console.warn('[search] 添加歌曲失败', err)
      showToast('歌曲信息获取失败，请重试')
      return null
    } finally {
      pendingResolves.delete(song.id)
    }
  })()

  pendingResolves.set(song.id, task)
  return task
}

/** 搜索结果播放队列的来源标签 */
const SEARCH_QUEUE_LABEL = '搜索结果'

/** 搜索每页条数 */
const SEARCH_PAGE_SIZE = 10

/** 支持翻页的播放源（其余音源上游一次返回全部结果） */
function supportsPaging(source: string) {
  return source === 'netease'
}

/** 搜索历史：本地保存最近 10 条，不依赖登录状态 */
const SEARCH_HISTORY_KEY = 'ani-music:search-history'
const HISTORY_MAX = 10

function readSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list)
      ? list.filter(item => typeof item === 'string' && item.trim()).slice(0, HISTORY_MAX)
      : []
  } catch {
    return []
  }
}

function writeSearchHistory(list: string[]) {
  try {
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list))
  } catch {}
}

export function useSongSearch(keyword: Ref<string>, visible: Ref<boolean>) {
  const player = usePlayerStore()

  /**
   * 搜索结果列表以真实播放队列为准
   * 队列里删过歌曲后，旧记录不能把已删歌曲再带回来
   */
  function syncSearchListWithQueue() {
    const source = player.queueSource
    const onSearchQueue = source?.type === 'list' && source.label === SEARCH_QUEUE_LABEL
    searchList.value = onSearchQueue ? [...player.playList] : []
  }

  const state = reactive({
    resultList: [] as Song[],
    loading: false,
    loadingMore: false,
    searched: false,
    addingId: null as string | number | null,
    /** 已加载到第几页 */
    page: 1,
    /** 是否还有下一页 */
    hasMore: false,
    /** 本次搜索使用的播放源（翻页时保持一致） */
    searchSource: '',
  })

  /** 本地搜索历史（最近 10 条） */
  const history = ref<string[]>(readSearchHistory())
  /** 热门搜索词：打开搜索弹窗时拉取一次 */
  const hotKeywords = ref<string[]>([])
  let hotLoading = false

  async function loadHotKeywords() {
    if (hotLoading || hotKeywords.value.length)
      return
    hotLoading = true
    try {
      hotKeywords.value = await getHotKeywords(10)
    } finally {
      hotLoading = false
    }
  }

  /** 记录搜索词：命中过的词提到最前 */
  function rememberKeyword(kw: string) {
    history.value = [kw, ...history.value.filter(item => item !== kw)].slice(0, HISTORY_MAX)
    writeSearchHistory(history.value)
  }

  function removeHistory(kw: string) {
    history.value = history.value.filter(item => item !== kw)
    writeSearchHistory(history.value)
  }

  function clearHistory() {
    history.value = []
    writeSearchHistory([])
  }

  /** 点击历史词 / 热门词：回填关键词并立即搜索 */
  function searchWith(text: string) {
    const kw = text.trim()
    if (!kw)
      return
    keyword.value = kw
    void submitSearch(kw)
  }

  watch(visible, (val) => {
    if (val)
      void loadHotKeywords()
  }, { immediate: true })

  /** 提交搜索（键盘确认 / 点击搜索 / 点击历史词与热门词时触发） */
  async function submitSearch(text?: string) {
    const kw = (text ?? keyword.value).trim()
    if (!kw) {
      state.resultList = []
      state.searched = false
      state.hasMore = false
      return
    }
    if (state.loading) return
    rememberKeyword(kw)
    state.loading = true
    state.searched = true
    state.page = 1
    const source = getPlaybackSource()
    state.searchSource = source
    try {
      const list = await searchSongs(kw, source, 1, SEARCH_PAGE_SIZE)
      state.resultList = list
      state.hasMore = supportsPaging(source) && list.length >= SEARCH_PAGE_SIZE
    } catch {
      state.resultList = []
      state.hasMore = false
    } finally {
      state.loading = false
    }
  }

  /** 滚动到底部时加载下一页（仅支持分页的音源） */
  async function loadMore() {
    if (state.loading || state.loadingMore || !state.hasMore) return
    const kw = keyword.value.trim()
    if (!kw) return
    state.loadingMore = true
    const nextPage = state.page + 1
    const list = await searchSongs(kw, state.searchSource as ReturnType<typeof getPlaybackSource>, nextPage, SEARCH_PAGE_SIZE)
    // 上游翻页可能返回重复歌曲，按音源 + 上游 id 去重
    const existed = new Set(state.resultList.map(item => `${item.source}-${item.id}`))
    const merged = list.filter(item => !existed.has(`${item.source}-${item.id}`))
    if (merged.length)
      state.resultList = [...state.resultList, ...merged]
    state.page = nextPage
    state.hasMore = list.length >= SEARCH_PAGE_SIZE
    state.loadingMore = false
  }

  /** 清空关键词时重置为未搜索状态 */
  watch(keyword, (val) => {
    if (!visible.value) return
    if (!val.trim()) {
      state.resultList = []
      state.searched = false
      state.hasMore = false
    }
  })

  /** 点击搜索结果：先通过 /api/song/add 拿到真实歌曲，再加入「搜索列表」播放 */
  async function addSongToQueue(song: Song) {
    if (state.addingId != null) return

    state.addingId = song.id
    const realSong = await resolveSearchSong(song)
    state.addingId = null
    if (!realSong) return

    // 先与当前队列对齐，避免把队列里已删除的歌曲重新加回来
    syncSearchListWithQueue()

    let index = searchList.value.findIndex(item => item.id === realSong.id)
    if (index < 0) {
      searchList.value = [...searchList.value, realSong]
      index = searchList.value.length - 1
    }
    // 播放队列切换到搜索列表，后续点击继续往这个列表里加
    player.setQueueSource({ type: 'list', label: SEARCH_QUEUE_LABEL })
    player.setPlayList([...searchList.value], index)
    await playByIndex(index)
    visible.value = false
  }

  /**
   * 加入歌单：界面立即响应，真实歌曲在后台注册
   * 注册结果命中缓存，下次需要真实 id 时直接复用
   */
  function warmUpSong(song: Song) {
    if (!isPendingSearchSong(song)) return
    void resolveSearchSong(song)
  }

  /** 搜索结果行是否正在播放（搜索项 id 与真实歌曲 id 可能不同） */
  function isSongPlaying(song: Song) {
    const realId = resolvedSongs.get(song.id)?.id ?? song.id
    return realId === player.currentSong?.id
  }

  function closeSearch() {
    visible.value = false
  }

  return {
    state,
    history,
    hotKeywords,
    submitSearch,
    loadMore,
    addSongToQueue,
    warmUpSong,
    isSongPlaying,
    closeSearch,
    searchWith,
    removeHistory,
    clearHistory,
  }
}
