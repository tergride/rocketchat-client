<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'

defineProps<{ label: string; max: number; step?: number; disabled?: boolean; valueText?: string }>()
const value = defineModel<number>({ required: true })

function update(values: number[] | undefined) {
  const next = values?.[0]
  if (next !== undefined && Number.isFinite(next)) value.value = next
}
</script>

<template>
  <SliderRoot class="slider" :model-value="[value]" :min="0" :max="max" :step="step ?? 1"
    :disabled="disabled" @update:model-value="update">
    <SliderTrack class="track"><SliderRange class="range"/></SliderTrack>
    <SliderThumb class="thumb" :aria-label="label" :aria-valuetext="valueText"/>
  </SliderRoot>
</template>

<style scoped>
.slider { display: flex; position: relative; align-items: center; min-width: 0; height: var(--control-sm);
  flex: 1; cursor: pointer; touch-action: none; user-select: none; }
.slider[data-disabled] { opacity: var(--opacity-disabled); cursor: default; }
.track { position: relative; height: var(--space-4); background: var(--control-edge); flex: 1; border-radius: var(--radius-pill); }
.range { position: absolute; height: 100%; background: var(--accent-text); border-radius: inherit; }
.thumb { width: var(--space-14); height: var(--space-14); background: var(--accent-text); border: 2px solid var(--canvas);
  border-radius: var(--radius-circle); transition: box-shadow var(--duration-control); }
.slider:not([data-disabled]):hover .thumb, .thumb:focus-visible { box-shadow: var(--focus-ring); }
</style>
