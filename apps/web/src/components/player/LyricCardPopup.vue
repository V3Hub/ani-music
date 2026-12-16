<template>
  <van-popup
    :show="visible"
    position="bottom"
    round
    teleport="body"
    class="lyric-card-popup"
    @update:show="emit('update:visible', $event)"
  >
    <div class="card-sheet">
      <div class="card-head">
        <h3 class="card-title">
          歌词卡片
        </h3>
        <AppIcon name="x" size="18" class="close-btn" @click="emit('update:visible', false)" />
      </div>

      <div class="card-body">
        <div v-if="loading" class="card-tip">
          生成中…
        </div>
        <img v-else-if="result" class="card-image" :src="result.dataUrl" alt="歌词卡片">
        <div v-else class="card-tip">
          生成失败，请重试
        </div>
      </div>

      <div class="card-actions">
        <button
          type="button"
          class="card-btn"
          :class="{ 'is-disabled': !result || loading }"
          @click="onSave"
        >
          保存图片
        </button>
        <button
          type="button"
          class="card-btn"
          :class="{ 'is-disabled': !result || loading }"
          @click="onCopyLink"
        >
          复制链接
        </button>
        <button
          v-if="canShare"
          type="button"
          class="card-btn card-btn-primary"
          :class="{ 'is-disabled': !result || loading }"
          @click="onShare"
        >
          图文分享
        </button>
      </div>
      <p class="card-hint">
        手机端也可以长按图片保存
      </p>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import type { Song } from '@/types/music'
import type { LyricCardResult } from '@/utils/lyric-card'
import { buildLyricCard, copyLyricCardLink, saveLyricCard, shareLyricCardImageText } from '@/utils/lyric-card'
import { getShareLink } from '@/utils/share'
import { computed, ref, watch } from 'vue'
import { showToast } from 'vant'

const props = defineProps<{
  visible: boolean
  song: Song | null
  /** 当前播放进度：用于截取当前时间点附近的歌词 */
  currentTime: number
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
}>()

const loading = ref(false)
const result = ref<LyricCardResult | null>(null)
/** 歌曲分享链接：二维码、复制链接、图文分享复用同一个，避免重复生成 token */
const shareUrl = ref('')
/** 系统分享只在支持的设备上展示「图文分享」按钮 */
const canShare = computed(() => {
  const nav = navigator as Navigator & { share?: unknown }
  return typeof nav.share === 'function'
})

/** 每次打开都按当前歌曲与进度重新生成，关闭后清空避免展示上一首的旧图 */
watch(() => props.visible, async (visible) => {
  if (!visible) {
    result.value = null
    shareUrl.value = ''
    return
  }
  const song = props.song
  if (!song)
    return
  loading.value = true
  result.value = null
  shareUrl.value = ''
  try {
    let link = ''
    if (song.id)
      link = await getShareLink('song', song.id).catch(() => '')
    shareUrl.value = link
    result.value = await buildLyricCard(song, props.currentTime, link || undefined)
  } catch (err) {
    console.warn('[lyric-card] 生成失败', err)
    showToast('歌词卡片生成失败，请重试')
  } finally {
    loading.value = false
  }
})

function onSave() {
  if (result.value)
    saveLyricCard(result.value)
}

function onCopyLink() {
  if (props.song)
    copyLyricCardLink(props.song, shareUrl.value || undefined)
}

/** 图文分享失败（浏览器不支持或用户拒绝）时退回保存图片，保证有结果 */
async function onShare() {
  if (!result.value || !props.song)
    return
  const shared = await shareLyricCardImageText(result.value, props.song, shareUrl.value || undefined)
  if (!shared)
    saveLyricCard(result.value)
}
</script>

<style lang="scss" scoped>
.lyric-card-popup {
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
