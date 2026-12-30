<script setup lang="ts" generic="T extends string">
import type { Component } from 'vue'
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'

const props = defineProps<{
  options: readonly { id: T; label: string; icon?: Component; disabled?: boolean }[]
  label: string
  navigation?: boolean
  vertical?: boolean
}>()
const value = defineModel<T>({ required: true })

function select(next: unknown) {
  const match = props.options.find(item => item.id === next)
  if (match && !match.disabled && match.id !== value.value) value.value = match.id
}
</script>

<template>
  <ToggleGroupRoot type="single" :model-value="value" :aria-label="label" :orientation="vertical ? 'vertical' : undefined" :class="vertical ? 'vertical' : navigation ? 'navigation' : 'segments'"
    @update:model-value="select">
    <ToggleGroupItem v-for="item in options" :key="item.id" :value="item.id" :disabled="item.disabled" :class="vertical ? 'choice-row' : 'choice'">
      <slot :item="item" :selected="value === item.id">
        <component v-if="item.icon" :is="item.icon" aria-hidden="true"/>{{ item.label }}
      </slot>
    </ToggleGroupItem>
  </ToggleGroupRoot>
</template>

<style scoped>
.vertical .choice-row { text-align: left; }
.vertical .choice-row:hover:not(:disabled) { background: var(--hover); }
.vertical .choice-row[data-state=on] { color: var(--accent-text); background: var(--accent-bg); }
.segments, .navigation { display: flex; gap: var(--space-4); }
.navigation { flex-direction: column; }
.segments { border-radius: var(--radius-surface); padding: var(--space-4); background: var(--fill); }
.choice { color: var(--secondary); font-weight: var(--weight-medium); padding: var(--space-8) var(--space-6);
  min-height: var(--control-sm); font-size: var(--text-caption); }
.segments .choice { flex: 1; }
.segments:has(.choice:nth-child(4)) { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
@media (max-width: 540px) {
  .segments:has(.choice:nth-child(4)) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.navigation .choice { justify-content: flex-start; font-size: var(--text-small); padding: var(--space-12); gap: var(--space-10); }
.choice:hover { background: var(--hover); color: var(--ink); }
.segments .choice[data-state=on] { color: var(--accent-text); background: var(--canvas); box-shadow: var(--shadow-selected); }
.navigation .choice[data-state=on] { color: var(--accent-text); background: var(--accent-bg); }
@media (max-width: 760px) {
  .navigation { flex-direction: row; flex-wrap: wrap; gap: var(--space-2); }
  .navigation .choice { flex: 1 0 auto; justify-content: center; flex-direction: column; white-space: nowrap;
    font-size: var(--text-caption); gap: var(--space-4); padding: var(--space-6) var(--space-4); }
}
@media (max-width: 400px) {
  .navigation .choice { padding-inline: var(--space-2); font-size: var(--text-time); letter-spacing: -.02em; }
}
</style>
