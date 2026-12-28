<script setup lang="ts">
import { ref, useId, type Component } from 'vue'

defineOptions({ inheritAttrs: false })
defineProps<{ label: string; icon?: Component; hint?: string }>()
const value = defineModel<string>({ required: true })
const field = ref<HTMLInputElement>()
const hintId = useId()
defineExpose({ focus: () => field.value?.focus() })
</script>

<template>
  <label class="field">
    {{ label }}
    <span class="control">
      <component v-if="icon" :is="icon"/>
      <input ref="field" v-model="value" :aria-label="label" :aria-describedby="hint ? hintId : undefined" v-bind="$attrs"/>
      <slot/>
    </span>
    <span v-if="hint" :id="hintId" class="help">{{ hint }}</span>
  </label>
</template>

<style scoped>
.control { min-height: var(--field-height, var(--control-md)); padding-block: 0; }
.control input { align-self: stretch; }
.control :slotted(.icon) { margin-right: calc(-1 * var(--space-6)); }
</style>
