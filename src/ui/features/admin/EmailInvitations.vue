<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { t } from '@/i18n'
import type { Administration } from '@/domain/admin/console'
import type { Workspace } from '@/app/sessions/workspace'
import { ActionButton, FormActions, Notice, TextArea } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const { run, current, busy, error } = useWorkspaceTask(ws)
const mail = ref(false)
const expanded = ref(false)
const input = ref('')
const recipients = computed(() => [...new Set(input.value.toLowerCase().split(/[\s,;]+/).filter(Boolean))])
const invalid = computed(() => recipients.value.some(email => !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/u.test(email)))
const review = ref<string[]>([])
const sent = ref(false)
const uncertain = ref(false)
onMounted(() => {
  void run(async () => {
    const ready = await api.smtpConfigured()
    if (current()) mail.value = ready
  })
})

async function send() {
  if (busy.value || !review.value.length || !ws.management.allowed('bulk-register-user') || !mail.value) return
  const emails = review.value
  const ok = await run(() => api.inviteByEmail(emails))
  if (!current()) return
  sent.value = ok
  uncertain.value = !ok
  review.value = []
  expanded.value = false
  input.value = ''
}
</script>

<template>
  <div class="stack">
    <div v-if="review.length" class="stack">
      <Notice tone="warning">{{ t('admin.inviteReview') }}</Notice>
      <bdi v-for="address in review" :key="address">{{ address }}</bdi>
      <FormActions :disabled="!ws.online" :busy="busy" @cancel="review = []" @confirm="send">{{ t('admin.inviteMail') }}</FormActions>
    </div>
    <form v-else-if="expanded" class="stack" @submit.prevent="review = recipients">
      <label class="field">{{ t('admin.inviteAddresses') }}
        <TextArea v-model="input" :label="t('admin.inviteAddresses')" :rows="4" autocomplete="off" spellcheck="false"/>
      </label>
      <Notice v-if="invalid" tone="error">{{ t('admin.badAddress') }}</Notice>
      <FormActions submit :disabled="!ws.online || !recipients.length || invalid" @cancel="expanded = false; input = ''">{{ t('admin.inviteMail') }}</FormActions>
    </form>
    <ActionButton v-else :disabled="!ws.online || busy || !mail" @click="expanded = true; sent = uncertain = false; error = ''">{{ t('admin.inviteMail') }}</ActionButton>
    <p v-if="!busy && !mail && !error" class="help">{{ t('admin.mailOff') }}</p>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Notice v-if="uncertain" tone="warning">{{ t('admin.inviteFailed') }}</Notice>
    <Notice v-if="sent" role="status">{{ t('admin.inviteSent') }}</Notice>
  </div>
</template>
