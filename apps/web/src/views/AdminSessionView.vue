<template>
  <div class="admin-page">
    <header class="admin-header">
      <button type="button" class="back-btn" @click="goBack">
        <AppIcon name="arrow-left" />
      </button>
      <span class="header-title">登录会话</span>
      <button type="button" class="refresh-btn" @click="loadList(1)">
        <AppIcon name="arrows-clockwise" />
      </button>
    </header>

    <main class="admin-main">
      <!-- 搜索 -->
      <div class="search-row">
        <AppIcon name="magnifying-glass" class="search-icon" />
        <input
          v-model="keyword"
          class="search-input"
          placeholder="用户名 / 昵称 / 机型 / 系统 / 浏览器"
          @keyup.enter="loadList(1)"
        >
        <button
          v-if="keyword"
          type="button"
          class="search-clear"
          @click="clearKeyword"
        >
          <AppIcon name="x-circle-fill" />
        </button>
      </div>

      <van-loading v-if="loading" class="page-loading" color="#a78bfa" size="24" />

      <p v-else-if="!list.length" class="empty-tip">
        暂无登录会话
      </p>

      <section v-for="item in list" :key="item.id" class="session-card">
        <div class="session-head">
          <span class="nickname">
            {{ item.nickname || (`@${item.username}`) }}
          </span>
          <span v-if="item.vipLevel > 0" class="tag vip">{{ formatVipLabel(item.vipLevel) }}</span>
          <span class="tag device">{{ deviceTypeLabel(item.deviceType) }}</span>
        </div>
        <div class="session-meta">
          <span v-if="item.username">@{{ item.username }}</span>
          <span v-if="item.deviceModel">· {{ item.deviceModel }}</span>
        </div>
        <div class="session-info">
          <span v-if="item.os" class="info-chip">{{ item.os }}</span>
          <span v-if="item.browser" class="info-chip">{{ item.browser }}</span>
        </div>
        <div class="session-time">登录 {{ item.loginTime?.slice(0, 16) || '-' }}</div>
      </section>

      <div v-if="list.length && list.length >= pageSize" class="more-area">
        <button
          type="button"
          class="more-btn-big"
          :disabled="loadingMore || !hasMore"
          @click="loadList(page + 1)"
        >
          {{ loadingMore ? '加载中…' : hasMore ? '加载更多' : '到底了' }}
        </button>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { getAdminSessions } from '@/api/admin-user'
import type { AdminSessionItem } from '@/api/admin-user'
import { LOGIN_RETURN_OWNER_KEY } from '@/constants/auth'
import { formatVipLabel } from '@/utils/vip'
import { useRouter } from 'vue-router'
import { ref, computed } from 'vue'

const router = useRouter()

const loading = ref(false)
const loadingMore = ref(false)
const list = ref<AdminSessionItem[]>([])
const page = ref(1)
const pageSize = 20
const total = ref(0)
const keyword = ref('')

/** 设备类型中文标签，兜底显示原始值 */
const DEVICE_TYPE_LABEL: Record<string, string> = {
  phone: '手机',
  tablet: '平板',
  desktop: '电脑',
  tv: '电视',
}

const hasMore = computed(() => list.value.length < total.value)

function deviceTypeLabel(type: string): string {
  return DEVICE_TYPE_LABEL[type] || type || '未知'
}

async function loadList(p = 1) {
  const append = p > 1
  if (append) loadingMore.value = true
  else loading.value = true
  page.value = p
  try {
    const data = await getAdminSessions({
      page: p,
      pageSize,
      keyword: keyword.value.trim() || undefined,
    })
    if (append)
      list.value = [...list.value, ...data.list]
    else
      list.value = data.list
    total.value = data.total
  } catch {
    // request 层统一 Toast
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

function clearKeyword() {
  keyword.value = ''
  loadList(1)
}

function goBack() {
  sessionStorage.setItem(LOGIN_RETURN_OWNER_KEY, '1')
  if (window.history.length > 1) {
    router.back()
    return
  }
  router.replace('/')
}

loadList(1)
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

.search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);

  .search-icon {
    flex-shrink: 0;
    opacity: 0.5;
  }

  .search-input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 13px;
    outline: none;

    &::placeholder {
      opacity: 0.4;
    }
  }

  .search-clear {
    flex-shrink: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    opacity: 0.5;
    cursor: pointer;
  }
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

.session-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.05);
}

.session-head {
  display: flex;
  align-items: center;
  gap: 6px;

  .nickname {
    font-size: 13px;
    font-weight: 600;
  }
}

.tag {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 16px;

  &.vip {
    background: rgba(255, 193, 7, 0.18);
    color: #ffd54f;
  }

  &.device {
    background: rgba(127, 90, 240, 0.18);
    color: #b7a4ff;
  }
}

.session-meta {
  font-size: 11px;
  opacity: 0.5;
}

.session-info {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;

  .info-chip {
    padding: 2px 8px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 999px;
    font-size: 11px;
    opacity: 0.75;
  }
}

.session-time {
  font-size: 11px;
  opacity: 0.4;
}

.more-area {
  display: flex;
  justify-content: center;
  padding: 6px 0;

  .more-btn-big {
    padding: 7px 18px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font-size: 12px;
    opacity: 0.75;
    cursor: pointer;

    &:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }
  }
}
</style>
