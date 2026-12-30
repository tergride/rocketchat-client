<script setup lang="ts">
import { computed } from 'vue'
import { ProgressIndicator, ProgressRoot } from 'reka-ui'

const { label, value, valueText } = defineProps<{ label: string; value?: number | null; valueText?: string }>()
const percent = computed(() => value != null && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null)
</script>

<template>
  <ProgressRoot class="bar" :model-value="percent" :max="100" :get-value-label="() => label" :get-value-text="() => valueText || undefined">
    <ProgressIndicator class="fill" :style="percent == null ? undefined : { transform: 'scaleX(' + percent / 100 + ')' }"/>
  </ProgressRoot>
</template>

<style scoped>
.bar { height: var(--space-4); background: var(--accent-bg); border-radius: var(--radius-pill); overflow: hidden; min-width: 0; }
.fill { width: 100%; height: 100%; background: var(--accent-text); border-radius: inherit; transform-origin: left;
  transition: transform var(--duration-control) var(--ease-out); }
.fill[data-state=indeterminate] { width: 38%; transform: translateX(80%); animation: traverse var(--duration-spin) ease-in-out infinite alternate; }
@keyframes traverse {
  from { transform: translateX(0); }
  to { transform: translateX(163%); }
}
</style>
