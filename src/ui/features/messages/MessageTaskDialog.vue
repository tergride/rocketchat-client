<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '@/i18n'
import { problem } from '@/domain/errors'
import { newId } from '@/domain/history'
import type { Message } from '@/domain/model'
import type { MessageReader, MessageTask } from '@/domain/message-tools'
import type { Workspace } from '@/app/sessions/workspace'
import { useClient } from '@/ui/composables/useClient'
import { ActionButton, CheckField, DialogFrame, FormActions, Notice, SearchField, Spinner, TextField } from '@/ui/components'
import Avatar from '@/ui/shared/Avatar.vue'
import EmojiCode from '@/ui/shared/EmojiCode.vue'
import { fullTime } from '@/ui/shared/format'

const { task, ws, message } = defineProps<{ task: MessageTask; ws: Workspace; message: Message }>()
const emit = defineEmits<{ close: [] }>()
const app = useClient()
const title = computed(() => t(({
  reactions: 'chat.reactions', report: 'chat.report', receipts: 'chat.receipts', forward: 'chat.forward',
} as const)[task]))
const receipts = ref<MessageReader[]>([])
const query = ref('')
const reason = ref('')
const destinations = ref(new Map<string, string>())
const sent = ref(new Set<string>())
const busy = ref(false)
const error = ref('')
let disposed = false
let refresh: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(refresh)
})

function refreshReaders() {
  if (refresh || disposed) return
  refresh = setTimeout(() => {
    refresh = undefined
    if (busy.value) refreshReaders()
    else if (!disposed && ws.state.current === message.rid) void submit()
  }, 600)
}

watch(() => ws.feeds.lastRead.value, progress => {
  if (task !== 'receipts' || progress?.rid !== message.rid || progress.until <= message.time) return
  if (progress.thread ? message.thread === progress.thread : !message.thread || message.mirror) refreshReaders()
}, { flush: 'sync' })
const matches = computed(() => ws.state.rooms.filter(room => room.type !== 'l' && room.id !== message.rid && !room.readOnly && !room.archived &&
  !room.encrypted && !room.abac && !room.blocked && !room.blocker &&
  (room.name + ' ' + room.title).toLowerCase().includes(query.value.toLowerCase().trim())))
const choices = computed(() => new Map(ws.state.rooms.map(room => [room.id, room.title])))

function toggle(id: string, value: boolean) {
  if (value) destinations.value.set(id, newId())
  else destinations.value.delete(id)
}

async function submit() {
  if (!ws.online || busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (task === 'receipts') {
      if (ws.client.messageTools && ws.actions.allowed(message).receipts) receipts.value = await ws.client.messageTools.receipts(message.rid, message.id)
      return
    }
    if (task === 'report') {
      if (!reason.value.trim() || !ws.client.messageTools || !ws.actions.allowed(message).report) return
      await ws.client.messageTools.report(message.id, reason.value)
    } else if (task === 'forward') {
      if (!destinations.value.size) return
      for (const [rid, id] of [...destinations.value]) {
        if (disposed || app.active !== ws || ws.state.current !== message.rid) return
        await ws.actions.forward(message, rid, id)
        destinations.value.delete(rid)
        sent.value.add(rid)
      }
    }
    if (!disposed) {
      emit('close')
      app.notice(task === 'report' ? 'chat.reported' : 'chat.forwarded')
    }
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
onMounted(() => { if (task === 'receipts') void submit() })
</script>

<template>
  <DialogFrame :title="title" @close="(task === 'receipts' || !busy) && emit('close')">
    <form class="stack" @submit.prevent="submit">
      <div v-if="task === 'reactions'" class="stack">
        <section v-for="reaction in message.reactions" :key="reaction.code">
          <h3 class="flex"><EmojiCode :ws="ws" :code="reaction.code"/> {{ reaction.usernames.length }}</h3>
          <div v-for="name in reaction.usernames" :key="name" class="person flex">
            <Avatar :ws="ws" :name="name" :username="name" size="small"/> {{ '@' + name }}
          </div>
        </section>
      </div>
      <template v-else-if="task === 'receipts'">
        <Spinner v-if="busy && !receipts.length" :label="t('common.loading')"/>
        <p v-else-if="!error && !receipts.length">{{ t('chat.notRead') }}</p>
        <div v-for="receipt in receipts" :key="receipt.id" class="person flex">
          <Avatar v-if="receipt.user" :ws="ws" :name="receipt.user.name" :username="receipt.user.username" size="small"/>
          <b class="grow">{{ receipt.user?.name || t('chat.unknownReader') }}</b><time class="help">{{ fullTime(receipt.time) }}</time>
        </div>
        <ActionButton v-if="error" @click="submit">{{ t('common.retry') }}</ActionButton>
      </template>
      <template v-else>
        <Notice class="clip">{{ message.alias || message.author.name }} · {{ message.text || message.attachments[0]?.name }}</Notice>
        <TextField v-if="task === 'report'" v-model="reason" :label="t('chat.reportReason')" :disabled="busy" required maxlength="2000"/>
        <template v-else>
          <p class="help">{{ t('chat.forwardHint') }}</p>
          <SearchField v-model="query" autofocus :label="t('rooms.findChat')" :clear-label="t('common.clear')"/>
          <div class="targets stack scroll">
            <CheckField v-for="room in matches" :key="room.id" :model-value="destinations.has(room.id) || sent.has(room.id)"
              :disabled="busy || sent.has(room.id)" @update:model-value="toggle(room.id, $event)">
              {{ room.title }} <span v-if="room.type === 'd'" class="help">{{ room.peer ? '@' + room.peer : t('rooms.groupDM') }}</span>
            </CheckField>
            <p v-if="!matches.length" class="help">{{ t('rooms.noMatches') }}</p>
          </div>
          <p v-if="destinations.size">{{ [...destinations.keys()].map(id => choices.get(id)).join(', ') }}</p>
        </template>
      </template>
      <Notice v-if="error" tone="error">{{ error }}</Notice>
      <FormActions v-if="task === 'report' || task === 'forward'" submit :busy="busy"
        :disabled="!ws.online || (task === 'forward' ? !destinations.size : !reason.trim())" @cancel="emit('close')">
        {{ task === 'forward' ? t('chat.forward') : t('common.send') }}
      </FormActions>
    </form>
  </DialogFrame>
</template>

<style scoped>
.targets { max-height: min(45dvh, 360px); padding: var(--space-4); }
.person { gap: var(--space-8); margin-block: var(--space-8); overflow-wrap: anywhere; }
</style>
