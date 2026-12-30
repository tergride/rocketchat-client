<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ExternalLink } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import { useClient } from '@/ui/composables/useClient'
import type { CardAction } from '@/domain/cards'
import type { Message } from '@/domain/model'
import { problem } from '@/domain/errors'
import { t } from '@/i18n'
import { ActionButton, CheckField, DialogFrame, FormActions, Notice } from '@/ui/components'
import CardContent from './CardContent.vue'

const { message, ws, locale } = defineProps<{ message: Message; ws: Workspace; locale?: string }>()
const emit = defineEmits<{ retain: [active: boolean] }>()
const app = useClient()
const cards = computed(() => message.cards?.filter(card => card.kind !== 'preview' || ws.server.embed))
const busy = ref(false)
const error = ref('')
const pending = shallowRef<CardAction>()
const chosen = ref<string[]>([])
const blocked = computed(() => !ws.online || !ws.client.cards || !!ws.server.readOnly || !!message.encrypted || !!ws.room?.encrypted || !!ws.room?.federated || !!ws.room?.abac || busy.value)
const original = computed(() => ws.feeds.get(message.rid).find(row => row.id === pending.value?.block))
let mounted = true
const keep = computed(() => !!pending.value || busy.value)
watch(keep, value => emit('retain', value))
watch(() => pending.value && (ws.closedSession || app.active !== ws || ws.room?.id !== message.rid || ws.room.encrypted ||
  !!message.encrypted || ws.room.abac || ws.room.federated || !!ws.server.readOnly), stale => { if (stale) pending.value = undefined })
onBeforeUnmount(() => { mounted = false; if (keep.value) emit('retain', false) })
function label(action: CardAction) {
  if (action.app === 'media-call-core') return t('integrations.callHistory')
  if (action.app !== 'mention-core') return action.label
  return t(action.id === 'add-users' ? 'chat.addMentioned' : action.id === 'share-message' ? 'chat.shareMention' : 'chat.dismissMention')
}

function click(action: CardAction) {
  if (action.url) return void app.attempt(() => app.follow(ws, action.url!))
  if (action.app === 'media-call-core') {
    if (action.id === 'open-history' && ws.online && ws.client.phone && app.active === ws && ws.room?.id === message.rid) {
      app.dialog('phone', ws.key, action.block)
    }
    return
  }
  if (blocked.value) return
  error.value = ''
  if (action.app !== 'mention-core' || !message.private || !action.recipients) return
  chosen.value = action.recipients?.map(user => user.id) ?? []
  pending.value = action
  if (action.id === 'dismiss' && action.app === 'mention-core') void confirm()
}

function choose(id: string, selected: boolean) {
  chosen.value = selected ? [...chosen.value, id] : chosen.value.filter(key => key !== id)
}

async function confirm() {
  const action = pending.value
  const api = ws.client.cards
  if (!action || !api || blocked.value || !message.private || ws.closedSession || app.active !== ws || ws.room?.id !== message.rid) return
  const users = action.recipients?.filter(user => chosen.value.includes(user.id))
  if (!users?.length) return
  busy.value = true
  error.value = ''
  try {
    await api.act(message, action, users)
    if (mounted) pending.value = undefined
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
function cancel() {
  if (busy.value) return
  pending.value = undefined
  error.value = ''
}
</script>

<template>
  <template v-for="(card, i) of cards" :key="i">
    <hr v-if="card.kind === 'divider'" class="separator"/>
    <section v-else class="card" :class="card.kind">
      <p v-if="card.kind === 'conference'">{{ card.title || t('integrations.video') }}</p>
      <CardContent v-else :card="card" :ws="ws" :locale="locale" :blocked="blocked" @action="click"/>
      <div v-if="card.actions?.length" class="flex wrap">
        <template v-for="(action, j) of card.actions" :key="j">
          <template v-if="action.app === 'media-call-core'">
            <ActionButton v-if="ws.client.phone && action.id === 'open-history'" small :disabled="!ws.online" @click="click(action)">{{ label(action) }}</ActionButton>
          </template>
          <ActionButton v-else-if="action.url || action.app === 'mention-core' && message.private" small
            :disabled="!action.url && blocked" :variant="action.danger ? 'danger' : action.primary ? 'primary' : undefined"
            :title="action.url" @click="click(action)">
            <ExternalLink v-if="action.url" class="sm"/>{{ label(action) }}
          </ActionButton>
          <span v-else-if="action.app === 'videoconf-core'">{{ action.label || t('integrations.video') }}</span>
          <span v-else-if="action.label && action.app !== 'mention-core'">{{ action.label }}</span>
        </template>
      </div>
    </section>
  </template>
  <DialogFrame v-if="pending" :title="label(pending)" @close="cancel">
    <div class="stack">
      <template v-if="pending.recipients">
        <Notice v-if="pending.id === 'add-users'" tone="warning">{{ t('chat.inviteMentionHelp', { room: ws.room?.title ?? '' }) }}</Notice>
        <p v-else-if="pending.id === 'share-message'">{{ t('chat.shareMentionHelp') }}</p>
        <blockquote v-if="original && !original.encrypted && original.author.id === ws.user.id">{{ original.text }}</blockquote>
        <CheckField v-for="user in pending.recipients" :key="user.id" :model-value="chosen.includes(user.id)"
          :disabled="busy" @update:model-value="choose(user.id, $event)">@{{ user.username }}</CheckField>
      </template>
      <Notice v-if="error" tone="error">{{ error }}</Notice>
      <FormActions :disabled="blocked || !chosen.length" :destructive="pending.danger"
        :busy="busy" @cancel="cancel" @confirm="confirm">{{ label(pending) }}</FormActions>
    </div>
  </DialogFrame>
</template>

<style scoped>
.card { width: min(100%, 34rem); border-inline-start: 3px solid var(--accent-line); background: var(--fill);
  border-radius: var(--radius-control); margin-block: var(--space-6); padding: var(--space-12); min-width: 0;
  display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-6); overflow-wrap: anywhere; }
.card.block + .card.block { margin-top: calc(-1 * var(--space-6)); padding-top: var(--space-4); }
.separator { border: 0; border-top: 1px solid var(--line); margin-block: var(--space-8); }
blockquote { border-inline-start: 3px solid var(--accent-line); padding-inline: var(--space-12); white-space: pre-wrap;
  max-height: 10em; overflow-y: auto; overflow-wrap: anywhere; }
</style>
