<template>
  <div class="admin-page">
    <header class="admin-header">
      <button type="button" class="back-btn" @click="goBack">
        <AppIcon name="arrow-left" />
      </button>
      <span class="header-title">播放源管理</span>
      <button type="button" class="refresh-btn" @click="loadList">
        <AppIcon name="arrows-clockwise" />
      </button>
    </header>

    <main class="admin-main">
      <p class="tip">
        禁用后该音源不再出现在播放源列表，已入库的歌曲也不会再展示与播放。
      </p>

      <van-loading v-if="loading" class="page-loading" color="#a78bfa" size="24" />

      <p v-else-if="!list.length" class="empty-tip">
        暂无播放源配置
      </p>

      <section v-for="item in list" :key="item.source" class="source-card">
        <div class="source-info">
          <span class="source-name">{{ item.name }}</span>
          <span class="source-key">{{ item.source }}</span>
          <span v-if="item.enabled === 2" class="source-auto-tip">自动禁用（恢复后自动启用）</span>
          <span v-else-if="item.enabled === 0" class="source-admin-tip">管理员禁用（不自动恢复）</span>
        </div>
        <van-switch
          :model-value="item.enabled === 1"
          :loading="busySource === item.source"
          size="20"
          @update:model-value="value => onToggle(item, value)"
        />
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import type { AdminSongSourceItem } from '@/api/song-source'
import { getAdminSongSources, toggleSongSource } from '@/api/song-source'
import { LOGIN_RETURN_OWNER_KEY } from '@/constants/auth'
import { showToast } from 'vant'
import { useRouter } from 'vue-router'
import { ref } from 'vue'

const router = useRouter()

const loading = ref(false)
const list = ref<AdminSongSourceItem[]>([])
/** 正在切换的音源标识，避免同一行重复点击 */
const busySource = ref('')

async function loadList() {
  loading.value = true
  try {
    list.value = await getAdminSongSources()
  } catch {
    // request 层统一 Toast
  } finally {
    loading.value = false
  }
}

async function onToggle(item: AdminSongSourceItem, value: boolean) {
  if (busySource.value) return
  busySource.value = item.source
  try {
    await toggleSongSource(item.source, value)
    item.enabled = value ? 1 : 0
    item.status = value ? 'enabled' : 'admin_disabled'
    showToast(value ? `已启用「${item.name}」` : `已禁用「${item.name}」`)
  } catch {
    // request 层统一 Toast
  } finally {
    busySource.value = ''
  }
}

function goBack() {
  sessionStorage.setItem(LOGIN_RETURN_OWNER_KEY, '1')
  if (window.history.length > 1) {
    router.back()
    return
  }
  router.replace('/')
}

loadList()
</script>

<style scoped>
.admin-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: #fff;
}

.admin-header {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
  flex-shrink: 0;

  .back-btn,
  .refresh-btn {
    width: 34px;
    height: 34px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.08);
    color: #fff;
    font-size: 18px;
    cursor: pointer;
  }

  .header-title {
    flex: 1;
    font-size: 15px;
    text-align: center;
    opacity: 0.8;
  }
}

.admin-main {
  position: relative;
  z-index: 1;
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px 24px;
  overflow-y: auto;
}

.tip {
  margin: 0 0 4px;
  padding: 0 2px;
  font-size: 11.5px;
  line-height: 1.6;
  opacity: 0.45;
}

.page-loading {
  margin-top: 40%;
  display: block;
}

.empty-tip {
  padding: 40px 0;
  text-align: center;
  font-size: 12px;
  opacity: 0.4;
}

.source-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 14px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.05);
}

.source-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;

  .source-name {
    font-size: 14px;
    font-weight: 600;
  }

  .source-key {
    font-size: 11px;
    opacity: 0.4;
  }

  .source-auto-tip {
    margin-top: 2px;
    font-size: 11px;
    color: #fbbf24;
  }

  .source-admin-tip {
    margin-top: 2px;
    font-size: 11px;
    color: #f87171;
  }
}
</style>
