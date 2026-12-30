<script setup lang="ts">
import Hint from './Hint.vue'

defineOptions({ inheritAttrs: false })
defineProps<{ label: string; title?: string; primary?: boolean }>()
</script>

<template>
  <Hint :text="title ?? label">
    <button type="button" class="icon" :class="{ primary }" :aria-label="label" v-bind="$attrs"><slot/></button>
  </Hint>
</template>

<style scoped>
.icon.primary { background: var(--accent); color: var(--on-solid); width: var(--editor-control); height: var(--editor-control); }
.icon.primary:hover:not(:disabled) { background: var(--accent-strong); color: var(--on-solid); }
</style>
