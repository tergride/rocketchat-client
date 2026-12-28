<script setup lang="ts">
import { t } from '@/i18n'
import { CheckField, FormActions, Notice, TextField } from '@/ui/components'
import { computed, ref } from 'vue'
import { useClient } from '@/ui/composables/useClient'
import type { CreationDialog } from '@/app/store'
import type { Workspace } from '@/app/sessions/workspace'
import type { RoomCreation } from '@/domain/model'
import { ClientError, problem } from '@/domain/errors'

const app = useClient()

const { ws, kind } = defineProps<{ ws: Workspace; kind: CreationDialog }>()
const source = ws.room?.id
const parent = computed(() => source ? ws.findRoom(source) : undefined)
const messageId = app.ui.parentMessage || undefined
const policy = ws.server.encryption
const name = ref('')
const members = ref('')
const discussion = kind === 'discussion'
const team = kind === 'team'
const child = kind === 'teamChannel'
const privateRoom = ref(discussion ? parent.value?.type !== 'c' : child && parent.value?.type === 'p')
const mandatory = computed(() => !!policy?.enabled && !!policy.forcePrivate || discussion && !!parent.value?.encrypted)
const encrypted = ref(mandatory.value || !!policy?.defaultPrivate)
const saving = ref(false)
const created = ref<{ id: string; skipped: number; encrypted: boolean }>()
const error = ref('')

function options(): RoomCreation {
  const usernames = [...new Set(members.value.split(/[,\s]+/).map(x => x.trim().replace(/^@/, '')).filter(Boolean))]
  const common = { name: name.value.trim(), usernames, encrypted: privateRoom.value && (mandatory.value || encrypted.value) }
  const room = parent.value
  if (discussion) {
    if (!room || room.parentId || room.archived || messageId && !ws.messages.some(m => m.id === messageId && m.rid === source)) {
      throw new ClientError('missing', 'rooms.parentMissing')
    }
    return { ...common, kind: 'discussion', parent: room, messageId }
  }
  if (team) return { ...common, kind: 'team', privateRoom: privateRoom.value }
  if (child && !room?.teamId) throw new ClientError('missing', 'rooms.teamMissing')
  return { ...common, kind: 'channel', teamId: child ? room?.teamId : undefined, privateRoom: privateRoom.value }
}

async function submit() {
  if (!ws.online || saving.value || !name.value.trim()) return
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
    <p v-if="discussion || child" class="help">{{ child ? t('rooms.team') : t('rooms.parent') }} {{ t('rooms.named', { name: parent?.title ?? '' }) }}</p>
    <TextField v-model="name" :label="team ? t('rooms.teamName') : discussion ? t('rooms.discussionName') : t('rooms.channelName')"
      required data-focus :disabled="saving || !!created" :placeholder="discussion ? t('rooms.topic') : t('rooms.example')" autocapitalize="off"/>
    <TextField v-model="members" :label="t('rooms.members')" :disabled="saving || !!created" :placeholder="t('rooms.usernames')" autocapitalize="off"/>
    <CheckField v-if="!discussion" v-model="privateRoom" :disabled="saving || !!created">
      {{ team ? t('rooms.privateTeam') : t('rooms.privateChannel') }}
    </CheckField>
    <CheckField v-if="privateRoom && policy?.enabled" v-model="encrypted" :disabled="mandatory || saving || !!created">
      {{ t('common.encryption') }} {{ mandatory ? t('rooms.required') : '' }}
    </CheckField>
    <p v-if="discussion" class="help">{{ t('rooms.discussionHint') }} {{ messageId ? t('rooms.inviteAuthor') : '' }}</p>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <FormActions submit :disabled="saving || !name.trim() || !ws.online" @cancel="app.dialog('')">
      {{ created ? t('common.open') : t('common.create') }}
    </FormActions>
  </form>
</template>
