<script setup lang="ts">
import MarkdownIt, { type Token } from 'markdown-it'
import { h, onMounted, shallowRef, type VNodeChild } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { externalLink } from '@/domain/urls'
import { useClient } from '@/ui/composables/useClient'

const props = defineProps<{ source: string; ws: Workspace }>()
const emit = defineEmits<{ fallback: [] }>()
const app = useClient()
const content = shallowRef<VNodeChild[]>([])
const Preview = () => h('article', { class: 'markdown' }, content.value)
const tags = new Set(['p', 'em', 'strong', 's', 'blockquote', 'ul', 'ol', 'li', 'a', 'table', 'thead',
  'tbody', 'tr', 'th', 'td', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
type Frame = { token: Token; children: VNodeChild[] }

function wrap({ token, children }: Frame): VNodeChild {
  if (token.hidden || !tags.has(token.tag)) return children
  if (token.tag === 'a') {
    const href = externalLink(String(token.attrGet('href') ?? ''))
    if (!href) return children
    return h('a', { href, title: href, rel: 'noopener noreferrer', onAuxclick: (e: MouseEvent) => e.preventDefault(),
      onClick: (event: MouseEvent) => {
        event.preventDefault()
        void app.attempt(() => app.follow(props.ws, href))
      } }, children)
  }
  const start = token.tag === 'ol' ? Number(token.attrGet('start')) : 0
  return h(token.tag, start > 0 ? { start } : {}, children)
}

// Render only known text and formatting nodes. Attachments must not initiate network requests.
function render(tokens: Token[]) {
  const root: VNodeChild[] = []
  const stack: Frame[] = []
  let budget = 25000
  function visit(token: Token) {
    if (--budget < 0 || stack.length > 64) throw new RangeError()
    const children = stack.at(-1)?.children ?? root
    if (token.nesting === 1) stack.push({ token, children: [] })
    else if (token.nesting === -1) {
      const parent = stack.pop()
      if (parent) (stack.at(-1)?.children ?? root).push(wrap(parent))
    } else if (token.type === 'inline') token.children?.forEach(visit)
    else if (token.type === 'image') children.push(h('span', { class: 'image-alt' }, token.content || t('chat.imageAlt')))
    else if (token.type === 'code_inline') children.push(h('code', token.content))
    else if (token.type === 'code_block' || token.type === 'fence') children.push(h('pre', [h('code', token.content)]))
    else if (token.type === 'hardbreak') children.push(h('br'))
    else if (token.type === 'softbreak') children.push(' ')
    else if (token.type === 'hr') children.push(h('hr'))
    else children.push(token.content)
  }
  tokens.forEach(visit)
  return root
}

onMounted(() => {
  try { content.value = render(new MarkdownIt({ html: false, maxNesting: 32 }).parse(props.source, {})) }
  catch { emit('fallback') }
})
</script>

<template>
  <Preview/>
</template>

<style scoped>
.markdown :deep(code) { font-family: var(--font-mono); font-size: var(--text-small); }
.markdown :deep(:is(p, pre, blockquote, ul, ol, table, hr)) { margin: 0 0 var(--space-12); }
.markdown :deep(:is(h1, h2, h3, h4, h5, h6)) { line-height: 1.3; margin: var(--space-12) 0 var(--space-8); }
.markdown :deep(h1) { font-size: var(--text-compact-title); }
.markdown :deep(h2) { font-size: var(--text-symbol); }
.markdown :deep(h3) { font-size: var(--text-heading); }
.markdown :deep(blockquote) { border-left: 3px solid var(--accent-line); color: var(--secondary); padding-left: var(--space-12); }
.markdown :deep(:is(pre, code)) { background: var(--fill); border-radius: var(--radius-control); }
.markdown :deep(pre) { padding: var(--space-12); overflow: auto; }
.markdown :deep(code) { padding: var(--space-2) var(--space-4); }
.markdown :deep(pre code) { padding: 0; }
.markdown :deep(table) { border-collapse: collapse; display: block; width: max-content; max-width: 100%; overflow: auto; }
.markdown :deep(:is(td, th)) { padding: var(--space-6) var(--space-12); border: var(--border-line); text-align: left; }
.markdown :deep(th) { background: var(--fill); }
.markdown :deep(.image-alt) { color: var(--secondary); font-style: italic; }
</style>
