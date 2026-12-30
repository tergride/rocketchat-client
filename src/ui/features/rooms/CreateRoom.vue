<script setup lang="ts">
import { t } from '@/i18n'
import { CheckField, FormActions, Notice, SelectField, TextField } from '@/ui/components'
import UsernameField from '@/ui/shared/UsernameField.vue'
import { computed, ref, watch } from 'vue'
import { useClient } from '@/ui/composables/useClient'
import type { CreationDialog } from '@/app/store'
import type { Workspace } from '@/app/sessions/workspace'
import type { RoomCreation } from '@/domain/model'
import { ClientError, problem } from '@/domain/errors'

const app = useClient()

const { ws, kind } = defineProps<{ ws: Workspace; kind: CreationDialog }>()
const source = ref(ws.room?.id ?? '')
const parent = computed(() => ws.findRoom(source.value))
const parents = computed(() => ws.state.rooms.filter(room => room.type !== 'l' && !room.parentId && !room.readOnly && !room.archived && !room.federated &&
  ws.management.allowed('start-discussion', room, true)).map(room => ({ value: room.id, label: room.title })))
const messageId = app.ui.parentMessage || undefined
const policy = ws.server.encryption
const name = ref('')
const members = ref('')
const topic = ref('')
const reply = ref('')
const readOnly = ref(false)
const broadcast = ref(false)
const canRestrict = computed(() => ws.management.allowedAsOwner('set-readonly'))
const discussion = kind === 'discussion'
const team = kind === 'team'
const child = kind === 'teamChannel'
function canCreate(privateRoom: boolean) {
  if (discussion) {
    const sourceMessage = messageId ? ws.messages.find(m => m.id === messageId && m.rid === source.value) : undefined
    return !ws.server.readOnly && !!parent.value && (!messageId || !!sourceMessage) && ws.management.canDiscuss(parent.value, sourceMessage?.author.id)
  }
  const allowed = privateRoom ? 'create-p' : 'create-c'
  if (team && !ws.management.allowed('create-team', undefined, true)) return false
  const teamRoom = child && ws.state.rooms.find(room => room.teamMain && room.teamId === parent.value?.teamId)
  if (child) return !!teamRoom && ws.management.allowed(privateRoom ? 'create-team-group' : 'create-team-channel', teamRoom, true)
  return ws.management.allowed(allowed, undefined, true)
}
const privateRoom = ref(discussion ? parent.value?.type !== 'c' : canCreate(true))
const mandatory = computed(() => !!policy?.enabled && !!policy.forcePrivate || discussion && !!parent.value?.encrypted)
const encrypted = ref(mandatory.value || !!policy?.defaultPrivate)
watch(source, () => {
  privateRoom.value = parent.value?.type !== 'c'
  encrypted.value = mandatory.value || !!policy?.defaultPrivate
  reply.value = ''
})
watch(broadcast, enabled => { readOnly.value = enabled })
const saving = ref(false)
const created = ref<{ id: string; skipped: number; encrypted: boolean }>()
const error = ref('')

function options(): RoomCreation {
  const usernames = [...new Set(members.value.split(/[,\s]+/).map(x => x.trim().replace(/^@/, '')).filter(Boolean))]
  const common = { name: name.value.trim(), usernames, topic: topic.value.trim() || undefined,
    readOnly: !discussion && canRestrict.value && readOnly.value, broadcast: !discussion && canRestrict.value && broadcast.value,
    encrypted: privateRoom.value && (mandatory.value || encrypted.value) }
  const room = parent.value
  if (discussion) {
    if (!room || room.parentId || room.archived || messageId && !ws.messages.some(m => m.id === messageId && m.rid === source.value)) {
      throw new ClientError('missing', 'rooms.parentMissing')
    }
    return { ...common, kind: 'discussion', parent: room, messageId, reply: common.encrypted ? undefined : reply.value.trim() || undefined }
  }
  if (team) return { ...common, kind: 'team', privateRoom: privateRoom.value }
  if (child && !room?.teamId) throw new ClientError('missing', 'rooms.teamMissing')
  return { ...common, kind: 'channel', teamId: child ? room?.teamId : undefined, privateRoom: privateRoom.value }
}

async function submit() {
  if (!ws.online || saving.value || !name.value.trim() || !canCreate(privateRoom.value)) return
  saving.value = true
  error.value = ''
  try {
    if (!created.value) {
      const request = options()
      created.value = { ...await ws.rooms.create(request), encrypted: request.encrypted }
    }
    if (app.active !== ws || app.ui.dialog !== kind) return
    const result = created.value
    await ws.navigate(result.id)
    if (app.active !== ws || app.ui.dialog !== kind) return
    app.ui.mobileRoom = true
    app.dialog('')
    if (result.encrypted && !ws.room?.encrypted) {
      app.notice('rooms.unencrypted')
    } else if (result.skipped) app.notice('rooms.skipped')
  } catch (e) {
    error.value = created.value ? t('rooms.openFailed') : t(problem(e).key)
  } finally { saving.value = false }
}
</script>

<template>
  <form class="stack" @submit.prevent="submit">
    <SelectField v-if="discussion && !messageId" v-model="source" :label="t('rooms.parentSelect')" :options="parents" :disabled="saving || !!created"/>
    <p v-else-if="discussion || child" class="help">{{ child ? t('rooms.team') : t('rooms.parent') }} {{ t('rooms.named', { name: parent?.title ?? '' }) }}</p>
    <TextField v-model="name" :label="team ? t('rooms.teamName') : discussion ? t('rooms.discussionName') : t('rooms.channelName')"
      required data-focus :disabled="saving || !!created" :placeholder="discussion ? t('rooms.topic') : t('rooms.example')" autocapitalize="off"/>
    <TextField v-model="topic" :label="t('rooms.roomTopic')" :disabled="saving || !!created"/>
    <UsernameField v-model="members" :ws="ws" :label="t('rooms.members')" :disabled="saving || !!created"/>
    <TextField v-if="discussion && !(privateRoom && (mandatory || encrypted))" v-model="reply"
      :label="t('rooms.initialMessage')" :disabled="saving || !!created" :maxlength="ws.server.maxMessage || undefined"/>
    <template v-if="!discussion">
      <CheckField v-model="readOnly" :disabled="saving || !!created || broadcast || !canRestrict">{{ t('rooms.roomReadOnly') }}</CheckField>
      <CheckField v-model="broadcast" :disabled="saving || !!created || !canRestrict">{{ t('rooms.broadcast') }}</CheckField>
      <p v-if="broadcast" class="help">{{ t('rooms.broadcastHint') }}</p>
    </template>
    <CheckField v-if="!discussion" v-model="privateRoom" :disabled="saving || !!created || !canCreate(!privateRoom)">
      {{ team ? t('rooms.privateTeam') : t('rooms.privateChannel') }}
    </CheckField>
    <CheckField v-if="privateRoom && policy?.enabled" v-model="encrypted" :disabled="mandatory || saving || !!created">
      {{ t('common.encryption') }} {{ mandatory ? t('rooms.required') : '' }}
    </CheckField>
    <p v-if="discussion" class="help">{{ t('rooms.discussionHint') }} {{ messageId ? t('rooms.inviteAuthor') : '' }}</p>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <FormActions submit :disabled="saving || !name.trim() || !ws.online || !canCreate(privateRoom)" @cancel="app.dialog('')">
      {{ created ? t('common.open') : t('common.create') }}
    </FormActions>
  </form>
</template>
