<template>
  <div class="banned-page">
    <main class="banned-main">
      <section class="banned-card">
        <div class="ban-icon">
          <AppIcon name="lock-simple" />
        </div>
        <h1 class="banned-title">
          账号已被封禁
        </h1>
        <p class="banned-subtitle">
          {{ remainingText }}
        </p>

        <!-- 用户信息 -->
        <div class="user-card">
          <img class="user-avatar" :src="avatarSrc" alt="">
          <div class="user-meta">
            <div class="user-name-row">
              <span class="user-name">{{ displayName }}</span>
              <VipBadge v-if="vipLevel > 0" :level="vipLevel" small />
            </div>
            <span class="user-username">@{{ profile?.username || '未设置用户名' }}</span>
          </div>
        </div>

        <!-- 封禁详情 -->
        <ul class="info-list">
          <li>
            <span class="info-label">用户 ID</span>
            <span class="info-value">{{ profile?.id || '-' }}</span>
          </li>
          <li>
            <span class="info-label">账号状态</span>
            <span class="info-value danger">已封禁</span>
          </li>
          <li>
            <span class="info-label">封禁原因</span>
            <span class="info-value reason">{{ banReasonText }}</span>
          </li>
          <li>
            <span class="info-label">封禁截止</span>
            <span class="info-value">{{ banUntilText }}</span>
          </li>
          <li>
            <span class="info-label">剩余时间</span>
            <span class="info-value">{{ remainingText }}</span>
          </li>
        </ul>

        <div class="actions">
          <button type="button" class="action-btn primary" @click="goLogin">
            去登录
          </button>
          <button type="button" class="action-btn" @click="goRegister">
            去注册
          </button>
        </div>

        <p class="banned-note">
          被封禁账号仅可访问登录、注册与个人信息；重新注册并等待管理员审批通过后，可使用新账号正常登录
        </p>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { getUserProfile } from '@/api/user'
import VipBadge from '@/components/common/VipBadge.vue'
import { useUserStore } from '@/stores/user'
import type { UserProfile } from '@/types/user'
import { resolveAvatarOrDefault } from '@/utils/avatar'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const userStore = useUserStore()
const profile = ref<UserProfile | null>(null)

const displayName = computed(() => profile.value?.nickname || profile.value?.username || '当前用户')
const avatarSrc = computed(() => resolveAvatarOrDefault(
  profile.value?.avatar,
  profile.value?.username || profile.value?.id || 'banned',
))
const vipLevel = computed(() => Number(profile.value?.vipLevel) || 0)

const banReasonText = computed(() => {
  if (profile.value)
    return profile.value.banReason || '未提供原因'
  return userStore.banInfo?.reason || '未提供原因'
})

const banUntil = computed(() => {
  if (profile.value)
    return profile.value.banUntil || ''
  return userStore.banInfo?.banUntil || ''
})

const banUntilText = computed(() => (banUntil.value ? `${formatTime(banUntil.value)} 解封` : '永久封禁'))

const remainingText = computed(() => {
  if (!banUntil.value)
    return '永久封禁'
  const end = new Date(`${banUntil.value.replace(' ', 'T')}Z`).getTime()
  if (!Number.isFinite(end) || end <= Date.now())
    return '即将解封'
  const diff = end - Date.now()
  const days = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)
  const minutes = Math.floor((diff % 3600000) / 60000)
  if (days > 0)
    return `还剩 ${days} 天 ${hours} 小时`
  if (hours > 0)
    return `还剩 ${hours} 小时 ${minutes} 分钟`
  return `还剩 ${Math.max(1, minutes)} 分钟`
})

/** 服务端时间为 UTC（YYYY-MM-DD HH:MM:SS），补 Z 后按本地时区展示 */
function formatTime(value: string) {
  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`)
  if (Number.isNaN(date.getTime()))
    return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

async function loadProfile() {
  if (!userStore.getToken()) {
    router.replace('/login')
    return
  }
  try {
    const data = await getUserProfile()
    // 已解封（或当前会话并非被封禁账号）：清除封禁态并回到首页
    if (data.status !== 'banned') {
      userStore.clearBanInfo()
      router.replace('/')
      return
    }
    profile.value = data
    userStore.setBanInfo({ reason: data.banReason || '', banUntil: data.banUntil || '' })
  } catch {
    // 401 等由请求拦截器统一处理；其余错误保留 store 中已有封禁信息展示
  }
}

function goLogin() {
  router.push('/login')
}

function goRegister() {
  router.push('/register')
}

onMounted(loadProfile)
</script>

<style scoped>
.banned-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: #fff;
}

.banned-main {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: 28px 22px 40px;
  overflow-y: auto;
}

.banned-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  max-width: 440px;
  padding: 26px 22px 24px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 22px;
  background: rgba(255, 255, 255, 0.05);
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.32);
}

.ban-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 62px;
  height: 62px;
  margin-bottom: 14px;
  border-radius: 50%;
  background: rgba(255, 107, 129, 0.16);
  color: #ff6b81;
  font-size: 30px;
}

.banned-title {
  margin: 0 0 6px;
  font-size: 21px;
  font-weight: 600;
  letter-spacing: 1px;
}

.banned-subtitle {
  margin: 0 0 18px;
  font-size: 13px;
  color: #ff8a9b;
}

.user-card {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 14px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.05);
}

.user-avatar {
  width: 48px;
  height: 48px;
  flex-shrink: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
  object-fit: cover;
}

.user-meta {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.user-name-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.user-name {
  overflow: hidden;
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-username {
  font-size: 12px;
  opacity: 0.5;
}

.info-list {
  width: 100%;
  margin: 16px 0 0;
  padding: 0;
  list-style: none;

  li {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 11px 0;
    font-size: 13px;

    & + li {
      border-top: 1px solid rgba(255, 255, 255, 0.07);
    }
  }

  .info-label {
    flex-shrink: 0;
    color: rgba(255, 255, 255, 0.5);
  }

  .info-value {
    min-width: 0;
    text-align: right;
    word-break: break-all;

    &.danger {
      color: #ff6b81;
      font-weight: 600;
    }

    &.reason {
      color: #ff8a9b;
    }
  }
}

.actions {
  display: flex;
  gap: 12px;
  width: 100%;
  margin-top: 22px;
}

.action-btn {
  flex: 1;
  padding: 13px 0;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  font-family: inherit;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition:
    opacity 0.2s ease,
    transform 0.2s ease,
    background-color 0.2s ease;

  &:active {
    transform: scale(0.98);
  }

  &.primary {
    border-color: transparent;
    background: linear-gradient(135deg, #7c5cff, #a78bfa);
  }
}

.banned-note {
  margin: 16px 0 0;
  font-size: 12px;
  line-height: 1.6;
  text-align: center;
  color: rgba(255, 255, 255, 0.4);
}
</style>
