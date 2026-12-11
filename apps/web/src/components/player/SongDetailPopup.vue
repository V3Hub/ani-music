<template>
  <van-popup
    :show="visible"
    position="bottom"
    round
    teleport="body"
    class="song-detail-popup"
    @update:show="emit('update:visible', $event)"
    @closed="resetDrag"
  >
    <div
      class="detail-sheet"
      :style="dragStyle"
      v-on="dragHandlers"
    >
      <div class="sheet-handle" />

      <template v-if="song">
        <div class="detail-head">
          <img class="cover" :src="song.pic || LOGO_URL" alt="">
          <div class="head-meta">
            <div class="title">
              {{ song.title }}
            </div>
            <div class="singer">
              {{ song.singer || '未知歌手' }}
            </div>
            <div class="tags">
              <span v-if="song.source" class="tag">{{ obfuscateSourceLabel(song.source) }}</span>
              <span v-if="song.unavailable" class="tag is-warn">播放源已停用</span>
            </div>
          </div>
        </div>

        <ul class="detail-list">
          <li
            v-for="row in rows"
            :key="row.label"
            :class="{ editable: row.field }"
            @click="row.field && openEdit(row.field)"
          >
            <span class="label">{{ row.label }}</span>
            <span class="value">
              <span
                v-if="row.color"
                class="theme-combo"
                :style="{ background: row.bgColor || 'transparent' }"
              >
                <span class="combo-pill" :style="{ background: row.color }" />
              </span>
              {{ row.value }}
              <span v-if="row.field" class="edit-badge">
                <van-icon name="edit" class="edit-icon" />
                可补充
              </span>
            </span>
          </li>
        </ul>

        <div v-if="lyricText || isVip" class="lyric-block">
          <div class="lyric-title">
            <span>歌词</span>
            <button
              v-if="isVip && !lyricText"
              type="button"
              class="lyric-edit-btn"
              @click="openLyricEdit"
            >
              补充歌词
            </button>
          </div>
          <pre v-if="lyricText" class="lyric-body">{{ lyricText }}</pre>
          <p v-else class="lyric-empty" @click="openLyricEdit">
            暂无歌词，VIP 用户可点击补充
          </p>
        </div>
      </template>

      <p v-else class="empty-tip">
        没有可展示的歌曲信息
      </p>
    </div>
  </van-popup>

  <van-dialog
    v-model:show="editVisible"
    :title="editTitle"
    show-cancel-button
    :before-close="onSaveEdit"
  >
    <div class="edit-form">
      <input
        v-model="editValue"
        class="edit-input"
        :placeholder="editPlaceholder"
        :maxlength="editField === 'genre' ? 20 : 10"
      >
      <p class="edit-hint">
        {{ editField === 'genre' ? '如：流行、摇滚、民谣、古风' : '支持 年 / 年-月 / 年-月-日，如 2023-05-01' }}
      </p>
    </div>
  </van-dialog>

  <van-dialog
    v-model:show="lyricVisible"
    title="补充歌词"
    show-cancel-button
    :before-close="onSaveLyric"
  >
    <div class="edit-form">
      <textarea
        v-model="lyricInput"
        class="edit-input lyric-input"
        rows="8"
        maxlength="8000"
        placeholder="粘贴 LRC 歌词，如：[00:12.34]第一句歌词"
      />
      <p class="edit-hint">
        支持标准 LRC 格式，带时间轴可在播放页同步滚动
      </p>
    </div>
  </van-dialog>
</template>

<script setup lang="ts">
import type { Song } from '@/types/music'
import type { SongStats } from '@/api/music'
import { getSongDetail, getSongLyric, getSongStats, updateSongExtra } from '@/api/music'
import { useSwipeDownClose } from '@/composables/useSwipeDownClose'
import { obfuscateSourceLabel } from '@/constants/player-ui'
import { deriveBackgroundColor } from '@/services/theme-color'
import { useUserProfileStore } from '@/stores/userProfile'
import { showToast } from 'vant'
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  visible: boolean
  song: Song | null
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
}>()

const LOGO_URL = '/qs.svg'

/** 下滑关闭：仅当详情内容滚动到顶部时才接管手势，避免与内部滚动冲突 */
const {
  dragStyle,
  handlers: dragHandlers,
  reset: resetDrag,
} = useSwipeDownClose({
  onClose: () => emit('update:visible', false),
  threshold: 90,
  lockDirection: true,
  canStart: (event) => {
    const el = event.currentTarget as HTMLElement | null
    return !el || el.scrollTop <= 0
  },
})

/** 展示用数据：先用列表项占位，详情接口返回后覆盖 */
const detail = ref<Song | null>(null)
/** 互动统计与歌词分别来自独立接口，打开时按需拉取 */
const stats = ref<SongStats | null>(null)
const lyric = ref('')

watch([() => props.visible, () => props.song?.id], async ([visible]) => {
  if (!visible)
    return
  detail.value = props.song ? { ...props.song } : null
  stats.value = null
  lyric.value = ''
  if (!props.song?.id)
    return
  const [meta, statResult, lyricText] = await Promise.all([
    getSongDetail(props.song.id).catch(() => null),
    getSongStats(props.song.id).catch(() => null),
    getSongLyric(props.song.id).catch(() => ''),
  ])
  if (meta)
    detail.value = meta
  stats.value = statResult
  lyric.value = lyricText
}, { immediate: true })

const song = computed(() => detail.value)

const profileStore = useUserProfileStore()
const isVip = computed(() => profileStore.vipLevel > 0)

/** 可编辑字段：曲风 / 发行时间（仅未知时对 VIP 开放） */
type EditableField = 'genre' | 'releaseTime'
interface DetailRow {
  label: string
  value: string
  field?: EditableField
  /** 主题色等需要展示实际颜色效果的值 */
  color?: string
  /** 由主题色派生的背景色，与 color 组合展示搭配效果 */
  bgColor?: string
}

const editVisible = ref(false)
const editField = ref<EditableField>('genre')
const editValue = ref('')
const editTitle = computed(() => (editField.value === 'genre' ? '补充曲风' : '补充发行时间'))
const editPlaceholder = computed(() => (editField.value === 'genre' ? '如 流行、摇滚、民谣' : '如 2023-05-01'))

function openEdit(field: EditableField) {
  editField.value = field
  editValue.value = ''
  editVisible.value = true
}

async function onSaveEdit(action: string) {
  if (action !== 'confirm')
    return true
  const value = editValue.value.trim()
  if (!value) {
    showToast('请输入内容')
    return false
  }
  if (editField.value === 'releaseTime' && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)) {
    showToast('格式应为 2023 / 2023-05 / 2023-05-01')
    return false
  }
  if (!props.song?.id)
    return true
  try {
    await updateSongExtra(
      props.song.id,
      editField.value === 'genre' ? { genre: value } : { releaseTime: value },
    )
    const meta = await getSongDetail(props.song.id).catch(() => null)
    if (meta)
      detail.value = meta
    showToast('已补充')
    return true
  } catch {
    return false
  }
}

function formatDuration(sec?: number) {
  const total = Math.max(0, Math.round(Number(sec) || 0))
  if (!total)
    return '未知'
  return `${Math.floor(total / 60)} 分 ${String(total % 60).padStart(2, '0')} 秒`
}

/** 详情字段：尽量把歌曲元信息完整展示出来 */
const rows = computed<DetailRow[]>(() => {
  const item = song.value
  if (!item)
    return []
  const genreUnknown = !String(item.genre || '').trim()
  const releaseUnknown = !String(item.releaseTime || '').trim()
  const list: DetailRow[] = [
    { label: '歌手', value: item.singer || '未知' },
    { label: '专辑', value: item.album || '未知' },
    { label: '曲风', value: item.genre || '未标注', field: genreUnknown && isVip.value ? 'genre' : undefined },
    { label: '时长', value: formatDuration(item.duration) },
    { label: '发行时间', value: item.releaseTime || '未知', field: releaseUnknown && isVip.value ? 'releaseTime' : undefined },
    { label: '听过人数', value: `${stats.value?.listenerCount ?? 0} 人` },
    { label: '被分享', value: `${stats.value?.shareCount ?? 0} 次` },
    { label: '收藏数', value: String(item.favoriteCount ?? 0) },
    { label: '评论数', value: String(stats.value?.commentCount ?? 0) },
    { label: '收录歌单', value: `${stats.value?.playlistCount ?? 0} 个` },
    { label: '主题色', value: item.themeColor || '未取色', color: item.themeColor, bgColor: item.themeColor ? deriveBackgroundColor(item.themeColor) : undefined },
  ]
  list.push({ label: '播放源', value: obfuscateSourceLabel(item.source) })
  return list
})

const lyricText = computed(() => lyric.value.trim())

/** VIP 补充歌词 */
const lyricVisible = ref(false)
const lyricInput = ref('')

function openLyricEdit() {
  lyricInput.value = ''
  lyricVisible.value = true
}

async function onSaveLyric(action: string) {
  if (action !== 'confirm')
    return true
  const text = lyricInput.value.trim()
  if (!text) {
    showToast('请输入歌词')
    return false
  }
  if (!props.song?.id)
    return true
  try {
    await updateSongExtra(props.song.id, { lyric: text })
    lyric.value = text
    showToast('已补充歌词')
    return true
  } catch {
    return false
  }
}
</script>

<style lang="scss" scoped>
.song-detail-popup {
  background: transparent !important;
}

.detail-sheet {
  max-height: 78vh;
  overflow-y: auto;
  padding: 12px 20px 24px;
  color: var(--theme-text, #fff);
  background: var(--popup-bg-raised);
  border-radius: inherit;
  touch-action: pan-y;
}

.sheet-handle {
  width: 40px;
  height: 4px;
  margin: 0 auto 14px;
  border-radius: 999px;
  background: currentColor;
  opacity: 0.3;
}

.detail-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-bottom: 18px;
  border-bottom: 1px solid rgba(128, 128, 128, 0.18);

  .cover {
    width: 72px;
    height: 72px;
    flex-shrink: 0;
    border-radius: 10px;
    object-fit: cover;
    background: rgba(128, 128, 128, 0.16);
  }

  .head-meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .title {
    font-size: 17px;
    font-weight: 600;
    line-height: 1.35;
  }

  .singer {
    font-size: 12.5px;
    opacity: 0.55;
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .tag {
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(128, 128, 128, 0.18);
    font-size: 10.5px;
    white-space: nowrap;

    &.is-warn {
      color: #ffb0a3;
      background: rgba(238, 77, 56, 0.16);
    }
  }
}

.detail-list {
  margin: 0;
  padding: 8px 0 0;
  list-style: none;

  li {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    padding: 11px 0;
    border-bottom: 1px solid rgba(128, 128, 128, 0.1);
    font-size: 13px;

    &:last-child {
      border-bottom: 0;
    }
  }

  .label {
    flex-shrink: 0;
    width: 72px;
    opacity: 0.45;
  }

  .value {
    flex: 1;
    min-width: 0;
    word-break: break-all;
  }

  /* 主题色 + 背景色组合预览：背景色铺底、主题色作为前景元素，直观展示搭配效果 */
  .theme-combo {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 8px;
    margin-right: 8px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 6px;
    vertical-align: -5px;
  }

  .combo-pill {
    width: 24px;
    height: 8px;
    border-radius: 999px;
  }

  li.editable {
    cursor: pointer;

    &:active {
      opacity: 0.75;
    }

    // 可编辑项文字用高对比白色，主题色只做标签底色（主题色本身偏暗，直接当文字色会看不清）
    .value {
      color: #fff;
      opacity: 0.92;
    }
  }

  // 「可补充」标签：比单独一个淡铅笔更醒目，明确告诉 VIP 这里可以点
  .edit-badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-left: 8px;
    padding: 2px 8px;
    border: 1px solid rgba(var(--theme-rgb, 255, 209, 102), 0.6);
    border-radius: 999px;
    background: rgba(var(--theme-rgb, 255, 209, 102), 0.22);
    color: rgba(255, 255, 255, 0.95);
    font-size: 11px;
    line-height: 1.5;
    white-space: nowrap;
    vertical-align: 1px;
  }

  .edit-icon {
    margin-left: 0;
    font-size: 11px;
    opacity: 1;
  }
}

.edit-form {
  padding: 14px 16px 18px;

  .edit-input {
    width: 100%;
    height: 40px;
    padding: 0 12px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 10px;
    background: rgba(128, 128, 128, 0.1);
    color: inherit;
    font-family: inherit;
    font-size: 14px;
    outline: none;
  }

  .edit-hint {
    margin: 8px 0 0;
    font-size: 11px;
    line-height: 1.5;
    opacity: 0.45;
  }

  .lyric-input {
    height: auto;
    padding: 10px 12px;
    line-height: 1.6;
    resize: vertical;
  }
}

.lyric-block {
  margin-top: 10px;

  .lyric-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
    font-size: 12px;
    opacity: 0.45;
  }

  .lyric-edit-btn {
    padding: 2px 10px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 999px;
    background: transparent;
    color: var(--theme-primary, #ffd166);
    font-family: inherit;
    font-size: 11px;
    cursor: pointer;
  }

  .lyric-empty {
    margin: 0;
    padding: 18px 12px;
    border-radius: 12px;
    background: rgba(128, 128, 128, 0.08);
    text-align: center;
    font-size: 12px;
    opacity: 0.55;
    cursor: pointer;
  }

  .lyric-body {
    margin: 0;
    max-height: 180px;
    overflow-y: auto;
    padding: 12px;
    border-radius: 12px;
    background: rgba(128, 128, 128, 0.1);
    font-family: inherit;
    font-size: 12px;
    line-height: 1.7;
    white-space: pre-wrap;
    word-break: break-word;
    opacity: 0.85;
  }
}

.empty-tip {
  padding: 40px 0;
  text-align: center;
  font-size: 12px;
  opacity: 0.4;
}
</style>
