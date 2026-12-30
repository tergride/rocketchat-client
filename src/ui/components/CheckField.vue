<script setup lang="ts">
import { useId } from 'vue'
import { Check } from '@lucide/vue'
import { CheckboxIndicator, CheckboxRoot } from 'reka-ui'

defineProps<{ disabled?: boolean; required?: boolean; name?: string }>()
const value = defineModel<boolean>({ required: true })
const id = useId()
</script>

<template>
  <div class="check" :class="{ disabled }">
    <CheckboxRoot :id="id" v-model="value" class="box" :disabled="disabled" :required="required" :name="name">
      <CheckboxIndicator class="mark"><Check class="sm" aria-hidden="true"/></CheckboxIndicator>
    </CheckboxRoot>
    <label :for="id"><slot/></label>
  </div>
</template>

<style scoped>
.check { display: flex; align-items: flex-start; gap: var(--space-10); color: var(--text); }
.box { flex: none; width: var(--check-size); height: var(--check-size); margin-top: var(--space-2);
  background: var(--canvas); border: 1px solid var(--control-edge); color: var(--on-solid); }
.box[data-state=checked] { background: var(--accent); border-color: var(--accent); }
.check:not(.disabled):hover .box { border-color: var(--accent-text); box-shadow: var(--focus-ring); }
.mark { display: flex; animation: mark-in var(--duration-control) ease-out; }
.mark svg { stroke-width: 3; }
label { flex: 1; cursor: pointer; }
.disabled label { cursor: default; color: var(--muted); }
@keyframes mark-in { from { opacity: 0; transform: scale(.7); } }
</style>
