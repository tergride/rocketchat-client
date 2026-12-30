<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { markdownPreviewLimit, readText, textBom, textPreviewLimit, type TextEncoding, type TextFormat } from '@/domain/text-document'
import { CheckField, ChoiceGroup, Notice, SelectField, Spinner } from '@/ui/components'

const MarkdownDocument = defineAsyncComponent(() => import('./MarkdownDocument.vue'))
const props = defineProps<{ data: Blob; format: TextFormat; ws: Workspace }>()
const bytes = shallowRef<Uint8Array>()
const failed = ref(false)
const truncated = props.data.size > textPreviewLimit
const markdown = props.format === 'markdown'
const fallback = ref(markdown && props.data.size > markdownPreviewLimit)
const mode = ref<'preview' | 'source'>(markdown && !fallback.value ? 'preview' : 'source')
const wrap = ref(true)
const preferred = ref<TextEncoding>()
const encodings = [
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'windows-1251', label: 'Windows-1251' },
] as const
const modes = computed(() => [
  { id: 'preview', label: t('chat.rendered'), disabled: fallback.value },
  { id: 'source', label: t('chat.rawMarkdown') },
] as const)
const fixed = computed(() => bytes.value && textBom(bytes.value))
const decoded = computed(() => bytes.value && readText(bytes.value, truncated, preferred.value))
const content = computed(() => decoded.value?.content)

function useSource() {
  fallback.value = true
  mode.value = 'source'
}

onMounted(async () => {
  try { bytes.value = new Uint8Array(await props.data.slice(0, textPreviewLimit).arrayBuffer()) }
  catch { failed.value = true }
})
</script>

<template>
  <div class="document">
    <Notice v-if="failed || content?.kind === 'invalid'" tone="error">{{ t('chat.textInvalid') }}</Notice>
    <Spinner v-else-if="!content"/>
    <p v-else-if="content.kind === 'text' && !content.text" class="muted">{{ t('chat.textEmpty') }}</p>
    <template v-else>
      <div class="modes">
        <ChoiceGroup v-if="markdown && content.kind === 'text'" v-model="mode" :options="modes" :label="t('chat.markdownMode')"/>
        <CheckField v-if="mode === 'source' && content.kind === 'text'" v-model="wrap">{{ t('chat.wrapText') }}</CheckField>
        <span v-if="fixed" class="muted encoding">{{ fixed.toUpperCase() }}</span>
        <SelectField v-else class="encoding" :label="t('chat.textEncoding')" :options="encodings"
          :model-value="decoded?.encoding ?? 'utf-8'" @update:model-value="preferred = $event"/>
      </div>
      <Notice v-if="content.kind === 'encoding'">{{ t('chat.textLegacy') }}</Notice>
      <template v-else>
        <Notice v-if="truncated">{{ t('chat.textLimit') }}</Notice>
        <Notice v-else-if="fallback">{{ t('chat.markdownFallback') }}</Notice>
        <pre v-if="mode === 'source'" class="source" :class="{ wrap }" tabindex="0">{{ content.text }}</pre>
        <MarkdownDocument v-else :key="preferred" :source="content.text" :ws="ws" @fallback="useSource"/>
      </template>
    </template>
  </div>
</template>

<style scoped>
.document { padding: var(--space-12) var(--dialog-gutter) var(--dialog-gutter); line-height: 1.65; overflow-wrap: anywhere; user-select: text; }
.modes { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-12); position: sticky; top: 0;
  margin-top: calc(-1 * var(--space-12)); padding-block: var(--space-12); background: var(--canvas);
  --field-width: 144px; --field-font: var(--text-small); }
.modes :deep(.encoding:not(:only-child)) { margin-inline-start: auto; }
.modes :deep(.choice) { white-space: nowrap; }
.source { white-space: pre; overflow-x: auto; font-family: var(--font-mono); font-size: var(--text-small); tab-size: 4; }
.source.wrap { white-space: pre-wrap; }
@media (max-width: 360px) {
  .modes { --field-width: 140px; gap: var(--space-6); }
  .modes :deep(.segments) { width: 100%; }
}
</style>
