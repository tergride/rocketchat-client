<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { OwnershipChange } from '@/domain/security'
import { t } from '@/i18n'
import { useClient } from '@/ui/composables/useClient'
import { useChallenge } from '@/ui/composables/useChallenge'
import { ActionButton, CheckField, DialogFrame, FormActions, Notice, Spinner, TextField } from '@/ui/components'

const { ws } = defineProps<{ ws: Workspace }>()
const app = useClient()
const api = ws.client.security!
const { run, busy, error, clear } = useChallenge(ws)
const confirm = ref(false)
const hasPassword = ref<boolean>()
const username = ref('')
const password = ref('')
const remove = ref(false)
const changes = ref<OwnershipChange>()
const consent = ref(false)
onMounted(() => run(async () => { hasPassword.value = await api.hasPassword() }))
onBeforeUnmount(reset)

function reset() {
  confirm.value = consent.value = remove.value = false
  password.value = username.value = ''
  changes.value = undefined
  clear()
}
async function submit() {
  if (busy.value || !confirm.value || hasPassword.value === undefined || username.value !== ws.user.username ||
      hasPassword.value && !password.value || changes.value && !consent.value) return
  const purge = remove.value
  const proof = hasPassword.value ? password.value : username.value
  password.value = ''
  await run(async () => {
    const ownership = await api.deleteAccount(proof, !!changes.value && consent.value)
    if (ownership) {
      changes.value = ownership
      consent.value = false
      return
    }
    reset()
    await app.logout(ws.key, purge, purge, true)
    app.notice('security.accountDeleted')
  })
}
</script>

<template>
  <Notice v-if="error && !confirm" tone="warning">{{ error }}</Notice>
  <Spinner v-else-if="hasPassword === undefined"/>
  <ActionButton v-else variant="danger" @click="confirm = true">{{ t('security.deleteAccount') }}</ActionButton>
  <DialogFrame v-if="confirm" :title="t('security.deleteAccount')" @close="!busy && reset()">
    <form class="stack" @submit.prevent="submit">
      <Notice tone="warning">{{ t('security.deleteIdentity', { user: '@' + ws.user.username, server: ws.server.name }) }}</Notice>
      <template v-if="changes">
        <strong>{{ t('security.ownedRooms') }}</strong>
        <div v-if="changes.remove.length" class="rooms"><b>{{ t('security.willRemove') }}</b>
          <p v-for="(room, index) in changes.remove" :key="index">{{ room }}</p>
        </div>
        <div v-if="changes.transfer.length" class="rooms"><b>{{ t('security.willTransfer') }}</b>
          <p v-for="(room, index) in changes.transfer" :key="index">{{ room }}</p>
        </div>
        <CheckField v-model="consent" :disabled="busy">{{ t('security.allowOwnership') }}</CheckField>
      </template>
      <TextField v-model="username" :label="t('security.typeUsername', { name: ws.user.username })" :disabled="busy" autocomplete="off"/>
      <TextField v-if="hasPassword" v-model="password" :label="t('security.accountPassword')" type="password" autocomplete="current-password" :disabled="busy"/>
      <CheckField v-model="remove" :disabled="busy">{{ t('security.clearDeleted') }}</CheckField>
      <Notice v-if="error" tone="warning">{{ error }}</Notice>
      <FormActions destructive submit :busy="busy" :disabled="username !== ws.user.username || !!hasPassword && !password || !!changes && !consent" @cancel="reset">{{ t('security.deleteAccount') }}</FormActions>
    </form>
  </DialogFrame>
</template>

<style scoped>
.rooms { overflow-wrap: anywhere; font-size: var(--text-small); }
</style>
