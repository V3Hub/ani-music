<template>
  <div class="vip-page">
    <header class="vip-header">
      <button type="button" class="back-btn" @click="goBack">
        <AppIcon name="arrow-left" />
      </button>
      <span class="header-title">会员中心</span>
      <span class="header-spacer" />
    </header>

    <main class="vip-main">
      <!-- 会员卡片 -->
      <section class="hero-card">
        <div class="hero-glow" />
        <div class="hero-icon">
          <AppIcon name="crown-simple-fill" size="32" />
        </div>
        <h1 class="hero-title">Ani Music VIP</h1>
        <p class="hero-sub">一次开通 · 永久有效</p>
        <div class="hero-price">
          <span class="price-symbol">¥</span>
          <span class="price-num">1.99</span>
          <span class="price-once">/ 一次性</span>
        </div>
        <p v-if="isVip" class="hero-vip-tip">
          你已是永久 {{ vipLabel }}，感谢你的支持
        </p>
      </section>

      <!-- 会员权益 -->
      <section class="benefit-card">
        <h2 class="card-title">会员权益</h2>
        <ul class="benefit-list">
          <li v-for="item in BENEFITS" :key="item.title" class="benefit-item">
            <span class="benefit-icon">
              <AppIcon :name="item.icon" size="20" />
            </span>
            <div class="benefit-meta">
              <div class="benefit-title">{{ item.title }}</div>
              <div class="benefit-desc">{{ item.desc }}</div>
            </div>
          </li>
        </ul>
      </section>

      <!-- 开通步骤 -->
      <section v-if="!isVip" class="step-card">
        <h2 class="card-title">如何开通</h2>
        <ol class="step-list">
          <li v-for="(step, index) in STEPS" :key="step" class="step-item">
            <span class="step-index">{{ index + 1 }}</span>
            <span class="step-text">{{ step }}</span>
          </li>
        </ol>
      </section>

      <!-- 行动按钮 -->
      <button type="button" class="cta-btn" @click="onCta">
        {{ isVip ? '已是会员，查看账号详情' : '立即开通永久会员' }}
      </button>
      <p class="cta-hint">
        {{ isVip ? '会员权益永久有效，无需续费' : '微信扫码支付后上传截图，管理员审核通过即刻生效' }}
      </p>
    </main>
  </div>
</template>

<script setup lang="ts">
import { useUserProfileStore } from '@/stores/userProfile'
import { formatVipLabel } from '@/utils/vip'
import { computed } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const profileStore = useUserProfileStore()

const isVip = computed(() => profileStore.vipLevel > 0)
/** 当前等级文案：VIP / SVIP / VIP3… */
const vipLabel = computed(() => formatVipLabel(profileStore.vipLevel))

/** 会员权益：与当前已实现的能力保持一致，不虚构功能 */
const BENEFITS = [
  {
    icon: 'crown-simple-fill',
    title: '永久 VIP 徽章',
    desc: '评论、心愿墙与个人主页展示专属徽章，昵称金色高亮，一眼区分',
  },
  {
    icon: 'heart',
    title: '收藏与历史上限提升',
    desc: 'VIP 各保留 500 首、SVIP 1000 首（普通用户 100 首）',
  },
  {
    icon: 'sparkle',
    title: '每日推荐加量',
    desc: 'VIP 每日推荐 50 首、SVIP 80 首，按口味当天固定',
  },
  {
    icon: 'chart-bar',
    title: '听歌画像与相似电台',
    desc: '聚合常听歌手、曲风分布与标签；按相似歌曲无限续播，会员专属',
  },
  {
    icon: 'link-simple',
    title: '一键导入网易云歌单',
    desc: '粘贴歌单链接自动建单，老歌单一次性搬过来',
  },
  {
    icon: 'clock',
    title: '年度听歌报告',
    desc: '全年播放次数、月度分布与最常听歌曲，按年回顾',
  },
  {
    icon: 'paint-brush',
    title: '专属播放皮肤',
    desc: '黑金专属播放页皮肤：纯黑底搭配金色播放按钮、进度条与歌词高亮',
  },
  {
    icon: 'flower-lotus',
    title: '心愿墙优先展示',
    desc: '会员心愿在心愿墙优先排序，更容易被大家看到',
  },
  {
    icon: 'vinyl-record',
    title: '数据永久保留',
    desc: '收藏、歌单与播放历史全部云端存储，换设备、清缓存也不会丢失',
  },
  {
    icon: 'arrows-clockwise',
    title: '登录自动同步',
    desc: '同一账号在手机、电脑、电视任意登录，收藏与歌单实时同步',
  },
  {
    icon: 'user',
    title: '专属账号身份',
    desc: '账号密码登录，换浏览器也能找回全部数据，不再依赖指纹识别',
  },
  {
    icon: 'lock-simple',
    title: '拉黑保护特权',
    desc: 'VIP 用户可以拉黑 VIP 用户，遇到骚扰时更好地保护自己',
  },
  {
    icon: 'music-notes',
    title: '全站曲库畅听',
    desc: '所有音源歌曲自由搜索与播放，好音乐随时在线',
  },
  {
    icon: 'heart',
    title: '支持独立运营',
    desc: '你的支持用于服务器与音源维护，让这个小小的音乐站长久陪伴你',
  },
  {
    icon: 'lightning',
    title: '新功能优先解锁',
    desc: '后续会员专属功能持续上线，优先向你开放',
  },
]

const STEPS = [
  '微信扫码支付 1.99 元',
  '上传付款截图并提交注册申请',
  '管理员审核通过，会员立即生效',
]

function onCta() {
  if (isVip.value) {
    router.push('/account')
    return
  }
  router.push('/register')
}

function goBack() {
  if (window.history.length > 1) {
    router.back()
    return
  }
  router.replace('/')
}
</script>

<style scoped>
.vip-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: var(--theme-text, #fff);
}

.vip-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
}

.vip-header .back-btn,
.vip-header .header-spacer {
  width: 34px;
  height: 34px;
}

.vip-header .back-btn {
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

.vip-header .header-title {
  font-size: 15px;
  opacity: 0.8;
}

.vip-main {
  flex: 1;
  padding: 16px 20px 36px;
  overflow-y: auto;
}

.hero-card {
  position: relative;
  overflow: hidden;
  padding: 28px 18px 24px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 20px;
  background:
    radial-gradient(120% 90% at 50% 0%, rgba(var(--theme-rgb, 196, 181, 253), 0.26), transparent 62%),
    linear-gradient(160deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.03));
  text-align: center;
}

.hero-glow {
  position: absolute;
  top: -70px;
  left: 50%;
  width: 200px;
  height: 200px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(var(--theme-rgb, 196, 181, 253), 0.18), transparent 70%);
  transform: translateX(-50%);
  pointer-events: none;
}

.hero-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 62px;
  height: 62px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 50%;
  color: var(--theme-text, #fff);
  background: rgba(255, 255, 255, 0.12);
}

.hero-title {
  margin: 14px 0 4px;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 1px;
}

.hero-sub {
  margin: 0;
  font-size: 12px;
  color: currentColor;
  opacity: 0.55;
  letter-spacing: 1px;
}

.hero-price {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 2px;
  margin-top: 14px;
  color: currentColor;
}

.price-symbol {
  font-size: 16px;
  font-weight: 600;
  opacity: 0.8;
}

.price-num {
  font-size: 34px;
  font-weight: 700;
  line-height: 1;
}

.price-once {
  margin-left: 4px;
  font-size: 12px;
  opacity: 0.45;
}

.hero-vip-tip {
  margin: 14px 0 0;
  font-size: 12px;
  opacity: 0.75;
}

.benefit-card,
.step-card {
  margin-top: 14px;
  padding: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.05);
}

.card-title {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 600;
}

.benefit-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.benefit-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.benefit-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  color: currentColor;
  background: rgba(128, 128, 128, 0.16);
}

.benefit-meta {
  flex: 1;
  min-width: 0;
}

.benefit-title {
  font-size: 14px;
  font-weight: 600;
}

.benefit-desc {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.6;
  color: currentColor;
  opacity: 0.55;
}

.step-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.step-item {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: currentColor;
  opacity: 0.75;
}

.step-index {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  font-size: 12px;
}

.cta-btn {
  width: 100%;
  height: 48px;
  margin-top: 20px;
  border: 1px solid rgba(var(--theme-rgb, 196, 181, 253), 0.55);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  color: var(--theme-text, #fff);
  font-family: inherit;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 1px;
  cursor: pointer;
}

.cta-btn:active {
  opacity: 0.8;
}

.cta-hint {
  margin: 12px 0 0;
  text-align: center;
  font-size: 11px;
  line-height: 1.6;
  color: currentColor;
  opacity: 0.35;
}
</style>
