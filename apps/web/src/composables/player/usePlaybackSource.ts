/**
 * 播放设置 —— 设置弹层与各选项
 */
import type { PlaybackSource, PlaybackSourceOption } from '@/constants/player-ui'
import { obfuscateSourceLabel, registerPlaybackSources } from '@/constants/player-ui'
import { getSongSources } from '@/api/song-source'
import { pause, setStopAfterTrack } from '@/services/audio-player'
import { computed, onUnmounted, ref } from 'vue'

const SLEEP_STORAGE_KEY = 'ani-music:sleep-minutes'
const SOURCE_STORAGE_KEY = 'ani-music:playback-source'
/** 定时关闭预设选项（分钟数；0 = 关闭，-2 = 播完本曲） */
export const SLEEP_OPTIONS = [0, 10, 20, 30, 60, 90, -2]
export const SLEEP_LABELS = ['关闭', '10 分钟', '20 分钟', '30 分钟', '60 分钟', '90 分钟', '自定义']

/** 读取本地保存的播放源，为空或非法时回退到 netease */
function readStoredSource(): PlaybackSource {
  const stored = localStorage.getItem(SOURCE_STORAGE_KEY)?.trim()
  return stored || 'netease'
}

/** 当前播放源：模块级共享，搜索等其他模块可直接读取；变更时持久化，刷新后不丢失 */
const playbackSource = ref<PlaybackSource>(readStoredSource())

/** 播放源列表（含已禁用的，置灰不可选）：加载完成前先用空数组，UI 可容错 */
const remoteSources = ref<PlaybackSourceOption[]>([])
let loadPromise: Promise<void> | null = null

/** 拉取全部播放源；禁用项保留在列表中但不可选择 */
export function loadPlaybackSources(force = false) {
  if (loadPromise && !force)
    return loadPromise
  loadPromise = (async () => {
    try {
      const list = await getSongSources()
      // 注册后端下发的顺序，让 obfuscateSourceLabel 按真实 sort ASC 编号
      registerPlaybackSources((list || []).map(item => item.source))
      const options: PlaybackSourceOption[] = (list || []).map(item => ({
        // 前台统一模糊展示，不暴露真实平台名
        label: obfuscateSourceLabel(item.source),
        value: item.source,
        disabled: item.enabled !== 1,
        status: item.status,
      }))
      remoteSources.value = options
      // 当前选中音源被禁用或已不存在时，自动切到第一个可用音源
      const enabledOptions = options.filter(opt => !opt.disabled)
      if (enabledOptions.length && !enabledOptions.some(opt => opt.value === playbackSource.value)) {
        playbackSource.value = enabledOptions[0].value
        localStorage.setItem(SOURCE_STORAGE_KEY, enabledOptions[0].value)
      }
    } catch {
      // 接口不可用时保留空数组，避免显示过期的硬编码音源
    }
  })()
  return loadPromise
}

/** 供非组件模块（如搜索）读取当前播放源 */
export function getPlaybackSource(): PlaybackSource {
  return playbackSource.value
}

export function usePlaybackSource() {
  // 首次使用即拉取一次启用音源（此时自动登录已完成，token 可用）
  void loadPlaybackSources()

  const settingsVisible = ref(false)
  const source = playbackSource
  const pickerVisible = ref(false)

  /** 定时关闭分钟数（0 = 关闭） */
  const sleepMinutes = ref<number>(Number(localStorage.getItem(SLEEP_STORAGE_KEY) ?? 0))
  /** 定时关闭剩余毫秒（用于展示倒计时） */
  const sleepRemaining = ref(0)
  let sleepTimer: ReturnType<typeof setTimeout> | null = null
  let sleepTick: ReturnType<typeof setInterval> | null = null

  const sourceOptions = computed(() => remoteSources.value)
  const currentSourceLabel = computed(
    () => remoteSources.value.find(item => item.value === source.value)?.label ?? obfuscateSourceLabel(source.value),
  )

  /** 定时关闭当前状态标签 */
  const sleepLabel = computed(() => {
    if (sleepMinutes.value === -2)
      return '播完本曲后停止'
    if (sleepMinutes.value === 0)
      return '关闭'
    if (sleepMinutes.value === -1)
      return '自定义'
    if (sleepRemaining.value > 0) {
      const total = Math.round(sleepRemaining.value / 60000)
      if (total <= 1)
        return '1 分钟后停止'
      return `${total} 分钟后停止`
    }
    return `${sleepMinutes.value} 分钟后停止`
  })

  function openSettings() {
    // 每次打开设置都刷新启用中的音源，管理员调整后立即生效
    void loadPlaybackSources(true)
    settingsVisible.value = true
  }

  function closeSettings() {
    settingsVisible.value = false
  }

  function openSourcePicker() {
    pickerVisible.value = true
  }

  function closeSourcePicker() {
    pickerVisible.value = false
  }

  /** 音源选择器确认（直接传 value）；禁用项不可选 */
  function confirmSource(sourceValue: string) {
    const matched = remoteSources.value.find(item => item.value === sourceValue)
    if (matched && !matched.disabled) {
      source.value = matched.value
      localStorage.setItem(SOURCE_STORAGE_KEY, matched.value)
    }
    pickerVisible.value = false
  }

  /** 启动 / 停止定时关闭（minutes = 0 时关闭） */
  function setSleepTimer(minutes: number) {
    // 清理旧定时器
    if (sleepTimer) {
      clearTimeout(sleepTimer)
      sleepTimer = null
    }
    if (sleepTick) {
      clearInterval(sleepTick)
      sleepTick = null
    }
    sleepRemaining.value = 0

    sleepMinutes.value = minutes
    localStorage.setItem(SLEEP_STORAGE_KEY, String(minutes))

    // 播完本曲：交给播放服务在 ended 时停止，不需要倒计时
    setStopAfterTrack(minutes === -2)
    if (minutes <= 0)
      return

    const ms = minutes * 60 * 1000
    const started = Date.now()
    sleepRemaining.value = ms
    sleepTimer = setTimeout(() => {
      // 触发暂停
      pause()
      sleepRemaining.value = 0
      sleepMinutes.value = 0
      localStorage.setItem(SLEEP_STORAGE_KEY, '0')
      if (sleepTick) {
        clearInterval(sleepTick)
        sleepTick = null
      }
    }, ms)

    // 每秒刷新剩余时间显示
    sleepTick = setInterval(() => {
      const remain = ms - (Date.now() - started)
      sleepRemaining.value = Math.max(0, remain)
    }, 1000)
  }

  onUnmounted(() => {
    if (sleepTimer)
      clearTimeout(sleepTimer)
    if (sleepTick)
      clearInterval(sleepTick)
  })

  return {
    settingsVisible,
    source,
    pickerVisible,
    sourceOptions,
    currentSourceLabel,
    sleepMinutes,
    sleepRemaining,
    sleepLabel,
    SLEEP_OPTIONS,
    openSettings,
    closeSettings,
    openSourcePicker,
    closeSourcePicker,
    confirmSource,
    setSleepTimer,
  }
}
