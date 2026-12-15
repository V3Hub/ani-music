/**
 * 歌曲轮播 —— 三页复用 + 代码控制循环
 *
 * 只保留「上一首 / 当前 / 下一首」三页：
 *  - 关掉 Swiper 的 loop（loop 会克隆 DOM，队列越长克隆越多，iOS WebView 内存吃紧）
 *  - 循环改在数据层用取模实现，首尾依然能一直滑下去
 *  - 滑动结束后无动画复位到中间页，同一帧内窗口内容随之更新，
 *    因为滑到的那一页本来就是目标歌曲，视觉上不会回跳，DOM 始终只有三个 slide
 *  - 程序化切歌（自动下一首 / 上下曲 / 队列点播）也播放同样的上滑/下滑动画
 */
import type { Song } from '@/types/music'
import { playByIndex } from '@/services/audio-player'
import { usePlayerStore } from '@/stores/player'
import type { Swiper as SwiperType } from 'swiper'
import { computed, onScopeDispose, ref, watch } from 'vue'

/** 轮播页：key 固定为位置（prev / center / next），保证 slide 的 DOM 被复用 */
export interface CarouselSlot {
  key: 'prev' | 'center' | 'next'
  song: Song
}

/** 切页动画时长，与 Swiper 默认过渡一致 */
const SLIDE_DURATION = 300
/** 程序化动画的兜底时间：动画事件没触发时，超时后强制追上索引 */
const PROGRAMMATIC_TIMEOUT = SLIDE_DURATION + 150
/** 手势切歌的重复回调保护窗口：只覆盖一次手势，不能长到吞掉下一次滑动 */
const SWIPE_LOCK_MS = 120

export function useSongCarousel() {
  const player = usePlayerStore()

  /** Swiper 实例 */
  const swiperRef = ref<SwiperType>()
  /** 是否初始化完毕（延迟 50ms 确保 ready） */
  const swiperReady = ref(false)
  /** 轮播实际显示的索引：程序化切歌时先滞后，等动画结束再追上 store */
  const displayIndex = ref(Math.max(0, player.currentIndex))

  /** 索引取模：循环由这里保证（首尾相接） */
  function wrapIndex(index: number) {
    const total = player.playList.length
    if (total <= 0)
      return -1
    return ((index % total) + total) % total
  }

  /**
   * 从某页出发按 direction 找下一首可播放的歌（跳过禁用播放源的歌曲）。
   * 整圈只有自己可播时返回 -1，避免「滑到自己」造成重复播放
   */
  function findPlayableFrom(from: number, direction: 1 | -1): number {
    const total = player.playList.length
    if (total <= 0)
      return -1
    const start = wrapIndex(from)
    for (let step = 1; step <= total; step++) {
      const idx = wrapIndex(start + direction * step)
      if (!player.playList[idx]?.unavailable)
        return idx
    }
    return -1
  }

  /** 三页窗口；单曲队列只保留中间页，前后页也跳过禁用播放源的歌曲 */
  const slots = computed<CarouselSlot[]>(() => {
    const total = player.playList.length
    const center = wrapIndex(displayIndex.value)
    if (total <= 0 || center < 0)
      return []
    const list = player.playList
    if (total === 1)
      return [{ key: 'center', song: list[center] }]
    const prevIndex = findPlayableFrom(center, -1)
    const nextIndex = findPlayableFrom(center, 1)
    // 找不到其它可播歌曲时，前后页复用当前歌（滑动不生效，不会进入禁用歌曲）
    return [
      { key: 'prev', song: list[prevIndex >= 0 ? prevIndex : center] },
      { key: 'center', song: list[center] },
      { key: 'next', song: list[nextIndex >= 0 ? nextIndex : center] },
    ]
  })

  /** slide 数量：1 页或 3 页 */
  const slideCount = computed(() => slots.value.length)

  /**
   * Swiper 只在有歌曲时挂载，避免用 0 个 slide 初始化（这种情况下 initial-slide 无效，
   * 之后补上 slide 也容易停在错位置）。挂载后直接把窗口对齐到中间页。
   */
  /** visibilitychange 只绑定一次（Swiper 重建时 ready 会再次触发） */
  let visibilityBound = false

  function onSwiperReady(swiper: SwiperType) {
    swiperRef.value = swiper
    clearProgrammatic()
    displayIndex.value = Math.max(0, player.currentIndex)
    swiper.update()
    swiper.slideTo(slideCount.value > 1 ? 1 : 0, 0, false)
    if (!visibilityBound && typeof document !== 'undefined') {
      visibilityBound = true
      document.addEventListener('visibilitychange', syncOnVisible)
    }
    setTimeout(() => {
      swiperReady.value = true
    }, 50)
  }

  /**
   * 回到前台：后台期间 CSS 过渡被冻结，可能残留 animating / 程序化动画标记，
   * 表现为「图名换了但进度条还是上一首、之后滑不动」。
   * 这里统一按「当前播放歌曲」重排三页并复位到中间页。
   */
  function syncOnVisible() {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible')
      return
    const swiper = swiperRef.value
    if (!swiper)
      return
    clearProgrammatic()
    switching = false
    const index = wrapIndex(player.currentIndex)
    if (index >= 0)
      displayIndex.value = index
    swiper.update()
    swiper.slideTo(slideCount.value > 1 ? 1 : 0, 0, false)
    // 过渡没跑完时 Swiper 内部 animating 会一直为 true，手势会被直接忽略
    ;(swiper as unknown as { animating: boolean }).animating = false
  }

  onScopeDispose(() => {
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', syncOnVisible)
    clearProgrammatic()
    switching = false
  })

  /**
   * 单曲队列与多曲队列互相切换时 slide 数量会变（1 ↔ 3）：
   * 通知 Swiper 重新计算尺寸并回到中间页，避免停在第 0 页（显示成上一首）
   */
  watch(slideCount, () => {
    const swiper = swiperRef.value
    if (!swiper)
      return
    swiper.update()
    swiper.slideTo(slideCount.value > 1 ? 1 : 0, 0, false)
  }, { flush: 'post' })

  /** 防止一次手势重复触发切歌 */
  let switching = false
  /** 正在播放程序化切页动画（此时滑到 0/2 页不算用户手势） */
  let programmatic = false
  /** 程序化动画的目标索引 */
  let programmaticTarget = -1
  /** 程序化动画开始时间：用于识别后台冻结后残留的过期标记 */
  let programmaticStartedAt = 0
  /** 程序化动画的兜底定时器 */
  let programmaticTimer: ReturnType<typeof setTimeout> | undefined

  /** 结束程序化动画：让窗口索引追上目标并复位到中间页 */
  function finishProgrammatic() {
    if (programmaticTimer !== undefined) {
      clearTimeout(programmaticTimer)
      programmaticTimer = undefined
    }
    if (!programmatic)
      return
    programmatic = false
    displayIndex.value = programmaticTarget
    swiperRef.value?.slideTo(1, 0, false)
  }

  /** 丢弃进行中的程序化动画（不追索引，用于 Swiper 重建） */
  function clearProgrammatic() {
    if (programmaticTimer !== undefined) {
      clearTimeout(programmaticTimer)
      programmaticTimer = undefined
    }
    programmatic = false
    programmaticTarget = -1
  }

  /**
   * 滑动结束：落在第 0 页 → 上一首，落在第 2 页 → 下一首
   * 先无动画复位到中间页，再切歌；复位与内容更新会在同一帧完成
   */
  function onSlideChange(swiper: SwiperType) {
    const active = swiper.activeIndex
    if (active !== 0 && active !== 2)
      return

    // 程序化动画结束：同一帧内追上索引并复位，视觉上不回跳
    if (programmatic) {
      const stale = Date.now() - programmaticStartedAt > PROGRAMMATIC_TIMEOUT * 2
      finishProgrammatic()
      // 正常结束：这次落在 0/2 页就是动画本身，不算用户手势
      // 过期标记（标签页在后台被冻结，过渡事件没触发）：当作真实手势继续切歌
      if (!stale)
        return
    }

    // 用户滑到边上：无论是否触发切歌都先复位，否则窗口会停在第 0 / 2 页
    swiper.slideTo(1, 0, false)
    if (!swiperReady.value || switching || player.playList.length <= 1)
      return

    // 目标只能是可播放的歌：禁用播放源的歌曲不会被滑入
    const target = findPlayableFrom(displayIndex.value, active === 2 ? 1 : -1)
    // 没有其它可播歌曲（或目标就是当前歌）：只复位，不重复播放
    if (target < 0 || target === wrapIndex(displayIndex.value))
      return

    switching = true
    // 先更新窗口内容再切歌，两者同帧完成
    displayIndex.value = target
    void playByIndex(target)
    // 只挡住同一次手势的重复回调（过渡事件偶尔会连发两次），
    // 窗口缩短到 120ms，用户紧接着再滑一次不会被吞掉
    setTimeout(() => {
      switching = false
    }, SWIPE_LOCK_MS)
  }

  /**
   * 程序化切歌（自动下一首 / 上下曲按钮 / 队列点播）→ 播放同样的滑动动画
   * 动画期间窗口内容保持不变，结束后再追上索引
   */
  watch(() => player.currentIndex, (target) => {
    if (target === displayIndex.value)
      return
    // 上一段动画还没结束又来新目标：先让它落地
    finishProgrammatic()

    const swiper = swiperRef.value
    const total = player.playList.length
    if (!swiper || !swiperReady.value || total <= 1) {
      displayIndex.value = target
      return
    }
    // 标签页在后台时不做动画：CSS 过渡会被浏览器冻结，
    // transitionend 不触发会让 Swiper 卡在 animating，回到前台后手势失效
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      displayIndex.value = target
      swiper.slideTo(1, 0, false)
      return
    }
    const forward = findPlayableFrom(displayIndex.value, 1) === target
    const backward = findPlayableFrom(displayIndex.value, -1) === target
    // 非相邻（换歌单、队列跳播）：直接换页，不做滑动
    if (!forward && !backward) {
      displayIndex.value = target
      swiper.slideTo(1, 0, false)
      return
    }
    programmatic = true
    programmaticTarget = target
    programmaticStartedAt = Date.now()
    // 先确保停在中间页再动画：若已停在目标页，Swiper 不会触发过渡结束，
    // animating 会一直为 true，导致之后手势全部失效
    swiper.slideTo(1, 0, false)
    swiper.slideTo(backward ? 0 : 2, SLIDE_DURATION, false)
    // 兜底：动画事件没触发（例如 slide 尺寸异常）时也把索引追上去
    programmaticTimer = setTimeout(finishProgrammatic, PROGRAMMATIC_TIMEOUT)
  })

  return { slots, onSwiperReady, onSlideChange }
}
