<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import { invitation } from '@/domain/entry'
import { FormActions, Notice, TextField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

const { ws, token } = defineProps<{ ws: Workspace; token?: string }>()
const emit = defineEmits<{ cancel: [] }>()
const app = useClient()
const url = ref('')
const error = ref('')
const busy = ref(false)
async function submit() {
  if (busy.value) return
  const value = token || invitation(ws.server.url, url.value)
  if (!value) { error.value = t('accounts.badInvite'); return }
  busy.value = true
  error.value = ''
  try {
    await app.access(ws.server).invite(value)
    await app.acceptInvite(ws, value)
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
</script>

<template>
  <form class="stack" @submit.prevent="submit">
    <p>{{ t('accounts.invitedAs', { user: ws.identity.user.username, server: ws.server.url }) }}</p>
    <TextField v-if="!token" v-model="url" :label="t('accounts.pasteInvite')" type="password" autocomplete="off" required :disabled="busy"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <FormActions :busy="busy" submit @cancel="emit('cancel')">{{ t('common.join') }}</FormActions>
  </form>
</template>
