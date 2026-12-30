<script setup lang="ts">
import { t } from '@/i18n'
import { defineAsyncComponent, ref, watch } from 'vue'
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
const visible = ref(new Set<number>())
watch(() => parts, () => { visible.value.clear() })
function toggle(index: number) {
  if (visible.value.has(index)) visible.value.delete(index)
  else visible.value.add(index)
}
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
    <span v-else-if="part.type === 'spoiler'" class="spoiler" :class="{ block: part.display }">
      <ActionButton variant="plain" :aria-expanded="visible.has(index)" @click="toggle(index)">
        {{ t(visible.has(index) ? 'chat.hideSpoiler' : 'chat.revealSpoiler') }}
      </ActionButton>
      <RichSpans v-if="visible.has(index)" :parts="part.children ?? []" :ws="ws"/>
    </span>
    <div v-else-if="part.type === 'heading'" role="heading" :aria-level="part.level" class="heading">
      <RichSpans :parts="part.children ?? []" :ws="ws"/>
    </div>
    <hr v-else-if="part.type === 'divider'"/>
    <span v-else-if="part.type === 'task'" class="marker">{{ part.value }}</span>
    <span v-else-if="part.type === 'color'"><span class="swatch" :style="{ backgroundColor: part.value }"/>{{ part.value }}</span>
    <div v-else-if="part.table" class="grid-scroll">
      <table>
        <tbody>
          <tr v-for="(row, r) in part.table" :key="r">
            <component :is="r ? 'td' : 'th'" v-for="(cell, c) in row" :key="c" :style="{ textAlign: part.alignment?.[c] }">
              <RichSpans :parts="cell" :ws="ws"/>
            </component>
          </tr>
        </tbody>
      </table>
    </div>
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
.spoiler button { display: inline; border-radius: var(--radius-inline); padding: var(--space-2) var(--space-6);
  color: var(--accent-text); background: var(--accent-bg); font-size: var(--text-small); }
.spoiler button[aria-expanded="true"] { margin-inline-end: var(--space-6); }
.block { display: block; }
.heading { font-weight: var(--weight-bold); font-size: 1.1em; }
.heading[aria-level="1"] { font-size: 1.45em; }
.heading[aria-level="2"] { font-size: 1.25em; }
.swatch { display: inline-block; vertical-align: middle; width: 1em; height: 1em; border-radius: var(--radius-inline);
  margin-inline-end: var(--space-4); border: 1px solid var(--border); }
hr { border: 0; border-top: 1px solid var(--border); }
.grid-scroll { max-width: 100%; overflow-x: auto; }
table { border-collapse: collapse; }
td, th { padding: var(--space-4) var(--space-8); border: 1px solid var(--border); }
th { background: var(--fill); }
.marker { font-weight: var(--weight-medium); padding-inline: var(--space-4); }
.mention { display: inline; border-radius: var(--radius-inline); background: var(--accent-bg); color: var(--accent-text);
  padding-inline: var(--space-4); font: inherit; font-weight: var(--weight-medium); line-height: inherit; }
button.mention:hover { text-decoration: underline; }
code { font: .9em/1.5 var(--font-mono); background: var(--fill); padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-inline); }
blockquote { border-left: 3px solid var(--accent-line); color: var(--secondary);
  padding: var(--space-2) var(--space-10); white-space: pre-wrap; }
</style>
