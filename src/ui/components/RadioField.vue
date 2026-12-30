<script setup lang="ts">
import { RadioGroupIndicator, RadioGroupItem, RadioGroupRoot } from 'reka-ui'
import { useId } from 'vue'

const props = defineProps<{
  options: readonly { label: string; value: string; disabled?: boolean }[]
  label: string
  disabled?: boolean
  required?: boolean
  horizontal?: boolean
}>()
const selected = defineModel<string>({ required: true })
const id = useId()
function choose(value: unknown) {
  if (typeof value !== 'string' || props.disabled) return
  if (props.options.some(item => item.value === value && !item.disabled)) selected.value = value
}
</script>

<template>
  <RadioGroupRoot :model-value="selected" :aria-label="label" :disabled="disabled" :orientation="horizontal ? 'horizontal' : 'vertical'" loop
    :required="required" class="options" :class="{ horizontal }" @update:model-value="choose">
    <div v-for="(option, index) in options" :key="option.value" class="choice">
      <RadioGroupItem :id="id + '-' + index" class="radio" :value="option.value" :disabled="disabled || option.disabled">
        <RadioGroupIndicator class="dot"/>
      </RadioGroupItem>
      <label :for="id + '-' + index">{{ option.label }}</label>
    </div>
  </RadioGroupRoot>
</template>

<style scoped>
.options { display: grid; gap: var(--space-4); min-width: 0; }
.horizontal { display: flex; flex-wrap: wrap; column-gap: var(--space-14); }
.choice { display: flex; align-items: flex-start; gap: var(--space-10); padding-block: var(--space-4); }
.radio { display: grid; place-items: center; flex: none; width: var(--check-size); height: var(--check-size);
  background: var(--canvas); border: 1px solid var(--control-edge); border-radius: var(--radius-circle); margin-top: var(--space-2); }
.radio[data-state=checked] { border-color: var(--accent); background: var(--accent); }
.dot { height: 48%; aspect-ratio: 1; background: var(--on-solid); border-radius: var(--radius-circle);
  animation: select-in var(--duration-control) ease-out; }
.choice:hover .radio:not(:disabled) { box-shadow: var(--focus-ring); border-color: var(--accent-text); }
label { flex: 1; cursor: pointer; overflow-wrap: anywhere; }
.radio:disabled + label { color: var(--muted); cursor: default; }
@keyframes select-in { from { opacity: 0; transform: scale(.65); } }
</style>
