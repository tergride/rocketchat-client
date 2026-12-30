<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { ActionButton, Hint } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import { customCode, emojiParts, type Span } from '@/domain/markup'
import EmojiCode from '@/ui/shared/EmojiCode.vue'
import HighlightText from '@/ui/shared/HighlightText.vue'
import ChatTimestamp from './ChatTimestamp.vue'
import CodeSnippet from './CodeSnippet.vue'

const ChatFormula = defineAsyncComponent(() => import('./ChatFormula.vue'))
const app = useClient()
const { ws, parts } = defineProps<{ parts: Span[]; ws?: Workspace }>()
function mentionLabel(value: string) {
  if (!ws) return value
  const name = value.slice(1)
  const target = value.startsWith('#')
    ? ws.state.rooms.find(room => room.type !== 'd' && room.type !== 'l' && room.name.toLowerCase() === name.toLowerCase())?.title
    : ws.server.realNames ? ws.state.profiles.get(name)?.name : undefined
  return (ws.account.preferences.mentionsWithSymbol ? value[0] : '') + (target || name)
}
function openMention(value: string) {
  if (!ws || app.active !== ws) return
  const name = value.slice(1)
  if (value.startsWith('@')) {
    app.showPerson(ws.state.profiles.get(name) ?? { id: '', username: name, name })
    return
  }
  const room = ws.state.rooms.find(r => r.type !== 'd' && r.type !== 'l' && r.name.toLowerCase() === name.toLowerCase())
  if (room) void ws.run(() => ws.navigate(room.id))
  else app.browseChannel(name)
}
</script>

<template>
  <template v-for="(part, index) in parts" :key="index">
    <Hint v-if="ws && part.type === 'link'" :text="part.href">
      <a :href="part.href" rel="noopener noreferrer" @auxclick.prevent
        @click.prevent="app.attempt(() => app.follow(ws!, part.href!))">{{ part.value }}</a>
    </Hint>
    <code v-else-if="part.type === 'code'">{{ part.value }}</code>
    <CodeSnippet v-else-if="part.type === 'pre'" :source="part.value" :language="part.language"/>
    <ChatFormula v-else-if="part.type === 'math'" :formula="part.value" :display="part.display"/>
    <ChatTimestamp v-else-if="part.timestamp" :timestamp="part.timestamp"/>
    <span v-else-if="part.type === 'marker'" class="marker">{{ part.value }}</span>
    <template v-else-if="part.type === 'mention'">
      <span v-if="!ws || part.value === '@here' || part.value === '@all'" class="mention">{{ mentionLabel(part.value) }}</span>
      <ActionButton v-else variant="plain" class="mention" :aria-label="part.value" :title="part.value" @click="openMention(part.value)">{{ mentionLabel(part.value) }}</ActionButton>
    </template>
    <component :is="part.type === 'quote' ? 'blockquote' : part.type" v-else-if="part.children">
      <RichSpans :ws="ws" :parts="part.children"/>
    </component>
    <span v-else>
      <template v-for="(token, i) in !ws || ws.account.preferences.useEmojis ? emojiParts(part.value) : [part.value]" :key="i">
        <EmojiCode v-if="ws && ws.account.preferences.useEmojis && customCode(token)" :ws="ws" :code="token"/>
        <HighlightText v-else-if="token && ws && ws.account.preferences.highlights.length" :text="token" :query="ws.account.preferences.highlights"/>
        <template v-else>{{ token }}</template>
      </template>
    </span>
  </template>
</template>

<style scoped>
.marker { font-weight: var(--weight-medium); padding-inline: var(--space-4); }
.mention { display: inline; border-radius: var(--radius-inline); background: var(--accent-bg); color: var(--accent-text);
  padding-inline: var(--space-4); font: inherit; font-weight: var(--weight-medium); line-height: inherit; }
button.mention:hover { text-decoration: underline; }
code { font: .9em/1.5 var(--font-mono); background: var(--fill); padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-inline); }
blockquote { border-left: 3px solid var(--accent-line); color: var(--secondary);
  padding: var(--space-2) var(--space-10); white-space: pre-wrap; }
</style>
