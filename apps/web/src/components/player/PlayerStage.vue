<template>
  <div class="player-stage">
    <Swiper
      v-if="slots.length"
      :initial-slide="1"
      direction="vertical"
      :slides-per-view="1"
      :allow-touch-move="true"
      style="width: 100%; height: 100%"
      @swiper="onSwiperReady"
      @slide-change-transition-end="onSlideChange"
    >
      <SwiperSlide v-for="{ key, song } in slots" :key="key">
        <div class="slide-content">
          <div class="cover-box">
            <!-- 原生 img：切歌只换 src，浏览器会保留旧画面直到新图解码完成；
                 加载失败时先改走图片代理重试，仍失败展示占位图，避免整块空白 -->
            <img
              v-if="song.pic && !coverStates[coverKey(song)]?.failed"
              class="cover-img"
              :src="coverSrc(song)"
              alt=""
              draggable="false"
              @error="onCoverError(song)"
            >
            <div v-else class="cover-fallback">
              <AppIcon name="music-notes" size="56" />
            </div>
          </div>

          <div
            :ref="(el: any) => registerLyricContainer(song.id, el as HTMLElement | null)"
            class="lyric-scroll"
          >
            <div class="lyric-container">
              <div
                v-for="(line, lineIndex) in linesOf(song)"
                :key="lineIndex"
                class="lyric-line"
                :class="{ active: isCurrent(song) && currentLine === lineIndex }"
              >
                {{ line }}
              </div>
              <van-empty
                v-if="!linesOf(song).length"
                image="musical-note"
                description="暂时没找到歌词"
              />
            </div>
          </div>

          <div class="song-title">
            <h3>{{ song.title }}</h3>
            <!-- 当前歌曲标签：无标签时展示占位，点击进入标签面板 -->
            <button
              v-if="isCurrent(song) && songTags[String(song.id)]"
              type="button"
              class="song-tags"
              @click="emit('openTags', song)"
            >
              <template v-if="songTags[String(song.id)].length">
                <span v-for="item in visibleTags(song)" :key="item.tag" class="tag tag-solid">#{{ item.tag }}</span>
                <span v-if="songTags[String(song.id)].length > 2" class="tag tag-outline">
                  +{{ songTags[String(song.id)].length - 2 }}
                </span>
              </template>
              <span v-else class="tag tag-outline tag-empty">
                <AppIcon name="plus" size="10" />
                无标签
              </span>
            </button>
          </div>

          <div class="artist-row">
            <span class="artist">{{ song.singer }}<template v-if="song.album"> · {{ song.album }}</template></span>
          </div>

          <div class="action-row">
            <div class="action-item" @click="emit('favorite', song.id)">
              <AppIcon
                :name="isSongFavorite(song) ? 'heart-fill' : 'heart'"
                size="27"
                :color="isSongFavorite(song) ? '#FF5C7C' : '#FFFFFF'"
                class="action-icon"
              />
              <span class="action-count">{{ song.favoriteCount ?? 0 }}</span>
            </div>
            <div class="action-item" @click="emit('openComment', song)">
              <AppIcon name="chat-circle" size="27" color="#FFFFFF" />
              <span class="action-count">{{ commentCounts[String(song.id)] ?? 0 }}</span>
            </div>
            <div class="action-item" @click="emit('share', song)">
              <AppIcon name="share-network" size="27" color="#FFFFFF" />
              <span class="action-count">{{ shareCounts[String(song.id)] ?? 0 }}</span>
            </div>
            <div class="action-right">
              <AppIcon
                name="dots-three-vertical"
                :size="22"
                color="#FFFFFF"
                class="more-icon"
                @click="emit('openQueue')"
              />
            </div>
          </div>
          <div class="music-progress swiper-no-swiping">
            <!-- 缓冲进度：已缓存部分 -->
            <div
              class="buffer-bar"
              :style="{ width: `${isCurrent(song) ? player.bufferedPercent : 0}%` }"
            />
            <van-slider
              v-model="sliderValue"
              :min="0"
              :max="player.duration || 1"
              :step="1"
              :readonly="!isCurrent(song)"
              bar-height="3"
              button-size="14"
              :active-color="sliderActiveColor"
              inactive-color="transparent"
              @update:model-value="onSliderUpdate"
              @drag-end="onSliderDragEnd"
            />
          </div>
        </div>
      </SwiperSlide>
    </Swiper>
  </div>
</template>

<script setup lang="ts">
import type { Song } from '@/types/music'
import type { SongTagItem } from '@/types/songTag'
import { usePlaybackControl } from '@/composables/player/usePlaybackControl'
import { useLyricSync, resolveLyricLines } from '@/composables/player/useLyricSync'
import { useSongCarousel } from '@/composables/player/useSongCarousel'
import { usePlayerStore } from '@/stores/player'
import { Swiper, SwiperSlide } from 'swiper/vue'
import 'swiper/css'
import { computed, reactive, ref, watch } from 'vue'
import { usePlayerSkin } from '@/composables/usePlayerSkin'
import AppIcon from '@/components/common/AppIcon.vue'

const props = defineProps<{
  favoriteSongs: Song[]
  shareCounts: Record<string, number>
  commentCounts: Record<string, number>
  /** 歌曲 id -> 标签列表，仅当前歌曲展示 */
  songTags: Record<string, SongTagItem[]>
}>()

const emit = defineEmits<{
  (e: 'favorite', id?: string | number): void
  (e: 'share', song: Song): void
  (e: 'openComment', song: Song): void
  (e: 'openQueue'): void
  (e: 'openTags', song: Song): void
}>()

/** 标题旁最多展示 2 个标签，其余折叠为 +N */
function visibleTags(song: Song): SongTagItem[] {
  return (props.songTags[String(song.id)] || []).slice(0, 2)
}

const player = usePlayerStore()
const { skin } = usePlayerSkin()
/** 黑金皮肤下进度条高亮色为金色，其余皮肤保持白色 */
const sliderActiveColor = computed(() => (skin.value.id === 'noir' ? '#d4af37' : '#fff'))

/** 封面加载兜底：直连失败先改用图片代理重试，仍失败展示占位图 */
const API_BASE = import.meta.env.VITE_API_BASE_URL || ''
interface CoverState {
  proxy?: boolean
  failed?: boolean
}
const coverStates = reactive<Record<string, CoverState>>({})
function coverKey(song: Song) {
  return `${song.id}|${song.pic || ''}`
}
function toAbsoluteUrl(url: string) {
  try {
    return new URL(url, window.location.origin).href
  } catch {
    return url
  }
}
function coverSrc(song: Song) {
  const pic = song.pic || ''
  if (!pic)
    return ''
  const state = coverStates[coverKey(song)]
  if (!state?.proxy)
    return pic
  if (/^(data|blob):/i.test(pic))
    return pic
  return `${API_BASE}/api/img/proxy?url=${encodeURIComponent(toAbsoluteUrl(pic))}`
}
function onCoverError(song: Song) {
  const key = coverKey(song)
  const state = coverStates[key] || (coverStates[key] = {})
  if (!state.proxy && song.pic && !/^(data|blob):/i.test(song.pic)) {
    state.proxy = true
    return
  }
  state.failed = true
}

const { slots, onSwiperReady, onSlideChange } = useSongCarousel()
const { currentLine, registerLyricContainer } = useLyricSync()
const { onSeekEnd, onSeeking } = usePlaybackControl()

/** 收藏状态：播放时从歌曲详情获取，未获取前回退到收藏列表 */
function isSongFavorite(song: Song): boolean {
  if (typeof song.favorite === 'boolean')
    return song.favorite
  return props.favoriteSongs.some(item => item.id === song.id)
}

/** 该 slide 是否为当前播放的歌曲 */
function isCurrent(song: Song): boolean {
  return player.currentSong?.id === song.id
}

/** 歌词行缓存：避免每次渲染都重新 map 一遍数组 */
const lyricLineCache = new WeakMap<Song, { list: Song['lyricList'], lines: string[] }>()
function linesOf(song: Song) {
  const cached = lyricLineCache.get(song)
  if (cached && cached.list === song.lyricList)
    return cached.lines
  const lines = resolveLyricLines(song)
  lyricLineCache.set(song, { list: song.lyricList, lines })
  return lines
}

/** 进度条本地值：拖拽期间不被 timeupdate 覆盖 */
const sliderValue = ref(0)
/**
 * 拖拽保护截止时间（毫秒时间戳）。
 * 不用布尔标记：drag-end 可能丢失或晚于 Vant 补发的 update（松手在滑块外、手势被打断），
 * 布尔标记一旦卡在 true，进度条就再也不跟随播放进度。时间戳会自行过期，不会永久冻结。
 */
let protectUntil = 0
/** 拖拽中每次移动都续期，手指按住不动时也留足保护时间 */
const DRAG_PROTECT_MS = 1200
/** 松手后给 seek 生效留一点时间，随后恢复跟随播放进度 */
const SEEK_PROTECT_MS = 300

watch(() => player.currentTime, (t) => {
  if (Date.now() < protectUntil)
    return
  sliderValue.value = t
})

watch(() => player.currentSong?.id, () => {
  protectUntil = 0
  sliderValue.value = 0
})

function onSliderUpdate(val: number) {
  sliderValue.value = val
  protectUntil = Date.now() + DRAG_PROTECT_MS
  onSeeking(val)
}

function onSliderDragEnd() {
  protectUntil = Date.now() + SEEK_PROTECT_MS
  onSeekEnd(sliderValue.value)
}
</script>

<style lang="scss" scoped>
.player-stage {
  position: relative; // 定位由外层 .player-stage-absolute 负责
  width: 100%;
  height: 100%;
  // 手势全交给 Swiper：禁止浏览器纵向滚动与下拉刷新，避免滑动时页面被整页刷新
  touch-action: none;
  overscroll-behavior: contain;

  :deep(.swiper) {
    touch-action: none;
  }

  .slide-content {
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 35px 20px 65px;
    box-sizing: border-box;
    overflow: hidden;
  }

  .cover-box {
    position: relative;
    // 自适应剩余空间：只占 flex 剩余高度，高度不足时等比缩小
    flex: 1 1 0;
    min-height: 0;
    // 最大边长与内容宽度一致，保证始终是正方形
    max-height: calc(100vw - 40px);
    max-width: 100%;
    aspect-ratio: 1 / 1;
    width: auto;
    align-self: center;
    border-radius: 22px;
    overflow: hidden;
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.28);
    margin-bottom: 4px;

    .cover-img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      // 封面未加载完时露出主题底色，避免白闪
      background-color: var(--theme-background, #0a0b16);
    }

    .cover-fallback {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      color: rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.06);
    }
  }

  .lyric-scroll {
    // 高度刚好容纳 2 行歌词（18px / 22px 字体 + 5px padding + 1.6 line-height）
    flex: 0 0 82px;
    height: 82px;
    margin-top: 4px;
    // 歌词用 transform 翻页：禁用原生滚动
    overflow: hidden;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }

    .lyric-container {
      // 最后几行滚到顶部时底下留出一行的呼吸空间
      padding-bottom: 36px;
      // 柔和翻页：Material standard 缓动
      transition: transform 450ms cubic-bezier(0.4, 0, 0.2, 1);

      .lyric-line {
        padding: 5px 0;
        font-size: 18px;
        line-height: 1.6;
        text-align: left;
        color: var(--theme-text, #fff);
        opacity: 0.5;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        transition:
          color 0.2s,
          opacity 0.2s;

        &.active {
          font-size: 22px;
          color: var(--theme-text, #fff);
          opacity: 1;
          font-weight: 500;
        }
      }
    }
  }

  .song-title {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 8px;
    min-width: 0;
    margin-top: 16px;
    flex-shrink: 0;

    h3 {
      min-width: 0;
      margin: 0;
      font-size: 25px;
      font-weight: 600;
      line-height: 1.3;
      color: var(--theme-text, #fff);
      white-space: nowrap;
      overflow: hidden;
    }

    .tag {
      flex-shrink: 0;
      padding: 2px 7px;
      border-radius: 6px;
      font-size: 11px;
      line-height: 1.5;
      white-space: nowrap;
    }

    .tag-outline {
      color: var(--theme-text, #fff);
      opacity: 0.9;
      border: 1px solid rgba(128, 128, 128, 0.45);
    }

    .tag-solid {
      color: var(--theme-text, #fff);
      opacity: 0.9;
      background: rgba(128, 128, 128, 0.28);
    }

    .song-tags {
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      gap: 6px;
      padding: 0;
      border: 0;
      background: transparent;
      cursor: pointer;
    }

    .tag-empty {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      opacity: 0.75;
    }
  }

  .artist-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    overflow: hidden;
    margin-top: 10px;
    flex-shrink: 0;

    .artist {
      min-width: 0;
      font-size: 14px;
      color: var(--theme-text, #fff);
      opacity: 0.65;
      white-space: nowrap;
      overflow: hidden;
    }
  }

  .action-row {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 26px;
    min-width: 0;
    overflow: hidden;
    margin-top: 18px;
    flex-shrink: 0;

    .action-item {
      display: flex;
      flex-shrink: 0;
      flex-direction: column;
      align-items: center;
      gap: 1px;

      .action-icon {
        cursor: pointer;
      }

      .action-count {
        font-size: 11px;
        color: var(--theme-text, #fff);
        opacity: 0.7;
      }
    }

    .action-right {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-left: auto;

      .more-icon {
        display: block;
        // 颜色必须走 color 属性：AppIcon 的内联 style 会覆盖这里的 class 样式
        cursor: pointer;
      }
    }
  }

  .music-progress {
    position: relative;
    margin-top: 18px;
    flex-shrink: 0;
    height: 2px;
    border-radius: 2px;
    background: rgba(255, 255, 255, 0.2);

    // 已缓冲部分（位于滑块轨道下方）
    .buffer-bar {
      position: absolute;
      top: 0;
      left: 0;
      height: 2px;
      border-radius: 2px;
      background: rgba(255, 255, 255, 0.42);
      transition: width 0.2s linear;
      pointer-events: none;
    }

    :deep(.van-slider) {
      position: relative;
      z-index: 1;
      background: transparent;
      // 手势完全交给滑块，不与纵向轮播抢
      touch-action: none;

      // 用伪元素扩大触摸热区（不改滑块本体布局）
      &::before {
        content: '';
        position: absolute;
        inset: -14px 0;
      }
    }

    :deep(.van-slider__button) {
      background: #fff;
      border: none;
      box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.22);
    }
  }
}

/* 黑金皮肤：活跃歌词、缓存进度条与歌曲标签统一做金色强调 */
:global(html.player-skin-noir) .player-stage .lyric-line.active {
  color: #d4af37;
}

:global(html.player-skin-noir) .player-stage .buffer-bar {
  background: rgba(212, 175, 55, 0.38);
}

:global(html.player-skin-noir) .player-stage .tag-outline {
  color: #d4af37;
  border-color: rgba(212, 175, 55, 0.55);
}

:global(html.player-skin-noir) .player-stage .tag-solid {
  color: #d4af37;
  background: rgba(212, 175, 55, 0.16);
}

:global(html.player-skin-noir) .player-stage :deep(.van-slider__button) {
  box-shadow: 0 0 0 2px rgba(212, 175, 55, 0.35);
}
</style>
