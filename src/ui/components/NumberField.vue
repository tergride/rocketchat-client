<script setup lang="ts">
import { Minus, Plus } from '@lucide/vue'
import { NumberFieldDecrement, NumberFieldIncrement, NumberFieldInput, NumberFieldRoot } from 'reka-ui'
import { t, language } from '@/i18n'
import { useSetting } from './useSetting'

defineProps<{ disabled?: boolean; label?: string }>()
const value = defineModel<number>({ required: true })
const setting = useSetting()

// Commit on blur or Enter. Reka's deferred change handler can overwrite a subsequent edit.
function restoreEmpty(event: Event) {
  const input = event.target
  if (input instanceof HTMLInputElement && !input.value.trim()) input.value = String(value.value)
}

function commit(next: number | undefined) {
  // A zero removes the limit. Clearing an input must never remove it.
  if (next !== undefined && Number.isSafeInteger(next) && next >= 0) value.value = next
}
</script>

<template>
  <NumberFieldRoot class="control number" :model-value="value" :disabled="disabled" :locale="language"
    :min="0" :step="1" :max="Number.MAX_SAFE_INTEGER" :format-options="{ useGrouping: false, maximumFractionDigits: 15 }"
    allow-invalid disable-wheel-change keep-value-on-unparsable-input @update:model-value="commit"
    @change.capture.stop @blur.capture="restoreEmpty" @keydown.enter.capture="restoreEmpty">
    <NumberFieldDecrement class="step" :aria-label="t('common.decrease')"><Minus class="sm"/></NumberFieldDecrement>
    <NumberFieldInput :id="setting?.id" :aria-label="label ?? setting?.label" inputmode="numeric"/>
    <NumberFieldIncrement class="step" :aria-label="t('common.increase')"><Plus class="sm"/></NumberFieldIncrement>
  </NumberFieldRoot>
</template>

<style scoped>
.number { height: var(--field-height, var(--control-md)); min-height: 0; padding: 0; gap: 0;
  width: min(var(--field-width, 100%), 146px); color: var(--text); font-size: var(--field-font, var(--text-body)); }
.number input { text-align: center; font-variant-numeric: tabular-nums; align-self: stretch; }
.step { height: 100%; width: min(var(--field-height, var(--control-sm)), 29%); flex-shrink: 0; color: var(--secondary); }
.step:not(:disabled):hover { background: var(--accent-bg); color: var(--accent-text); }
.step:focus-visible { outline-offset: -2px; }
</style>
