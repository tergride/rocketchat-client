<script setup lang="ts">
import { ref, watch } from 'vue'
import { Copy } from '@lucide/vue'
import { t } from '@/i18n'
import { IconButton } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

const props = defineProps<{ source: string; language?: string }>()
const app = useClient()
const code = ref<HTMLElement>()
watch([code, () => props.source, () => props.language], async ([node, source, language], _, cleanup) => {
  if (!node) return
  let current = true
  cleanup(() => { current = false })
  node.textContent = source
  node.removeAttribute('class')
  delete node.dataset.highlighted
  if (!language || source.length > 32768 || !/^[a-z0-9][a-z0-9_+#.-]{0,39}$/.test(language)) return
  try {
    const { default: hljs } = await import('highlight.js/lib/common')
    if (!current || !hljs.getLanguage(language)) return
    node.className = 'language-' + language
    hljs.highlightElement(node)
  } catch { if (current) node.textContent = source }
})

async function copy() {
  try {
    await navigator.clipboard.writeText(props.source)
    app.notice('chat.copiedText')
  } catch { app.notice('chat.clipboard') }
}
</script>

<template>
  <div class="snippet">
    <div class="bar"><span class="clip">{{ language }}</span><IconButton :label="t('chat.copy')" @click="copy"><Copy class="sm"/></IconButton></div>
    <pre><code ref="code"/></pre>
  </div>
</template>

<style scoped>
.snippet { margin: var(--space-6) 0; background: var(--fill); border: var(--border-line); border-radius: var(--radius-control); }
.bar { display: flex; padding-inline: var(--space-12) var(--space-4); align-items: center; justify-content: space-between;
  color: var(--secondary); font-size: var(--text-small); }
pre { margin: 0; padding: 0 var(--space-12) var(--space-12); overflow-x: auto; }
code { font: .9em/1.5 var(--font-mono); }
code :deep(:is(.hljs-keyword,.hljs-tag,.hljs-built_in,.hljs-selector-tag,.hljs-title,.hljs-name)) { color: var(--accent-text); font-weight: var(--weight-medium); }
code :deep(:is(.hljs-number,.hljs-type,.hljs-literal,.hljs-symbol,.hljs-meta)) { color: var(--danger); }
code :deep(:is(.hljs-string,.hljs-attr,.hljs-regexp)) { color: var(--warn); }
code :deep(:is(.hljs-comment,.hljs-quote)) { color: var(--secondary); font-style: italic; }
</style>
