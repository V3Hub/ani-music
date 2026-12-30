<template>
  <van-popup
    :show="visible"
    position="right"
    :style="{ width: '100%', height: '100%' }"
    class="lyric-correct-popup"
    teleport="body"
    @update:show="emit('update:visible', $event)"
  >
    <div class="correct-wrap">
      <div class="correct-header">
        <AppIcon name="arrow-left" size="20" class="back-icon" @click="emit('update:visible', false)" />
        <div class="header-title">
          歌词矫正
        </div>
        <button type="button" class="save-btn" :disabled="saving" @click="onSave">
          {{ saving ? '保存中…' : '保存' }}
        </button>
      </div>

      <div class="correct-toolbar">
        <div class="playback-info">
          <span class="current-time">{{ formatTime(player.currentTime) }}</span>
          <button v-if="isCurrentSong" type="button" class="mini-btn" @click="toggle">
            <AppIcon :name="player.isPlaying ? 'pause' : 'play'" size="13" />
            {{ player.isPlaying ? '暂停' : '播放' }}
          </button>
        </div>
        <div class="toolbar-actions">
          <button type="button" class="mini-btn" :disabled="refetching" @click="onRefetch">
            {{ refetching ? '拉取中…' : '远程重新拉取' }}
          </button>
          <button type="button" class="mini-btn" @click="shiftAll(-0.5)">
            -0.5s
          </button>
          <button type="button" class="mini-btn" @click="shiftAll(0.5)">
            +0.5s
          </button>
        </div>
      </div>

      <p class="correct-hint">
        <template v-if="isCurrentSong">
          播放歌曲后点「同步当前」把该行时间对齐到当前进度，「试听」跳到该行时间；也可手动修改时间或整体偏移。
        </template>
        <template v-else>
          当前未播放该歌曲，无法同步播放进度；可手动修改时间或整行文本。
        </template>
      </p>

      <div class="correct-body">
        <div v-if="!lines.length" class="empty-tip">
          暂无歌词，可点击「远程重新拉取」或手动添加字幕
        </div>

        <div v-for="(line, index) in lines" :key="index" class="line-row">
          <div class="line-top">
            <input
              class="time-input"
              :value="formatTime(line.time)"
              inputmode="decimal"
              placeholder="mm:ss.xx"
              @change="onTimeChange(index, $event)"
            >
            <button
              type="button"
              class="row-btn"
              :disabled="!isCurrentSong"
              @click="syncCurrent(index)"
            >
              同步当前
            </button>
            <button
              type="button"
              class="row-btn"
              :disabled="!isCurrentSong"
              @click="seekToLine(index)"
            >
              试听
            </button>
            <button type="button" class="row-btn is-danger" @click="removeLine(index)">
              删除
            </button>
          </div>
          <input
            v-model="line.txt"
            class="text-input"
            placeholder="歌词内容"
            @input="dirty = true"
          >
        </div>

        <button type="button" class="add-btn" @click="addLine">
          + 添加一行字幕
        </button>
      </div>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import type { Song } from '@/types/music'
import { getLyricList, refetchSongLyric, saveSongLyric } from '@/api/music'
import { applyLyricText } from '@/services/lyric-cache'
import { seek, toggle } from '@/services/audio-player'
import { usePlayerStore } from '@/stores/player'
import { showToast } from 'vant'
import { computed, ref, watch } from 'vue'

interface EditLine {
  time: number
  txt: string
}

const props = defineProps<{
  visible: boolean
  song: Song | null
  lrc: string
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
  (e: 'updated', lrc: string): void
}>()

const player = usePlayerStore()
const lines = ref<EditLine[]>([])
const dirty = ref(false)
const saving = ref(false)
const refetching = ref(false)

const isCurrentSong = computed(() => {
  if (!props.song?.id || !player.currentSong?.id)
    return false
  return String(player.currentSong.id) === String(props.song.id)
})

function formatTime(seconds: number) {
  const total = Math.max(0, Number(seconds) || 0)
  const centis = Math.round(total * 100)
  const m = Math.floor(centis / 6000)
  const s = Math.floor((centis % 6000) / 100)
  const cs = centis % 100
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
}

function parseTime(text: string): number | null {
  const value = text.trim()
  const match = value.match(/^(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?$/)
  if (match) {
    const minutes = Number(match[1])
    const seconds = Number(match[2])
    if (seconds >= 60)
      return null
    const ms = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0
    return minutes * 60 + seconds + ms
  }
  if (/^\d+(?:\.\d+)?$/.test(value))
    return Number(value)
  return null
}

function loadLyric(text: string) {
  const parsed = getLyricList(text)
  if (parsed.length) {
    lines.value = parsed.map(line => ({ time: line.time, txt: line.txt }))
    return
  }
  const plain = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  lines.value = plain.map(txt => ({ time: 0, txt }))
}

watch(
  () => [props.visible, props.song?.id] as const,
  ([visible]) => {
    if (!visible)
      return
    loadLyric(props.lrc)
    dirty.value = false
  },
  { immediate: true },
)

watch(
  () => props.lrc,
  (lrc) => {
    if (props.visible && !dirty.value)
      loadLyric(lrc)
  },
)

function onTimeChange(index: number, event: Event) {
  const input = event.target as HTMLInputElement
  const line = lines.value[index]
  if (!line)
    return
  const value = parseTime(input.value)
  if (value == null) {
    showToast('时间格式应为 mm:ss.xx 或秒数')
    input.value = formatTime(line.time)
    return
  }
  line.time = Math.round(Math.max(0, value) * 100) / 100
  input.value = formatTime(line.time)
  dirty.value = true
}

function syncCurrent(index: number) {
  if (!isCurrentSong.value) {
    showToast('当前未播放该歌曲，无法同步进度')
    return
  }
  const line = lines.value[index]
  if (!line)
    return
  line.time = Math.round(Math.max(0, player.currentTime) * 100) / 100
  dirty.value = true
}

function seekToLine(index: number) {
  if (!isCurrentSong.value) {
    showToast('当前未播放该歌曲，无法试听')
    return
  }
  const line = lines.value[index]
  if (line)
    seek(Math.max(0, line.time))
}

function shiftAll(delta: number) {
  for (const line of lines.value)
    line.time = Math.round(Math.max(0, line.time + delta) * 100) / 100
  if (lines.value.length)
    dirty.value = true
}

function addLine() {
  const last = lines.value[lines.value.length - 1]
  let time = 0
  if (isCurrentSong.value)
    time = Math.round(Math.max(0, player.currentTime) * 100) / 100
  else if (last)
    time = Math.round((last.time + 2) * 100) / 100
  lines.value.push({ time, txt: '' })
  dirty.value = true
}

function removeLine(index: number) {
  lines.value.splice(index, 1)
  dirty.value = true
}

function buildLrc() {
  return lines.value
    .map(line => ({
      time: Math.round(Math.max(0, line.time) * 100) / 100,
      txt: line.txt.trim(),
    }))
    .filter(line => line.txt)
    .sort((a, b) => a.time - b.time)
    .map(line => `[${formatTime(line.time)}]${line.txt}`)
    .join('\n')
}

/** 把新歌词同步到当前歌曲、播放队列与缓存，播放页立即生效 */
function applyToAll(lrc: string) {
  applyLyricText(props.song, lrc)
  const targetId = props.song?.id
  if (targetId != null) {
    const queueSong = player.playList.find(song => String(song.id) === String(targetId))
    applyLyricText(queueSong, lrc)
    if (player.currentSong && String(player.currentSong.id) === String(targetId))
      applyLyricText(player.currentSong, lrc)
  }
  emit('updated', lrc)
}

async function onRefetch() {
  if (!props.song?.id || refetching.value)
    return
  refetching.value = true
  try {
    const next = await refetchSongLyric(props.song.id)
    if (!next) {
      showToast('未拉取到可用歌词')
      return
    }
    loadLyric(next)
    dirty.value = false
    applyToAll(next)
    showToast('已远程重新拉取并覆盖')
  } catch {
    // 请求层已提示错误
  } finally {
    refetching.value = false
  }
}

async function onSave() {
  if (!props.song?.id || saving.value)
    return
  const lrc = buildLrc()
  if (!lrc) {
    showToast('请先填写歌词内容')
    return
  }
  saving.value = true
  try {
    const saved = await saveSongLyric(props.song.id, lrc)
    dirty.value = false
    applyToAll(saved)
    showToast('歌词已保存')
    emit('update:visible', false)
  } catch {
    // 请求层已提示错误
  } finally {
    saving.value = false
  }
}
</script>

<style lang="scss" scoped>
.lyric-correct-popup {
  background: transparent !important;
}

.correct-wrap {
  height: 100%;
  display: flex;
  flex-direction: column;
  color: var(--theme-text, #fff);
  background: var(--popup-bg);
}

.correct-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid rgba(128, 128, 128, 0.18);

  .back-icon {
    flex-shrink: 0;
    color: var(--theme-text, #fff);
    cursor: pointer;
  }

  .header-title {
    flex: 1;
    text-align: center;
    font-size: 16px;
    font-weight: 600;
  }

  .save-btn {
    flex-shrink: 0;
    min-width: 56px;
    height: 30px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: rgba(var(--theme-rgb, 255, 209, 102), 0.92);
    color: #1a1a1a;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;

    &:disabled {
      opacity: 0.55;
      cursor: default;
    }
  }
}

.correct-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px 0;

  .playback-info {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .current-time {
    font-size: 14px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  .toolbar-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
}

.mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid rgba(128, 128, 128, 0.28);
  border-radius: 999px;
  background: rgba(128, 128, 128, 0.12);
  color: inherit;
  font-size: 11.5px;
  cursor: pointer;

  &:disabled {
    opacity: 0.35;
    cursor: default;
  }
}

.correct-hint {
  margin: 8px 16px 0;
  font-size: 11px;
  line-height: 1.5;
  opacity: 0.45;
}

.correct-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px calc(20px + env(safe-area-inset-bottom));
}

.empty-tip {
  padding: 48px 0;
  text-align: center;
  font-size: 12px;
  opacity: 0.45;
}

.line-row {
  padding: 10px 0;
  border-bottom: 1px solid rgba(128, 128, 128, 0.12);

  .line-top {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 7px;
  }

  .time-input {
    width: 90px;
    height: 28px;
    padding: 0 8px;
    border: 1px solid rgba(128, 128, 128, 0.28);
    border-radius: 8px;
    background: rgba(128, 128, 128, 0.1);
    color: inherit;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    outline: none;

    &:focus {
      border-color: rgba(var(--theme-rgb, 255, 209, 102), 0.75);
    }
  }

  .text-input {
    width: 100%;
    height: 36px;
    padding: 0 10px;
    border: 1px solid rgba(128, 128, 128, 0.24);
    border-radius: 9px;
    background: rgba(128, 128, 128, 0.08);
    color: inherit;
    font-size: 13px;
    outline: none;

    &:focus {
      border-color: rgba(var(--theme-rgb, 255, 209, 102), 0.75);
    }
  }
}

.row-btn {
  flex-shrink: 0;
  height: 28px;
  padding: 0 9px;
  border: 1px solid rgba(128, 128, 128, 0.28);
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font-size: 11.5px;
  cursor: pointer;

  &:disabled {
    opacity: 0.35;
    cursor: default;
  }

  &.is-danger {
    color: #ffb0a3;
    border-color: rgba(238, 77, 56, 0.35);
  }
}

.add-btn {
  width: 100%;
  height: 38px;
  margin-top: 14px;
  border: 1px dashed rgba(128, 128, 128, 0.35);
  border-radius: 10px;
  background: transparent;
  color: inherit;
  font-size: 12.5px;
  opacity: 0.75;
  cursor: pointer;
}
</style>
