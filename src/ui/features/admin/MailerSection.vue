<script setup lang="ts">
import { computed, ref } from 'vue'
import { MailCheck, Send } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import { recipients, type Mailing } from '@/domain/admin/connections'
import { ActionButton, Notice, TextArea, TextField } from '@/ui/components'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const draft = ref<Mailing>({ from: '', subject: '', body: '\n\n[unsubscribe]', query: '' })
const test = ref<boolean>()
const sent = ref('')
const allowed = computed(() => ws.management.allowed('send-mail') && ws.online)
const filterValid = computed(() => {
  try { recipients(draft.value.query); return true }
  catch { return false }
})
const valid = computed(() => {
  const { from, subject, body } = draft.value
  return allowed.value && filterValid.value && from.trim() && subject.trim() && body.includes('[unsubscribe]')
})
function done() {
  sent.value = t(test.value ? 'admin.sentTest' : 'admin.sentMail')
  if (!test.value) draft.value = { ...draft.value, subject: '', body: '\n\n[unsubscribe]', query: '' }
  test.value = undefined
}
</script>

<template>
  <ConfirmOperation v-if="test !== undefined" :ws="ws" :target="test ? draft.from.trim() : draft.subject"
    :title="t(test ? 'admin.mailTest' : 'admin.mailer')" :type-name="!test"
    :description="t(test ? 'admin.testToSender' : draft.query.trim() ? 'admin.mailFilter' : 'admin.mailEveryone')"
    :execute="() => api.connections.mail({ ...draft }, test === true)" @cancel="test = undefined" @done="done">
    <p v-if="!test && draft.query.trim()" class="help">{{ draft.query }}</p>
  </ConfirmOperation>
  <div v-else class="stack" @input="sent = ''">
    <Notice v-if="!allowed">{{ t('admin.noAccess') }}</Notice>
    <TextField v-model="draft.from" :label="t('admin.from')" type="email" autocomplete="off"/>
    <TextField v-model="draft.subject" :label="t('admin.subject')"/>
    <label class="field">{{ t('admin.mailBody') }}
      <TextArea v-model="draft.body" :label="t('admin.mailBody')" :rows="8"/>
    </label>
    <p class="help">{{ t('admin.mailHelp') }}</p>
    <TextField v-model="draft.query" :label="t('admin.recipients')" spellcheck="false" :hint="t('admin.mailEveryone')"/>
    <Notice v-if="!filterValid" tone="error">{{ t('admin.invalidFilter') }}</Notice>
    <Notice v-if="sent" role="status">{{ sent }}</Notice>
    <div class="toolbar">
      <ActionButton :disabled="!valid" @click="test = true"><MailCheck/>{{ t('admin.mailTest') }}</ActionButton>
      <ActionButton :disabled="!valid" variant="primary" @click="test = false"><Send/>{{ t('common.send') }}</ActionButton>
    </div>
  </div>
</template>
