<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { onlyEmoji, spans } from '@/domain/markup'
import RichSpans from './RichSpans.vue'

const { text, ws } = defineProps<{ text: string; ws?: Workspace }>()
const parts = computed(() => spans(text, t('common.quote'), {
  colors: ws?.server.colorPreview, katex: ws?.server.katex, useEmojis: ws?.account.preferences.useEmojis ?? true, convertAsciiEmoji: ws?.account.preferences.convertAsciiEmoji,
}))
const jumbo = computed(() => parts.value.every(p => p.type === 'text') && onlyEmoji(parts.value.map(p => p.value).join('')))
</script>

<template>
  <div class="rich" :class="{ jumbo }">
    <RichSpans :ws="ws" :parts="parts"/>
  </div>
</template>

<style scoped>
.rich { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; color: var(--text); line-height: var(--line-message); }
.rich.jumbo:not(:has(.emoji-fallback)) { font-size: var(--text-emoji); line-height: 1.25; }
.rich.jumbo :deep(.custom-emoji) { width: 1em; height: 1em; }
</style>
