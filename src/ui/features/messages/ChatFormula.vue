<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { render } from 'katex'
import 'katex/dist/katex.min.css'

const props = defineProps<{ formula: string; display?: boolean }>()
const root = ref<HTMLElement>()
function update() {
  const node = root.value
  if (!node) return
  try {
    render(props.formula, node, {
      trust: false, displayMode: props.display, strict: 'error', throwOnError: true, maxSize: 12, maxExpand: 300,
    })
  } catch {
    node.textContent = props.formula
  }
}
watch(() => [props.formula, props.display], update)
onMounted(update)
</script>

<template>
  <span ref="root" class="math" :class="{ block: display }" :title="formula"/>
</template>

<style scoped>
.math { white-space: normal; }
.block { display: block; max-width: 100%; overflow-x: auto; }
.math :deep(.katex) { font-size: 1.08em; }
.math :deep(.katex-display) { margin: var(--space-8) 0; }
</style>
