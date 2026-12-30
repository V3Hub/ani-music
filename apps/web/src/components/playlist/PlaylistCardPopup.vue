<template>
  <van-popup
    :show="visible"
    position="bottom"
    round
    teleport="body"
    class="playlist-card-popup"
    @update:show="emit('update:visible', $event)"
  >
    <div class="card-sheet">
      <div class="card-head">
        <h3 class="card-title">
          歌单卡片
        </h3>
        <AppIcon name="x" size="18" class="close-btn" @click="emit('update:visible', false)" />
      </div>

      <div class="card-body">
        <div v-if="loading" class="card-tip">
          生成中…
        </div>
        <img v-else-if="result" class="card-image" :src="result.dataUrl" alt="歌单卡片">
        <div v-else class="card-tip">
          生成失败，请重试
        </div>
      </div>

      <div class="card-actions">
        <button
          v-if="canShare"
          type="button"
          class="card-btn card-btn-primary"
          :class="{ 'is-disabled': !result || loading }"
          @click="onShare"
        >
          分享图片
        </button>
        <button
          type="button"
          class="card-btn"
          :class="{ 'card-btn-primary': !canShare, 'is-disabled': !result || loading }"
          @click="onSave"
        >
          保存图片
        </button>
      </div>
      <p class="card-hint">
        手机端也可以长按图片保存
      </p>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import type { PlaylistItem, Song } from '@/types/music'
import type { PlaylistCardResult } from '@/utils/playlist-card'
import { buildPlaylistCard, canSharePlaylistCardImage, savePlaylistCard, sharePlaylistCardImage } from '@/utils/playlist-card'
import { getShareLink } from '@/utils/share'
import { ref, watch } from 'vue'
import { showToast } from 'vant'

const props = defineProps<{
  visible: boolean
  playlist: PlaylistItem | null
  /** 歌单包含的歌曲：用于展示歌曲列表 */
  songs: Song[]
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
}>()

const loading = ref(false)
const result = ref<PlaylistCardResult | null>(null)
/** 歌单分享链接：二维码复用同一个，避免重复生成 token */
const shareUrl = ref('')
/** 仅支持系统分享图片的浏览器展示「分享图片」按钮 */
const canShare = canSharePlaylistCardImage()

/** 每次打开都按当前歌单与歌曲重新生成，关闭后清空避免展示旧图 */
watch(() => props.visible, async (visible) => {
  if (!visible) {
    result.value = null
    shareUrl.value = ''
    return
  }
  const playlist = props.playlist
  if (!playlist)
    return
  loading.value = true
  result.value = null
  shareUrl.value = ''
  try {
    let link = ''
    if (playlist.id)
      link = await getShareLink('playlist', playlist.id).catch(() => '')
    shareUrl.value = link
    result.value = await buildPlaylistCard(playlist, props.songs, link || undefined)
  } catch (err) {
    console.warn('[playlist-card] 生成失败', err)
    showToast('歌单卡片生成失败，请重试')
  } finally {
    loading.value = false
  }
})

function onSave() {
  if (result.value)
    savePlaylistCard(result.value)
}

/** 调起系统分享面板；失败时回退为保存图片，保证操作有结果 */
async function onShare() {
  if (!result.value || !props.playlist)
    return
  const done = await sharePlaylistCardImage(result.value, props.playlist)
  if (!done) {
    savePlaylistCard(result.value)
  }
}
</script>

<style lang="scss" scoped>
.playlist-card-popup {
  background: var(--popup-bg-raised);
}

.card-sheet {
  display: flex;
  flex-direction: column;
  max-height: 82vh;
  padding: 18px 20px 22px;
  box-sizing: border-box;
  color: var(--theme-text, #fff);
}

.card-head {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;

  .card-title {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    line-height: 24px;
  }

  .close-btn {
    opacity: 0.5;
    cursor: pointer;
  }
}

.card-body {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 14px;
  overflow: hidden;
}

.card-image {
  display: block;
  max-width: 100%;
  max-height: 58vh;
  border-radius: 14px;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.32);
}

.card-tip {
  padding: 60px 0;
  font-size: 13px;
  opacity: 0.5;
}

.card-actions {
  display: flex;
  flex-shrink: 0;
  gap: 12px;
  margin-top: 16px;
}

.card-btn {
  flex: 1;
  height: 44px;
  border: none;
  border-radius: 12px;
  font-family: inherit;
  font-size: 14px;
  color: inherit;
  background: rgba(128, 128, 128, 0.18);
  cursor: pointer;

  &.card-btn-primary {
    color: var(--theme-background, #0a0b16);
    background: var(--theme-text, #fff);
    font-weight: 500;
  }

  &.is-disabled {
    opacity: 0.4;
    pointer-events: none;
  }
}

.card-hint {
  flex-shrink: 0;
  margin: 10px 0 0;
  font-size: 12px;
  text-align: center;
  opacity: 0.4;
}
</style>
