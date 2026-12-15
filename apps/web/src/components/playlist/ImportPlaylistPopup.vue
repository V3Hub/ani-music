<template>
  <van-popup
    :show="visible"
    position="bottom"
    round
    teleport="body"
    class="import-popup"
    @update:show="emit('update:visible', $event)"
  >
    <div class="import-sheet">
      <div class="import-head">
        <h3 class="import-title">
          导入网易云歌单
        </h3>
        <AppIcon name="x" size="18" class="close-btn" @click="emit('update:visible', false)" />
      </div>

      <p class="import-tip">
        粘贴网易云歌单链接，解析完成后会自动创建一个同名歌单，单次最多导入 200 首。
      </p>

      <input
        v-model="url"
        class="import-input"
        type="url"
        inputmode="url"
        placeholder="https://music.163.com/playlist?id=..."
        @keyup.enter="submit"
      >

      <button
        type="button"
        class="import-btn"
        :class="{ 'is-disabled': !url.trim() || submitting }"
        @click="submit"
      >
        {{ submitting ? '导入中…' : '开始导入' }}
      </button>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import { importNeteasePlaylist } from '@/api/music'
import { ref, watch } from 'vue'
import { showToast } from 'vant'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
  (e: 'imported', result: { id: string, name: string, count: number }): void
}>()

const url = ref('')
const submitting = ref(false)

/** 关闭后清空输入，下次打开是干净的输入框 */
watch(() => props.visible, (visible) => {
  if (!visible)
    url.value = ''
})

async function submit() {
  const link = url.value.trim()
  if (!link || submitting.value)
    return
  submitting.value = true
  try {
    const result = await importNeteasePlaylist(link)
    showToast(`已导入 ${result.count} 首`)
    emit('imported', result)
    emit('update:visible', false)
  } catch {
    // 失败原因由请求层统一提示
  } finally {
    submitting.value = false
  }
}
</script>

<style lang="scss" scoped>
.import-popup {
  background: var(--popup-bg-raised);
}

.import-sheet {
  padding: 18px 20px 24px;
  color: var(--theme-text, #fff);
}

.import-head {
  display: flex;
  align-items: center;
  justify-content: space-between;

  .import-title {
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

.import-tip {
  margin: 10px 0 16px;
  font-size: 12px;
  line-height: 18px;
  opacity: 0.55;
}

.import-input {
  width: 100%;
  height: 44px;
  padding: 0 14px;
  border: none;
  border-radius: 12px;
  box-sizing: border-box;
  outline: none;
  font-family: inherit;
  font-size: 13px;
  color: inherit;
  background: rgba(128, 128, 128, 0.16);

  &::placeholder {
    opacity: 0.45;
  }
}

.import-btn {
  width: 100%;
  height: 46px;
  margin-top: 16px;
  border: none;
  border-radius: 12px;
  font-family: inherit;
  font-size: 15px;
  font-weight: 500;
  color: var(--theme-background, #0a0b16);
  background: var(--theme-text, #fff);
  cursor: pointer;

  &.is-disabled {
    opacity: 0.4;
    pointer-events: none;
  }
}
</style>
