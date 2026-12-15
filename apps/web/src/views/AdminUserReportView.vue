<template>
  <div class="report-page">
    <header class="report-header">
      <button type="button" class="back-btn" @click="goBack">
        <AppIcon name="arrow-left" />
      </button>
      <span class="header-title">举报管理</span>
      <button type="button" class="refresh-btn" @click="reload">
        <AppIcon name="arrows-clockwise" />
      </button>
    </header>

    <main class="report-main">
      <div class="filter-bar">
        <button
          v-for="item in STATUS_TABS"
          :key="item.value"
          type="button"
          class="filter-item"
          :class="{ active: status === item.value }"
          @click="changeStatus(item.value)"
        >
          {{ item.label }}
        </button>
      </div>

      <div class="tool-row">
        <span class="total-tip">共 {{ total }} 条</span>
      </div>

      <van-loading v-if="loading" class="page-loading" color="#a78bfa" size="24" />

      <p v-else-if="!list.length" class="empty-tip">
        暂无举报
      </p>

      <section v-for="item in list" :key="item.id" class="report-card">
        <div class="card-head">
          <span class="state-tag" :class="item.status">
            {{ item.status === 'pending' ? '待处理' : '已处理' }}
          </span>
          <span class="reason-tag">{{ item.reason }}</span>
        </div>

        <ul class="info-list">
          <li>
            <span>被举报人</span>
            <span class="link" @click="openUser(item.targetId)">{{ item.targetName }}</span>
          </li>
          <li>
            <span>举报人</span>
            <span class="link" @click="openUser(item.reporterId)">{{ item.reporterName }}</span>
          </li>
          <li><span>举报时间</span><span>{{ formatTime(item.createTime) }}</span></li>
          <li v-if="item.handleTime"><span>处理时间</span><span>{{ formatTime(item.handleTime) }}</span></li>
        </ul>

        <p v-if="item.detail" class="detail-text">
          {{ item.detail }}
        </p>

        <div class="action-row">
          <button
            type="button"
            class="action-btn toggle"
            :disabled="actingId === item.id"
            @click="toggleResolved(item)"
          >
            {{ item.status === 'resolved' ? '标记待处理' : '标记已处理' }}
          </button>
          <button
            type="button"
            class="action-btn danger"
            :disabled="actingId === item.id"
            @click="removeItem(item)"
          >
            删除
          </button>
        </div>
      </section>

      <button
        v-if="hasMore && !loading"
        type="button"
        class="load-more"
        @click="loadPage(page + 1)"
      >
        加载更多
      </button>
    </main>
  </div>
</template>

<script setup lang="ts">
import type { UserReportItem, UserReportStatus } from '@/api/admin-report'
import { deleteUserReport, getAdminUserReports, updateUserReportStatus } from '@/api/admin-report'
import { showConfirmDialog } from 'vant'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

const PAGE_SIZE = 20
const STATUS_TABS: Array<{ label: string, value: UserReportStatus | 'all' }> = [
  { label: '待处理', value: 'pending' },
  { label: '已处理', value: 'resolved' },
  { label: '全部', value: 'all' },
]

const router = useRouter()
const status = ref<UserReportStatus | 'all'>('pending')
const list = ref<UserReportItem[]>([])
const total = ref(0)
const page = ref(1)
const loading = ref(false)
const actingId = ref('')
const hasMore = computed(() => list.value.length < total.value)

async function loadPage(nextPage: number, append = false) {
  loading.value = true
  try {
    const res = await getAdminUserReports({ status: status.value, page: nextPage, pageSize: PAGE_SIZE })
    list.value = append ? [...list.value, ...(res?.list || [])] : (res?.list || [])
    total.value = Number(res?.total) || 0
    page.value = nextPage
  } catch {
    if (!append)
      list.value = []
  } finally {
    loading.value = false
  }
}

function reload() {
  loadPage(1)
}

function changeStatus(next: UserReportStatus | 'all') {
  if (status.value === next)
    return
  status.value = next
  reload()
}

async function toggleResolved(item: UserReportItem) {
  actingId.value = item.id
  try {
    const next: UserReportStatus = item.status === 'resolved' ? 'pending' : 'resolved'
    await updateUserReportStatus(item.id, next)
    reload()
  } catch { /* request 已提示 */ } finally {
    actingId.value = ''
  }
}

async function removeItem(item: UserReportItem) {
  try {
    await showConfirmDialog({ title: '删除举报', message: '确定删除这条举报记录吗？' })
  } catch {
    return
  }
  actingId.value = item.id
  try {
    await deleteUserReport(item.id)
    reload()
  } catch { /* request 已提示 */ } finally {
    actingId.value = ''
  }
}

function openUser(id: string) {
  if (id)
    router.push(`/user/${id}`)
}

function formatTime(value: string) {
  if (!value)
    return '-'
  return String(value).slice(0, 16)
}

function goBack() {
  if (window.history.length > 1) {
    router.back()
    return
  }
  router.replace('/')
}

onMounted(() => {
  reload()
})
</script>

<style scoped>
.report-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: #fff;
}

.report-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
}

.report-header .back-btn,
.report-header .refresh-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  font-size: 18px;
  cursor: pointer;
}

.report-header .header-title {
  font-size: 15px;
  opacity: 0.8;
}

.report-main {
  flex: 1;
  padding: 16px 16px 36px;
  overflow-y: auto;
}

.filter-bar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.filter-item {
  flex: 1;
  height: 32px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  background: transparent;
  color: rgba(255, 255, 255, 0.6);
  font-size: 12px;
  cursor: pointer;
}

.filter-item.active {
  border-color: #a78bfa;
  background: rgba(167, 139, 250, 0.16);
  color: #c4b5fd;
}

.tool-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.total-tip {
  font-size: 12px;
  opacity: 0.5;
}

.page-loading {
  display: block;
  margin: 60px auto 0;
}

.empty-tip {
  padding-top: 60px;
  text-align: center;
  font-size: 13px;
  opacity: 0.5;
}

.report-card {
  margin-bottom: 12px;
  padding: 14px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.05);
}

.card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.state-tag {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
}

.state-tag.pending {
  background: rgba(255, 176, 32, 0.16);
  color: #ffb020;
}

.state-tag.resolved {
  background: rgba(76, 175, 80, 0.16);
  color: #6ee07a;
}

.reason-tag {
  font-size: 13px;
  font-weight: 600;
}

.info-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.info-list li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
}

.info-list li span:first-child {
  opacity: 0.5;
}

.info-list li span:last-child {
  text-align: right;
  word-break: break-all;
}

.link {
  color: #a78bfa;
  cursor: pointer;
}

.detail-text {
  margin: 10px 0 0;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);
  font-size: 12px;
  line-height: 1.6;
  opacity: 0.8;
  word-break: break-all;
}

.action-row {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.action-btn {
  flex: 1;
  height: 34px;
  border-radius: 10px;
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}

.action-btn.toggle {
  border: 1px solid rgba(167, 139, 250, 0.4);
  background: rgba(167, 139, 250, 0.12);
  color: #c4b5fd;
}

.action-btn.danger {
  border: 1px solid rgba(255, 92, 124, 0.4);
  background: rgba(255, 92, 124, 0.12);
  color: #ff5c7c;
}

.action-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.load-more {
  display: block;
  width: 100%;
  height: 38px;
  margin-top: 4px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  background: transparent;
  color: rgba(255, 255, 255, 0.7);
  font-size: 13px;
  cursor: pointer;
}
</style>
