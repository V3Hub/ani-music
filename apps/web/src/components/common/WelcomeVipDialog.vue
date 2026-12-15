<template>
  <van-popup
    :show="visible"
    position="center"
    class="welcome-dialog"
    :overlay-style="overlayStyle"
    :close-on-click-overlay="false"
    @update:show="onUpdateShow"
  >
    <div class="welcome-card">
      <div class="welcome-icon">
        <AppIcon name="crown-simple-fill" size="28" />
      </div>
      <h3 class="welcome-title">
        欢迎来到 Ani Music
      </h3>
      <p class="welcome-text">
        本站所有歌曲和基础功能都免费开放。如果你想解锁更多高级功能，可以注册 VIP 支持我们，让网站能长久维护下去。
      </p>
      <button type="button" class="welcome-btn" @click="close">
        确定
      </button>
      <p class="welcome-hint">
        感谢每一个支持本站的你
      </p>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useUserStore } from '@/stores/user'

const userStore = useUserStore()

const visible = computed(() => userStore.newUserWelcome)

const overlayStyle = {
  background: 'rgba(6, 8, 18, 0.55)',
  backdropFilter: 'blur(3px)',
}

function close() {
  userStore.setNewUserWelcome(false)
}

function onUpdateShow(value: boolean) {
  if (!value)
    close()
}
</script>

<style lang="scss" scoped>
.welcome-dialog {
  width: 78vw;
  max-width: 320px;
  background: transparent;
  overflow: visible;
}

.welcome-card {
  padding: 26px 22px 18px;
  border-radius: 22px;
  background: linear-gradient(165deg, rgba(60, 50, 84, 0.96), rgba(24, 22, 38, 0.98));
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
  text-align: center;
  animation: welcome-in 0.32s cubic-bezier(0.22, 1, 0.36, 1);
}

.welcome-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 58px;
  height: 58px;
  margin-bottom: 14px;
  border-radius: 50%;
  color: #fff;
  background: linear-gradient(135deg, #ffb3c7 0%, #ff7a9c 55%, #e94560 100%);
  box-shadow: 0 10px 24px rgba(233, 69, 96, 0.32);
}

.welcome-title {
  margin: 0 0 10px;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.4;
  color: #fff;
  letter-spacing: 0.3px;
}

.welcome-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.75;
  color: rgba(255, 255, 255, 0.72);
  letter-spacing: 0.2px;
}

.welcome-btn {
  width: 100%;
  height: 44px;
  margin-top: 20px;
  border: none;
  border-radius: 999px;
  background: linear-gradient(135deg, #ffb199 0%, #ff7a9c 100%);
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 2px;
  box-shadow: 0 8px 20px rgba(233, 69, 96, 0.28);
  transition:
    transform 0.15s ease,
    opacity 0.15s ease;
  cursor: pointer;

  &:active {
    transform: scale(0.97);
    opacity: 0.9;
  }
}

.welcome-hint {
  margin: 12px 0 0;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.34);
  letter-spacing: 0.5px;
}

@keyframes welcome-in {
  from {
    opacity: 0;
    transform: scale(0.9) translateY(6px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}
</style>
