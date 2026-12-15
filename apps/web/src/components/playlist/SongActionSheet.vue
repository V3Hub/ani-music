<template>
  <van-popup
    :show="visible"
    position="bottom"
    round
    teleport="body"
    class="song-action-popup"
    @update:show="emit('update:visible', $event)"
    @closed="resetDrag"
  >
    <div class="song-action-sheet" :style="dragStyle" v-on="dragHandlers">
      <div class="sheet-handle" />

      <div v-if="song" class="song-head">
        <van-image width="56" height="56" radius="8" fit="cover" :src="song.pic || LOGO_URL">
          <template #error>
            <img class="cover-fallback" :src="LOGO_URL" alt="">
          </template>
        </van-image>
        <div class="song-meta">
          <div class="song-title">
            {{ song.title }}
          </div>
          <div class="song-sub">
            {{ song.singer }}<template v-if="song.album"> · {{ song.album }}</template>
          </div>
        </div>
      </div>

      <div class="action-list">
        <button type="button" class="action-item" @click="emit('favorite')">
          <AppIcon :name="isFavorite ? 'heart-fill' : 'heart'" size="22" class="action-icon" />
          <span>{{ isFavorite ? '取消喜欢' : '喜欢' }}</span>
        </button>
        <button type="button" class="action-item" @click="emit('addToPlaylist')">
          <AppIcon name="list-plus" :size="22" class="action-icon" />
          <span>添加到歌单</span>
        </button>
        <button type="button" class="action-item" @click="emit('similar')">
          <AppIcon name="lightning" size="22" class="action-icon" />
          <span>相似歌曲</span>
          <span class="action-vip">VIP</span>
        </button>
        <button type="button" class="action-item" @click="emit('share')">
          <AppIcon name="share-network" size="22" class="action-icon" />
          <span>分享歌曲</span>
        </button>
        <button type="button" class="action-item" @click="emit('detail')">
          <AppIcon name="info" size="22" class="action-icon" />
          <span>查看详细</span>
        </button>
        <button type="button" class="action-item" @click="emit('download')">
          <AppIcon name="download-simple" :size="22" class="action-icon" />
          <span>下载歌曲</span>
        </button>
        <button v-if="canDelete" type="button" class="action-item" @click="emit('delete')">
          <AppIcon name="trash" size="22" class="action-icon" />
          <span>删除</span>
        </button>
      </div>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import type { Song } from '@/types/music'
import { useSwipeDownClose } from '@/composables/useSwipeDownClose'

defineProps<{
  visible: boolean
  song: Song | null
  isFavorite: boolean
  canDelete: boolean
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
  (e: 'favorite'): void
  (e: 'addToPlaylist'): void
  (e: 'similar'): void
  (e: 'share'): void
  (e: 'detail'): void
  (e: 'download'): void
  (e: 'delete'): void
}>()

const LOGO_URL = '/qs.svg'

// ========== 下拉关闭 ==========
const { dragStyle, handlers: dragHandlers, reset: resetDrag } = useSwipeDownClose({
  onClose: () => emit('update:visible', false),
})
</script>

<style lang="scss" scoped>
.song-action-popup {
  // 背景交给内容层：下拉拖动时背景跟内容一起移动
  background: transparent !important;
}

.song-action-sheet {
  padding: 12px 20px 20px;
  color: var(--theme-text, #fff);
  background: var(--popup-bg-raised);
  border-radius: inherit;
  touch-action: none;
  will-change: transform;
}

.sheet-handle {
  width: 40px;
  height: 4px;
  margin: 0 auto 12px;
  border-radius: 999px;
  /* 跟随主题文字色：深浅背景下都清晰可见 */
  background: currentColor;
  opacity: 0.3;
}

.song-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0 20px;
  border-bottom: 1px solid rgba(128, 128, 128, 0.18);

  .cover-fallback {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    padding: 14px;
    object-fit: contain;
    background: rgba(128, 128, 128, 0.16);
  }

  .song-meta {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .song-title {
    overflow: hidden;
    font-size: 16px;
    font-weight: 500;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .song-sub {
    overflow: hidden;
    font-size: 12px;
    white-space: nowrap;
    text-overflow: ellipsis;
    opacity: 0.55;
  }
}

.action-list {
  display: flex;
  flex-direction: column;
  padding-top: 4px;
}

.action-item {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px 2px;
  border: none;
  font-size: 15px;
  color: inherit;
  text-align: left;
  background: transparent;
  cursor: pointer;

  .action-icon {
    flex-shrink: 0;
    opacity: 0.85;
  }

  // 会员专属标记
  .action-vip {
    margin-left: -8px;
    padding: 1px 7px;
    border: 1px solid rgba(242, 201, 125, 0.4);
    border-radius: 999px;
    font-size: 10px;
    color: #f2c97d;
  }
}
</style>
