<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowLeft, ArrowRightLeft, History, Mail, MessageSquare, RotateCcw, UserRound } from '@lucide/vue'
import { t } from '@/i18n'
import type { CustomField } from '@/domain/support/contacts'
import ExtraFields from './ExtraFields.vue'
import type { Workspace } from '@/app/sessions/workspace'
import ConversationTags from './ConversationTags.vue'
import { conversationRights, type Conversation, type Routing, type SupportApi, type Visitor } from '@/domain/support/service'
import { ActionButton, FormActions, Notice, Spinner, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { useClient } from '@/ui/composables/useClient'
import { fullTime } from '@/ui/shared/format'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import ConversationHistory from './ConversationHistory.vue'
import FinishConversation from './FinishConversation.vue'
import RouteForm from './RouteForm.vue'

const { ws, api, room, agent } = defineProps<{
  ws: Workspace; api: SupportApi; room: Conversation; agent: boolean
}>()
const emit = defineEmits<{ back: [changed?: boolean]; closed: [room: Conversation] }>()
const app = useClient()
const { run, current, busy, error } = useWorkspaceTask(ws)
const allowed = (right: string) => ws.management.allowed(right)
const rights = computed(() => conversationRights(room, ws.user.id, allowed, agent))
const member = computed(() => !!ws.findRoom(room.rid))
const visitor = ref<Visitor>()
const mode = ref<'view' | 'edit' | 'history' | 'transfers' | 'route' | 'transcript' | 'return' | 'finish' | 'remove'>('view')
const fields = ref<Visitor>()
const roomFields = ref({ ...room.fields })
const definitions = ref<{ visitor: CustomField[]; room: CustomField[] }>({ visitor: [], room: [] })
const topic = ref(room.topic)
const tags = ref([...room.tags])
const email = ref('')
const subject = ref(room.title)
const disabled = computed(() => busy.value || !ws.online)
function cancel() {
  mode.value = 'view'
  error.value = ''
  tags.value = [...room.tags]
  topic.value = room.topic
}

onMounted(() => {
  if (room.visitor && !room.inquiry && allowed('view-livechat-contact')) void run(async () => {
    const data = await api.visitor(room.visitor)
    if (current()) {
      visitor.value = data
      email.value = data.email
    }
  })
})

async function edit() {
  const guest = visitor.value
  if (!guest || !rights.value.edit) return
  if (allowed('edit-livechat-room-customfields') && allowed('view-livechat-room-customfields')) {
    if (!await run(async () => {
      const [visitorFields, roomFields] = await Promise.all([api.contacts.form('visitor'), api.contacts.form('room')])
      definitions.value = { visitor: visitorFields, room: roomFields }
    })) return
  }
  roomFields.value = { ...room.fields }
  fields.value = { ...guest, fields: { ...guest.fields } }
  mode.value = 'edit'
}

function open() {
  void run(async () => {
    if (room.inquiry && rights.value.take) await api.take(room.inquiry)
    else if (!member.value) await api.join(room.rid)
    if (!current()) return
    await ws.navigate(room.rid)
    if (!current()) return
    app.ui.mobileRoom = true
    app.dialog('')
  })
}

function update(task: () => Promise<void>, closed?: Conversation) {
  if (disabled.value) return
  void run(async () => {
    await task()
    if (!current()) return
    app.notice('admin.saved')
    if (closed && !ws.account.preferences.omnichannelHideConversationAfterClosing) {
      cancel()
      emit('closed', closed)
    } else emit('back', true)
    void ws.refreshRooms().catch(issue => ws.error(issue))
  })
}
function route(target: Routing, note: string) {
  if (rights.value.assign && room.inquiry && target.userId) {
    const { inquiry } = room
    update(() => api.take(inquiry, target.userId))
  } else if (rights.value.transfer) update(() => api.transfer(room.rid, target, note))
}
function commit() {
  const data = fields.value
  const original = visitor.value
  if (mode.value === 'return' && rights.value.requeue) update(() => api.requeue(room.rid))
  if (mode.value === 'edit' && data && original && rights.value.edit) update(() => api.edit({ ...room, fields: roomFields.value, topic: topic.value, tags: tags.value }, data, original))
  if (mode.value === 'transcript' && rights.value.transcript) update(() => api.transcript(room.rid,
    room.transcript ? undefined : { email: email.value.trim(), subject: subject.value.trim() }))
}
</script>

<template>
  <ConfirmOperation v-if="mode === 'remove' && rights.remove" :ws="ws" :target="room.title.trim() || room.rid"
    :title="t('support.removeChat')" :description="t('support.removeChatHint')" destructive type-name
    :execute="() => api.removeClosed(room.rid)" @cancel="cancel" @done="emit('back', true)">
    <p class="help">{{ room.time ? fullTime(room.time) : room.rid }}</p>
  </ConfirmOperation>
  <div v-else class="stack">
    <ActionButton variant="link" class="back" :disabled="busy" @click="mode === 'view' ? emit('back') : cancel()">
      <ArrowLeft class="sm"/>{{ t(mode === 'view' ? 'admin.back' : 'support.details') }}
    </ActionButton>
    <div>
      <h3 class="flex"><UserRound/>{{ room.title }}</h3>
      <p class="help">{{ [room.source, room.time ? fullTime(room.time) : '', room.open ? '' : t('support.finished')].filter(Boolean).join(' · ') }}</p>
    </div>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Spinner v-if="busy && mode === 'view'"/>
    <template v-if="mode === 'view'">
      <p v-if="room.preview">{{ room.preview }}</p>
      <p v-if="room.topic">{{ room.topic }}</p>
      <p v-if="visitor" class="help">{{ [visitor.name, visitor.email, visitor.phone].filter(Boolean).join(' · ') }}</p>
      <p v-if="room.tags.length" class="help">{{ room.tags.join(', ') }}</p>
      <p v-if="!room.inquiry">{{ t('support.agent') }} · {{ room.agentName || t('support.unassigned') }}</p>
      <Notice v-if="room.transcript && rights.transcript">{{ t('support.scheduled', { email: room.transcript.email }) }}</Notice>
      <div class="split">
        <ActionButton v-if="room.open && (!room.inquiry || rights.take)" variant="primary" :disabled="busy || !ws.online" @click="open">
          <MessageSquare/>{{ t(room.inquiry ? 'support.take' : member ? 'common.open' : 'support.join') }}
        </ActionButton>
        <ActionButton v-if="!room.inquiry" @click="mode = 'history'"><History/>{{ t('support.history') }}</ActionButton>
        <ActionButton v-if="!room.inquiry && allowed('view-livechat-rooms')" @click="mode = 'transfers'">{{ t('support.transfers') }}</ActionButton>
        <ActionButton v-if="visitor && rights.edit" :disabled="disabled" @click="edit">{{ t('common.edit') }}</ActionButton>
        <ActionButton v-if="rights.assign" :disabled="disabled" @click="mode = 'route'">{{ t('support.assignInquiry') }}</ActionButton>
        <ActionButton v-if="rights.transfer" :disabled="disabled" @click="mode = 'route'"><ArrowRightLeft/>{{ t('support.route') }}</ActionButton>
        <ActionButton v-if="rights.requeue" :disabled="disabled" @click="mode = 'return'"><RotateCcw/>{{ t('support.return') }}</ActionButton>
        <ActionButton v-if="rights.transcript" :disabled="disabled" @click="mode = 'transcript'"><Mail/>{{ t('support.transcript') }}</ActionButton>
      </div>
      <ActionButton v-if="rights.remove" :disabled="disabled" variant="danger" @click="mode = 'remove'">{{ t('support.removeChat') }}</ActionButton>
      <div v-if="rights.close" class="separator">
        <ActionButton variant="danger" :disabled="disabled" @click="mode = 'finish'">{{ t('support.finish') }}</ActionButton>
      </div>
    </template>
    <ConversationHistory v-else-if="mode === 'history' || mode === 'transfers'" :rid="room.rid" :transfers="mode === 'transfers'" :api="api" :ws="ws"/>
    <RouteForm v-else-if="mode === 'route'" :ws="ws" :api="api" :room="room" :busy="busy" @route="route" @cancel="cancel"/>
    <FinishConversation v-else-if="mode === 'finish'" :ws="ws" :api="api" :room="room" :busy="busy" :email="visitor?.email"
      :can-mail="rights.transcript" @cancel="cancel"
      @finish="request => rights.close && update(() => api.close(room.rid, request),
        { ...room, open: false, held: false, tags: request.tags, time: Date.now(), transcript: undefined })"/>
    <form v-else class="stack" @submit.prevent="commit">
      <template v-if="mode === 'edit' && fields">
        <TextField v-model="fields.name" :label="t('support.visitor')" required/>
        <TextField v-model="fields.email" :disabled="fields.multipleEmails" type="email" :label="t('support.email')"/>
        <TextField v-model="fields.phone" :disabled="fields.multiplePhones" type="tel" :label="t('support.phone')"/>
        <Notice v-if="fields.multipleEmails || fields.multiplePhones">{{ t('support.multipleContacts') }}</Notice>
        <ExtraFields v-model="fields.fields" :definitions="definitions.visitor"/>
        <TextField v-model="topic" :label="t('support.topic')"/>
        <ExtraFields v-model="roomFields" :definitions="definitions.room"/>
      </template>
      <template v-if="mode === 'transcript'">
        <Notice tone="warning">{{ t(room.transcript ? 'support.cancelMail' : 'support.confirmMail') }}</Notice>
        <template v-if="!room.transcript">
          <TextField v-model="email" type="email" :label="t('support.email')" required/>
          <TextField v-model="subject" :label="t('support.subject')" required/>
        </template>
      </template>
      <Notice v-if="mode === 'return'" tone="warning">{{ t('support.returnHint') }}</Notice>
      <ConversationTags v-if="mode === 'edit'" v-model="tags"/>
      <FormActions submit :busy="busy" :disabled="disabled" @cancel="cancel">
        {{ t(mode === 'return' ? 'support.return' : mode === 'edit' ? 'common.save' : 'admin.confirm') }}
      </FormActions>
    </form>
  </div>
</template>
