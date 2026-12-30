<script setup lang="ts">
import { ref, watch } from 'vue'
import { t } from '@/i18n'
import { problem } from '@/domain/errors'
import type { Workspace } from '@/app/sessions/workspace'
import type { Verification } from '@/domain/profile'
import { useClient } from '@/ui/composables/useClient'
import { ActionButton, TextField } from '@/ui/components'

const app = useClient()
const { ws, method } = defineProps<{ ws: Workspace; method: Verification['method'] }>()
const code = defineModel<string>({ required: true })
const busy = ref(false)
const notice = ref('')
watch(() => method, () => { notice.value = '' })
async function send() {
  if (busy.value) return
  busy.value = true
  try {
    await app.requestEmailCode(ws.server, ws.user.username)
    notice.value = t('common.emailSent')
  } catch (e) { notice.value = t(problem(e).key) }
  finally { busy.value = false }
}
</script>

<template>
  <TextField v-if="method === 'password'" v-model="code" :label="t('security.accountPassword')" type="password" autocomplete="current-password" required/>
  <TextField v-else v-model="code" :label="method === 'email' ? t('security.emailCode') : t('security.appCode')" autocomplete="one-time-code" required/>
  <ActionButton v-if="method === 'email'" :disabled="busy" variant="link" @click="send">{{ t('security.requestEmail') }}</ActionButton>
  <p v-if="notice" class="help" role="status">{{ notice }}</p>
</template>
