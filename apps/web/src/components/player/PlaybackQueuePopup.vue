<template>
  <van-popup
    v-model:show="visible"
    position="bottom"
    class="queue-popup"
    @closed="onClosed"
  >
    <div class="queue-wrap" :style="dragStyle">
      <div class="queue-topbar" v-on="dragHandlers" @click="onTopbarClick">
        <div class="drag-bar" />
      </div>

      <div class="quick-row">
        <div class="quick-item" @click="emit('openAddToPlaylist')">
          <div class="quick-circle">
            <AppIcon name="list-plus" :size="22" />
          </div>
          <span>加歌单</span>
        </div>

        <div class="quick-item" @click="emit('togglePlayMode')">
          <div class="quick-circle">
            <AppIcon :name="playMode === 0 ? 'list-numbers' : 'arrows-clockwise'" size="22" />
          </div>
          <span>{{ playMode === 0 ? '顺序播放' : '单曲循环' }}</span>
        </div>

        <div class="quick-item" @click="emit('share')">
          <div class="quick-circle">
            <AppIcon name="share-network" size="22" />
          </div>
          <span>分享</span>
        </div>

        <div class="quick-item" @click="emit('lyricCard')">
          <div class="quick-circle">
            <AppIcon name="image" size="22" />
          </div>
          <span>歌词卡片</span>
        </div>

        <div v-if="showPlaylistCard" class="quick-item" @click="emit('playlistCard')">
          <div class="quick-circle">
            <AppIcon name="music-notes" size="22" />
          </div>
          <span>歌单卡片</span>
        </div>

        <div class="quick-item" @click="emit('similarRadio')">
          <div class="quick-circle">
            <AppIcon name="lightning" size="22" />
          </div>
          <span>相似电台<span class="quick-vip">VIP</span></span>
        </div>

        <div class="quick-item" @click="emit('download')">
          <div class="quick-circle">
            <AppIcon name="download-simple" :size="22" />
          </div>
          <span>下载</span>
        </div>

        <div class="quick-item" @click="emit('openDetail')">
          <div class="quick-circle">
            <AppIcon name="file-text" size="22" />
          </div>
          <span>详情</span>
        </div>
      </div>

      <div class="queue-card">
        <div class="card-head">
          <div v-if="!sorting" class="head-left">
            <h3 class="card-title">播放列表</h3>
            <span v-if="queueSource" class="card-source">来源 · {{ queueSource }}</span>
          </div>
          <h3 v-else class="card-title sort-title">拖动右侧手柄调整顺序</h3>
          <div class="head-actions">
            <button
              v-if="!sorting"
              type="button"
              class="mode-pill"
              @click="enterSort"
            >
              <AppIcon name="list" size="13" />
              排序
            </button>
            <template v-else>
              <button type="button" class="mode-pill sort-btn" @click="cancelSort">取消</button>
              <button
                type="button"
                class="mode-pill sort-btn sort-confirm"
                :class="{ 'is-disabled': saving }"
                @click="saveSort"
              >
                {{ saving ? '保存中…' : '完成' }}
              </button>
            </template>
          </div>
        </div>

        <div class="song-scroll">
          <van-swipe-cell
            v-for="(song, index) in displayList"
            :key="song.id"
            :disabled="sorting"
            class="song-swipe"
          >
            <div
              class="song-row"
              :class="{ 'is-current': song.id === player.currentSong?.id, 'is-dragging': sorting && index === draggingIndex, 'is-unavailable': song.unavailable }"
              :style="sorting && index === draggingIndex ? { transform: `translateY(${dragY}px)` } : undefined"
              @click="onRowClick(song)"
            >
              <div class="row-index">
                <WaveBox
                  v-if="!sorting && song.id === player.currentSong?.id"
                  :playing="player.isPlaying"
                />
                <span v-else class="index-num">{{ index + 1 }}</span>
              </div>
              <div class="row-main">
                <p class="row-title">
                  {{ song.title }}
                </p>
                <p class="row-sub">
                  {{ song.singer }}<template v-if="song.album"> · {{ song.album }}</template>
                </p>
              </div>
              <div v-if="sorting" class="song-tail">
                <AppIcon
                  name="list"
                  size="18"
                  class="drag-handle"
                  @touchstart.stop="onDragStart($event, index)"
                />
              </div>
              <div v-else class="song-tail">
                <AppIcon
                  name="dots-three"
                  size="18"
                  class="more-btn"
                  @click.stop="emit('more', song)"
                />
              </div>
            </div>
            <template #right>
              <button type="button" class="swipe-delete" @click.stop="emit('removeSong', index)">
                删除
              </button>
            </template>
          </van-swipe-cell>

          <p v-if="!player.playList.length" class="queue-empty">
            播放列表还是空的
          </p>
        </div>

        <p class="card-foot">
          共 {{ player.playList.length }} 首
        </p>
      </div>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import { usePlaybackControl } from '@/composables/player/usePlaybackControl'
import { useSwipeDownClose } from '@/composables/useSwipeDownClose'
import { usePlayerStore } from '@/stores/player'
import WaveBox from '@/components/waveBox/WaveBox.vue'
import type { Song } from '@/types/music'
import { computed, ref } from 'vue'
import { showToast } from 'vant'

defineProps<{
  playMode: number
  /** 当前队列来源：歌单名 / 听歌模式名 */
  queueSource?: string
  /** 当前队列来自真实歌单时展示歌单卡片入口，系统歌单不展示 */
  showPlaylistCard?: boolean
}>()

const emit = defineEmits<{
  (e: 'togglePlayMode'): void
  (e: 'share'): void
  (e: 'lyricCard'): void
  (e: 'playlistCard'): void
  (e: 'similarRadio'): void
  (e: 'download'): void
  (e: 'openDetail'): void
  (e: 'removeSong', index: number): void
  (e: 'openAddToPlaylist'): void
  (e: 'more', song: Song): void
}>()

const visible = defineModel<boolean>('visible', { required: true })

const player = usePlayerStore()
const { playSong } = usePlaybackControl()

// ========== 排序模式 ==========
const sorting = ref(false)
const saving = ref(false)
/** 排序模式下的本地副本，保存成功后才同步到 player.playList */
const localList = ref<Song[]>([])
const displayList = computed(() => sorting.value ? localList.value : player.playList)

function enterSort() {
  if (player.playList.length < 2)
    return
  localList.value = [...player.playList]
  sorting.value = true
}

function cancelSort() {
  sorting.value = false
}

function saveSort() {
  if (saving.value || player.playList.length === 0)
    return
  saving.value = true
  try {
    // 保存时需要保持当前播放歌曲不丢失
    const curId = player.currentSong?.id
    const curIndex = localList.value.findIndex(s => s.id === curId)
    player.setPlayList([...localList.value], curIndex >= 0 ? curIndex : player.currentIndex)
    sorting.value = false
  } finally {
    saving.value = false
  }
}

function onRowClick(song: Song) {
  if (sorting.value)
    return
  // 播放源已停用的歌曲不可点击播放
  if (song.unavailable) {
    showToast('该歌曲播放源已停用')
    return
  }
  playSong(song.id)
}

// ---- 触摸拖拽：从手柄按下后跟踪手指，越过半行与邻项交换 ----
const draggingIndex = ref(-1)
const dragY = ref(0)
let dragStartY = 0
let rowHeight = 0

function onDragStart(event: TouchEvent, index: number) {
  if (saving.value)
    return
  const target = event.currentTarget as HTMLElement
  const row = target.closest('.song-row') as HTMLElement | null
  rowHeight = row?.offsetHeight || 56
  draggingIndex.value = index
  dragStartY = event.touches[0].clientY
  dragY.value = 0
  window.addEventListener('touchmove', onDragMove, { passive: false })
  window.addEventListener('touchend', onDragEnd)
  window.addEventListener('touchcancel', onDragEnd)
}

function onDragMove(event: TouchEvent) {
  event.preventDefault()
  const list = localList.value
  const index = draggingIndex.value
  if (index < 0)
    return
  const dy = event.touches[0].clientY - dragStartY
  if (dy > rowHeight / 2 && index < list.length - 1) {
    list.splice(index, 2, list[index + 1], list[index])
    draggingIndex.value = index + 1
    dragStartY += rowHeight
  } else if (dy < -rowHeight / 2 && index > 0) {
    list.splice(index - 1, 2, list[index], list[index - 1])
    draggingIndex.value = index - 1
    dragStartY -= rowHeight
  }
  dragY.value = event.touches[0].clientY - dragStartY
}

function onDragEnd() {
  draggingIndex.value = -1
  dragY.value = 0
  window.removeEventListener('touchmove', onDragMove)
  window.removeEventListener('touchend', onDragEnd)
  window.removeEventListener('touchcancel', onDragEnd)
}

/** 顶部横杠：下拉拖动关闭 / 点击关闭 */
const {
  dragStyle,
  handlers: dragHandlers,
  reset: resetDrag,
  wasDragged,
} = useSwipeDownClose({
  onClose: () => {
    visible.value = false
  },
  threshold: 110,
  preventScroll: false,
})

/** 抽屉关闭时彻底清理，避免残留状态 */
function onClosed() {
  onDragEnd()
  sorting.value = false
  saving.value = false
  resetDrag()
}

/** 点击顶部横杠关闭：电脑端没有触摸手势时也能关掉弹层 */
function onTopbarClick() {
  if (wasDragged())
    return
  visible.value = false
}
</script>

<style lang="scss" scoped>
.queue-popup {
  height: 100%;
  background: transparent !important;
}

.queue-wrap {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 0 16px 16px;
  box-sizing: border-box;
  color: var(--theme-text, #fff);
  background: var(--popup-bg);
  touch-action: pan-y;
}

.queue-topbar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  cursor: pointer;
}

.drag-bar {
  width: 40px;
  height: 4px;
  border-radius: 999px;
  /* 跟随主题文字色：深浅背景下都清晰可见 */
  background: currentColor;
  opacity: 0.3;
}

.quick-row {
  display: flex;
  gap: 30px;
  padding: 6px 4px 20px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.sort-btn.sort-confirm {
  color: var(--theme-background, #1a1a1a);
  background: var(--theme-text, #fff);
}

.sort-btn.is-disabled {
  opacity: 0.4;
  pointer-events: none;
}

.card-title.sort-title {
  font-size: 12px;
  font-weight: 400;
  opacity: 0.5;
}

.head-actions {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
  margin-left: auto;
}

.quick-item {
  display: flex;
  flex-shrink: 0;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  opacity: 0.85;
  cursor: pointer;

  .quick-circle {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 46px;
    height: 46px;
    border-radius: 50%;
    background: rgba(128, 128, 128, 0.18);
  }

  // 会员专属标记：跟在文字后面，小字不抢视觉
  .quick-vip {
    margin-left: 2px;
    padding: 0 4px;
    border-radius: 999px;
    font-size: 8px;
    color: #f2c97d;
    border: 1px solid rgba(242, 201, 125, 0.4);
  }
}

.queue-card {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  border-radius: 16px;
  background: rgba(128, 128, 128, 0.12);
  overflow: hidden;
}

.card-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 14px 16px 8px;

  .head-left {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    min-width: 0;
  }

  .card-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 22px;
    flex-shrink: 0;
  }

  .card-source {
    max-width: 100%;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(128, 128, 128, 0.22);
    color: inherit;
    opacity: 0.82;
    font-size: 12px;
    line-height: 17px;
    white-space: normal;
    word-break: break-word;
  }
}

.mode-pill {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 6px;
  padding: 6px 12px;
  border: none;
  border-radius: 999px;
  font-size: 12px;
  color: inherit;
  background: rgba(128, 128, 128, 0.2);
}

.song-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.song-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  cursor: pointer;

  .row-index {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 24px;
    font-size: 13px;
    opacity: 0.45;
  }

  .row-main {
    flex: 1;
    min-width: 0;
  }

  .row-title {
    margin: 0;
    font-size: 15px;
    line-height: 1.3;
    opacity: 0.82;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-sub {
    margin: 3px 0 0;
    font-size: 12px;
    line-height: 1.3;
    opacity: 0.45;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &.is-current .row-title {
    opacity: 1;
    font-weight: 500;
    color: #35c46a;
  }

  .more-btn {
    flex-shrink: 0;
    opacity: 0.45;
    cursor: pointer;
    // Vant 的 ellipsis 是横向三点，旋转 90° 变成竖向三点，与删除按钮风格统一
    transform: rotate(90deg);
  }

  &.is-unavailable {
    opacity: 0.4;
    filter: grayscale(0.6);
    cursor: not-allowed;
  }

  &.is-dragging {
    position: relative;
    z-index: 2;
    background: var(--popup-bg);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25);
    border-radius: 10px;
  }

  .drag-handle {
    flex-shrink: 0;
    padding: 8px 4px;
    color: var(--theme-text, #fff);
    opacity: 0.65;
    cursor: grab;
    touch-action: none;
  }

  .song-tail {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
  }
}

/* 左滑删除：整行跟手左移，右侧露出删除按钮 */
.song-swipe {
  background: transparent;
}

.swipe-delete {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 72px;
  height: 100%;
  border: none;
  font-size: 14px;
  color: #fff;
  background: #e64b3c;
  cursor: pointer;
}

.queue-empty {
  padding: 40px 0;
  text-align: center;
  font-size: 13px;
  opacity: 0.4;
}

.card-foot {
  margin: 0;
  padding: 10px 0 14px;
  text-align: center;
  font-size: 12px;
  opacity: 0.4;
}
</style>
