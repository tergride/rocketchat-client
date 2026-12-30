<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { Check, ExternalLink, Megaphone } from '@lucide/vue'
import { language, t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import type { Announcement } from '@/domain/announcements'
import type { MessageCard } from '@/domain/cards'
import { useClient } from '@/ui/composables/useClient'
import { ActionButton, DialogFrame, Notice } from '@/ui/components'
import CardContent from '../messages/CardContent.vue'

const { ws } = defineProps<{ ws: Workspace }>()
const app = useClient()
const selected = shallowRef<{ item: Announcement; cards: MessageCard[] }>()
const current = computed(() => ws.announcements.entries)
const busy = ref('')
const error = ref('')
const notice = ref('')
const title = (item: Announcement) => item.version ? t('integrations.serverUpdate') :
  item.localized?.[language.value]?.title || item.title || ws.server.name
const description = (item: Announcement) => item.version ? t('integrations.newVersion', { version: item.version }) :
  item.localized?.[language.value]?.text || item.text

function close() { app.dialog('') }
function done(message = '') {
  selected.value = undefined
  notice.value = message
}
watch(current, entries => {
  if (selected.value && !entries.includes(selected.value.item)) done()
})
function open(item: Announcement) {
  if (!ws.client.announcements || !current.value.includes(item) || !ws.online) return
  error.value = notice.value = ''
  try { selected.value = { item, cards: ws.client.announcements.open(item, language.value) } }
  catch (issue) { error.value = t(problem(issue).key) }
}
async function dismiss(item: Announcement) {
  if (busy.value || !ws.online) return
  busy.value = item.id
  error.value = notice.value = ''
  try {
    await ws.announcements.dismiss(item)
    if (!current.value.length && app.active === ws && app.ui.dialog === 'announcements') close()
  } catch (issue) { error.value = t(problem(issue).key) }
  finally { busy.value = '' }
}
</script>

<template>
  <DialogFrame v-if="selected" :title="title(selected.item)" @close="done()">
    <div class="stack">
      <p v-if="!selected.cards.length">{{ description(selected.item) }}</p>
      <template v-for="(card, index) in selected.cards" :key="index">
        <CardContent :card="card" :ws="ws" blocked @action="button => button.url && app.attempt(() => app.follow(ws, button.url!))"/>
        <template v-for="action in card.actions" :key="action.id">
          <ActionButton v-if="action.url" variant="link" @click="app.attempt(() => app.follow(ws, action.url!))">{{ action.label }}</ActionButton>
        </template>
      </template>
    </div>
  </DialogFrame>
  <DialogFrame v-else :title="t('integrations.announcements')" @close="close">
    <div class="stack">
      <p class="help">{{ ws.server.name }} · {{ ws.server.url }}</p>
      <Notice v-if="error" tone="error">{{ error }}</Notice>
      <Notice v-if="notice" role="status">{{ notice }}</Notice>
      <p v-if="!current.length">{{ t('integrations.noAnnouncements') }}</p>
      <article v-for="item in current" :key="item.id">
        <h3 class="flex" :class="{ warning: item.warning }"><Megaphone class="sm"/> {{ title(item) }}</h3>
        <p v-if="description(item)">{{ description(item) }}</p>
        <ActionButton v-if="item.link" variant="link" @click="app.attempt(() => app.follow(ws, item.link!))">
          <ExternalLink class="sm"/><span class="clip">{{ item.link }}</span>
        </ActionButton>
        <div class="actions">
          <ActionButton v-if="item.interactive" small :disabled="!!busy || !ws.online" @click="open(item)">{{ t('integrations.viewNotice') }}</ActionButton>
          <ActionButton small variant="plain" :aria-busy="busy === item.id" :disabled="!!busy || !ws.online" @click="dismiss(item)">
            <Check/> {{ t('integrations.dismissNotice') }}
          </ActionButton>
        </div>
      </article>
    </div>
  </DialogFrame>
</template>

<style scoped>
article { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-10); overflow-wrap: anywhere; }
article + article { border-top: var(--border-line); padding-top: var(--space-16); }
p { white-space: pre-wrap; overflow-wrap: anywhere; }
.warning { color: var(--warn); }
.actions { justify-content: flex-start; }
</style>
