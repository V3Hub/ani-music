<template>
  <van-popup
    :show="visible"
    position="bottom"
    round
    teleport="body"
    class="playlist-action-popup"
    @update:show="emit('update:visible', $event)"
    @closed="resetDrag"
  >
    <div class="playlist-action-sheet" :style="dragStyle" v-on="dragHandlers">
      <div class="sheet-handle" />

      <div v-if="playlist" class="sheet-head">
        <div class="head-cover">
          <van-image width="100%" height="100%" radius="8" fit="cover" :src="playlist.pic || LOGO_URL">
            <template #error>
              <img class="cover-fallback" :src="LOGO_URL" alt="">
            </template>
          </van-image>
        </div>
        <div class="head-meta">
          <div class="head-name">
            {{ playlist.name }}
          </div>
          <div class="head-owner">
            <span>@{{ ownerName }}</span>
            <VipBadge :level="playlist.vip_level" small />
            <span>· {{ shareCount ?? 0 }} 人分享</span>
          </div>
        </div>
      </div>

      <div class="action-list">
        <button v-if="isOwner || profileStore.isAdmin" type="button" class="action-item" @click="emit('delete')">
          <AppIcon name="trash" size="22" class="action-icon" />
          <span>删除歌单</span>
        </button>
        <button v-else-if="collected" type="button" class="action-item" @click="emit('unsubscribe')">
          <AppIcon name="star-fill" size="22" class="action-icon" />
          <span>取消收藏</span>
        </button>
        <button v-else type="button" class="action-item" @click="emit('favorite')">
          <AppIcon name="star" size="22" class="action-icon" />
          <span>收藏歌单</span>
        </button>
        <button type="button" class="action-item" @click="emit('share')">
          <AppIcon name="share-network" size="22" class="action-icon" />
          <span>分享歌单</span>
        </button>
        <button type="button" class="action-item" @click="emit('card')">
          <AppIcon name="image" size="22" class="action-icon" />
          <span>歌单卡片</span>
        </button>
      </div>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import type { PlaylistItem } from '@/types/music'
import VipBadge from '@/components/common/VipBadge.vue'
import { resolveDisplayName } from '@/utils/user-token'
import { useSwipeDownClose } from '@/composables/useSwipeDownClose'
import { useUserProfileStore } from '@/stores/userProfile'
import { computed } from 'vue'

const props = defineProps<{
  visible: boolean
  playlist: PlaylistItem | null
  isOwner: boolean
  /** 是否是自己的收藏列表里的歌单（非本人创建） */
  collected?: boolean
  /** 歌单分享人数 */
  shareCount?: number
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
  (e: 'favorite'): void
  (e: 'unsubscribe'): void
  (e: 'delete'): void
  (e: 'share'): void
  (e: 'card'): void
}>()

/** 管理员可删除任意歌单 */
const profileStore = useUserProfileStore()

/** 作者展示名：真实昵称优先，其次 userToken，最后 guest */
const ownerName = computed(() => resolveDisplayName({
  nickname: props.playlist?.nickname,
  userToken: props.playlist?.userToken,
}))

const LOGO_URL = '/qs.svg'

// ========== 下拉关闭 ==========
const { dragStyle, handlers: dragHandlers, reset: resetDrag } = useSwipeDownClose({
  onClose: () => emit('update:visible', false),
})
</script>

<style lang="scss" scoped>
.playlist-action-popup {
  // 背景交给内容层：下拉拖动时背景跟内容一起移动
  background: transparent !important;
}

.playlist-action-sheet {
  padding: 8px 20px 20px;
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

.sheet-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0 18px;
  border-bottom: 1px solid rgba(128, 128, 128, 0.18);

  .head-cover {
    flex-shrink: 0;
    width: 44px;
    height: 44px;
    overflow: hidden;
    border-radius: 8px;
  }

  .cover-fallback {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    padding: 10px;
    object-fit: contain;
    background: rgba(128, 128, 128, 0.16);
  }

  .head-meta {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .head-name {
    overflow: hidden;
    font-size: 16px;
    font-weight: 500;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .head-owner {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    opacity: 0.55;
  }
}

.action-list {
  display: flex;
  flex-direction: column;
  padding-top: 6px;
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
}
</style>
