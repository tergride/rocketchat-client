<script setup lang="ts">
import { concealSpoilers } from '@/domain/spoilers'
import { computed, watchEffect } from 'vue'
import { mapLink } from '@/domain/location'
import { useClient } from '@/ui/composables/useClient'
import { MapPin, Quote } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { translated } from '@/domain/message-tools'
import { quotedMessage } from '@/domain/quotes'
import type { Message } from '@/domain/model'
import { preview } from '@/domain/history'
import { ActionButton } from '@/ui/components'
import { previewLabel, shortTime } from '@/ui/shared/format'
import { asEmoji } from '@/domain/markup'
import RichText from './RichText.vue'

const { message, ws, locale } = defineProps<{ message: Message; ws: Workspace; locale?: string }>()
const translation = computed(() => translated(message, locale)?.replace(/^(?:\[ *\]\(https?:\/\/[^\s)]+\)\s*)+/i, ''))
const app = useClient()
const body = computed(() => quotedMessage(message, ws.server.url, ws.state.rooms))
watchEffect(() => {
  if (!ws.online || message.rid !== ws.state.current) return
  for (const quote of body.value.quotes) {
    if (quote.local && !quote.text && !ws.feeds.get(message.rid).some(entry => entry.id === quote.id)) ws.feeds.requestQuote(message.rid, quote.id)
  }
})
const quotes = computed(() => body.value.quotes.map(quote => {
  const live = quote.local && (ws.feeds.get(message.rid).find(entry => entry.id === quote.id) ?? ws.feeds.quotes.get(message.rid, quote.id))
  const raw = live ? (translated(live, locale) || live.unlocked && live.text || previewLabel(preview(live))) : (translated(quote, locale) || quote.text)
  return {
    ...quote,
    rid: live ? live.rid : quote.rid,
    author: live ? live.author.name : quote.author,
    time: live ? live.time : quote.time,
    excerpt: concealSpoilers(raw).replace(/^(?:\[ *\]\(https?:\/\/[^\s)]+\)\s*)+/i, '').slice(0, 600).replace(/:[+\w-]{1,96}:/g, asEmoji),
  }
}))

async function navigate(rid: string, id: string) {
  if (!ws.findRoom(rid)) return
  const local = ws.state.current === rid && ws.messages.find(item => item.id === id)
  if (local) await ws.jump(local, true)
  else await ws.openTarget(rid, id, true)
}
</script>

<template>
  <ActionButton v-for="quote in quotes" :key="quote.href" class="quoted-message" variant="plain"
    :disabled="!quote.rid" :title="quote.rid ? t('chat.openOriginal') : t('errors.linkDenied')"
    @click="quote.rid && ws.run(() => navigate(quote.rid!, quote.id))">
    <span class="by flex">
      <Quote class="sm"/><b class="clip">{{ quote.author || t('common.quote') }}</b>
      <time v-if="quote.time">{{ shortTime(quote.time) }}</time>
    </span>
    <span class="excerpt">{{ quote.excerpt || (quote.rid ? t('chat.openOriginal') : t('errors.linkDenied')) }}</span>
  </ActionButton>
  <div v-if="message.location" class="location">
    <MapPin class="sm"/>
    <span>{{ message.location.latitude }}, {{ message.location.longitude }}</span>
    <ActionButton variant="link" @click="app.attempt(() => app.follow(ws, mapLink(message.location!)))">{{ t('chat.mapLink') }}</ActionButton>
  </div>
  <RichText v-if="translation || body.text" :ws="ws" :text="translation || body.text"/>
</template>

<style scoped>
.location { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8); padding-block: var(--space-6); overflow-wrap: anywhere; }
.quoted-message { display: grid; width: min(100%, 520px); grid-template-columns: minmax(0, 1fr);
  border-left: 3px solid var(--accent-line); border-radius: var(--radius-control);
  padding: var(--space-8) var(--space-12); background: var(--fill); gap: var(--space-4);
  margin: var(--space-4) 0 var(--space-6); text-align: left; font-size: var(--text-small); }
.quoted-message:hover:not(:disabled) { background: var(--hover); }
.quoted-message:disabled { opacity: 1; }
.by { gap: var(--space-6); color: var(--accent-text); }
time { color: var(--muted); font-size: var(--text-time); }
.excerpt { color: var(--secondary); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
  overflow-wrap: anywhere; white-space: pre-wrap; overflow: hidden; }
</style>
