<script setup lang="ts" generic="T extends string">
import { computed, type Component } from 'vue'
import { t } from '@/i18n'
import { ChoiceGroup, Notice, SelectField } from '@/ui/components'

const props = defineProps<{
  title: string
  sections: { id: T; icon: Component; label: string }[]
  server: string
  readOnly?: boolean
}>()
const value = defineModel<T>({ required: true })
const mobile = computed(() => props.sections.map(item => ({ value: item.id, label: item.label, icon: item.icon })))
const current = computed(() => props.sections.find(item => item.id === value.value))
</script>

<template>
  <div class="workspace-sections">
    <nav class="scroll" :aria-label="title">
      <div class="large"><ChoiceGroup v-model="value" :options="sections" :label="title" navigation/></div>
      <div class="compact"><SelectField v-model="value" :options="mobile" :label="title"/></div>
    </nav>
    <section v-if="current" :key="current.id" class="details scroll" :aria-label="current.label">
      <div class="title">
        <h3>{{ current.label }}</h3>
        <span class="help">{{ server }}</span>
      </div>
      <Notice v-if="readOnly" tone="warning">{{ t('admin.readOnly') }}</Notice>
      <slot/>
    </section>
  </div>
</template>

<style scoped>
.workspace-sections { display: flex; height: min(708px, calc(87dvh - var(--header))); min-height: 0; overflow: hidden; }
nav { flex: 0 0 213px; background: var(--sidebar); padding: var(--space-12) var(--space-8); border-right: var(--border-line); }
nav :deep(.choice) { text-align: left; min-width: 0; overflow-wrap: anywhere; }
nav :deep(svg) { flex-shrink: 0; }
.details { flex: 1; min-width: 0; min-height: 0; padding: var(--dialog-gutter); overflow-wrap: anywhere; }
.title { margin-bottom: var(--space-20); }
.title h3 { margin-bottom: var(--space-4); font-size: var(--text-large); }
.title + .note { margin-bottom: var(--space-16); }
.compact { display: none; }
.details :deep(.toolbar) { display: flex; gap: var(--space-8); flex-wrap: wrap; align-items: center; }
.details :deep(.toolbar > *) { min-width: 0; }
.details :deep(.toolbar > :first-child) { flex: 1 1 146px; }
.details :deep(.toolbar > .search-field:first-child) { flex-basis: min(100%, 14rem); }
.details :deep(.split) { display: grid; gap: var(--space-12); grid-template-columns: repeat(auto-fit, minmax(min(100%, 172px), 1fr)); }
.details :deep(.separator) { padding-top: var(--space-16); border-top: var(--border-line); }
.details :deep(.back) { justify-self: start; align-self: flex-start; font-size: var(--text-small); }
@media (max-width: 760px) {
  .workspace-sections { flex-direction: column; }
  nav { flex: none; padding: var(--space-10) var(--dialog-gutter); border: 0; border-bottom: var(--border-line); }
  .large, .title h3 { display: none; }
  .compact { display: grid; }
  .title { margin-bottom: var(--space-12); }
}
</style>
