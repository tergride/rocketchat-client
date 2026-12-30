<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import ConversationTags from './ConversationTags.vue'
import type { Department } from '@/domain/support/staff'
import type { Conversation, FinishRequest, SupportApi } from '@/domain/support/service'
import { ActionButton, CheckField, FormActions, Notice, Spinner, TextArea, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, api, room, busy, canMail, email } = defineProps<{
  ws: Workspace
  api: SupportApi
  room: Conversation
  busy: boolean
  canMail: boolean
  email?: string
}>()
const emit = defineEmits<{ finish: [request: FinishRequest]; cancel: [] }>()
const { run, current, busy: loading, error } = useWorkspaceTask(ws)
const department = shallowRef<Department>()
const comment = ref('')
const tags = ref([...room.tags])
const wantsMail = ref(!!room.transcript || ws.account.preferences.omnichannelTranscriptEmail)
const subject = ref(room.transcript?.subject || room.title)
const recipient = computed(() => room.transcript?.email || email)
const alwaysMail = computed(() => !!ws.server.livechatPolicy?.alwaysEmail)
const needComment = computed(() => ws.server.livechatPolicy?.comment !== false)
const canChoose = computed(() => canMail && !!recipient.value && !alwaysMail.value)
const missingTag = computed(() => department.value?.requestTagBeforeClosingChat && !tags.value.length)
const ready = computed(() => !busy && !loading.value && ws.online &&
  (!needComment.value || !!comment.value.trim()) && !missingTag.value &&
  (!canChoose.value || !wantsMail.value || !!subject.value.trim()))

function load() {
  if (!room.department) return
  void run(async () => {
    const data = await api.staff.department(room.department)
    if (current()) department.value = data
  })
}
function submit() {
  if (!ready.value) return
  const request: FinishRequest = { comment: comment.value.trim(), tags: tags.value }
  if (canChoose.value && recipient.value) {
    if (!wantsMail.value && room.transcript) request.transcript = false
    if (wantsMail.value && (!room.transcript || subject.value.trim() !== room.transcript.subject)) {
      request.transcript = { email: recipient.value, subject: subject.value.trim() }
    }
  } else if (alwaysMail.value && recipient.value && !room.transcript) {
    request.transcript = { email: recipient.value, subject: subject.value }
  }
  emit('finish', request)
}
onMounted(load)
</script>

<template>
  <form class="stack" @submit.prevent="submit">
    <Notice tone="warning">{{ t('support.finishHint') }}</Notice>
    <Spinner v-if="loading"/>
    <template v-if="error">
      <Notice tone="error">{{ error }}</Notice>
      <ActionButton @click="load">{{ t('common.retry') }}</ActionButton>
    </template>
    <label class="field">{{ t('support.comment') }}
      <TextArea v-model="comment" :label="t('support.comment')" :required="needComment" :rows="3"/>
    </label>
    <p v-if="needComment && !comment.trim()" class="help">{{ t('support.needComment') }}</p>
    <ConversationTags v-model="tags" :options="department?.chatClosingTags"
      :required="department?.requestTagBeforeClosingChat"/>
    <p v-if="missingTag" class="help">{{ t('support.needTag') }}</p>
    <template v-if="canChoose && recipient">
      <CheckField v-model="wantsMail">{{ t('support.sendTranscript', { email: recipient }) }}</CheckField>
      <TextField v-if="wantsMail" v-model="subject" :label="t('support.subject')" required/>
      <Notice v-if="room.transcript && !wantsMail" tone="warning">{{ t('support.cancelMail') }}</Notice>
    </template>
    <template v-else-if="alwaysMail || room.transcript">
      <Notice v-if="recipient">{{ t('support.scheduled', { email: recipient }) }}</Notice>
      <Notice v-else>{{ t('support.notifyAlways') }}</Notice>
    </template>
    <FormActions submit destructive :busy="busy" :disabled="!ready" @cancel="emit('cancel')">{{ t('support.finish') }}</FormActions>
  </form>
</template>
