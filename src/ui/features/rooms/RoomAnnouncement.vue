<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight, Megaphone } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { spans, type Span } from '@/domain/markup'
import { DialogFrame, IconButton } from '@/ui/components'
import RichSpans from '../messages/RichSpans.vue'
import RichText from '../messages/RichText.vue'

const { ws, text } = defineProps<{ ws: Workspace; text: string }>()
const expanded = ref(false)
function inline(parts: Span[]): Span[] {
  return parts.map(part => {
    if (part.type === 'pre') return { type: 'code', value: part.value }
    if (part.children) return { ...part, type: part.type === 'quote' ? 'em' : part.type, children: inline(part.children) }
    return part
  })
}
const preview = computed(() => inline(spans(text, t('common.quote'), {
  useEmojis: ws.account.preferences.useEmojis, convertAsciiEmoji: ws.account.preferences.convertAsciiEmoji,
})))

function show(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('button,a')) return
  const selection = window.getSelection()
  if (selection?.toString() && event.currentTarget instanceof Node && selection.containsNode(event.currentTarget, true)) return
  expanded.value = true
}
</script>

<template>
  <div class="announcement" role="region" :aria-label="t('rooms.announcement')" @click="show">
    <Megaphone class="sm"/>
    <div class="clip grow"><RichSpans :ws="ws" :parts="preview"/></div>
    <IconButton :label="t('rooms.openAnnouncement')" @click="expanded = true"><ChevronRight class="sm"/></IconButton>
  </div>
  <DialogFrame v-if="expanded" :title="t('rooms.announcement')" @close="expanded = false">
    <RichText :ws="ws" :text="text"/>
  </DialogFrame>
</template>

<style scoped>
.announcement { flex: none; display: flex; align-items: center; gap: var(--space-8); padding-inline: var(--gutter) var(--space-8);
  background: var(--accent-bg); border-bottom: var(--border-line); font-size: var(--text-small);
  cursor: pointer; color: var(--ink); }
.announcement > svg { color: var(--accent-text); flex: none; }
.announcement :deep(.icon) { color: var(--accent-text); }
.announcement:hover :deep(.icon) { background: var(--canvas); }
</style>
