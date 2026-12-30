<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Copy, Eye, EyeOff, RefreshCw, Trash2 } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { PersonalToken, TokenAction } from '@/domain/security'
import { useChallenge } from '@/ui/composables/useChallenge'
import { useClient } from '@/ui/composables/useClient'
import { ActionButton, FormActions, IconButton, Notice, Spinner, TextField } from '@/ui/components'
import VerificationField from '@/ui/shared/VerificationField.vue'
import { fullTime } from '@/ui/shared/format'

const { ws } = defineProps<{ ws: Workspace }>()
const app = useClient()
const { code, method, busy, error, ready, run, clear } = useChallenge(ws)
const api = ws.client.security!
const tokens = ref<PersonalToken[]>([])
const name = ref('')
const action = ref<TokenAction>()
const visible = ref(false)
const secret = ref('')
const label = computed(() => t(action.value === 'revoke' ? 'security.removeToken' :
  action.value === 'regenerate' ? 'security.regenerateToken' : 'security.newToken'))
let closed = false
let expiry: ReturnType<typeof setTimeout> | undefined

function reset() {
  clearTimeout(expiry)
  secret.value = ''
  name.value = ''
  action.value = undefined
  visible.value = false
  clear()
}
function start(next: TokenAction, current = '') {
  reset()
  name.value = current
  action.value = next
}
function refresh() {
  reset()
  void run(async () => { tokens.value = await api.tokens() })
}
onMounted(refresh)
onBeforeUnmount(() => { closed = true; reset() })

async function copy() {
  if (!secret.value) return
  try { await navigator.clipboard.writeText(secret.value); app.notice('chat.copiedText') }
  catch { app.notice('chat.clipboard') }
}

async function submit() {
  if (!action.value || !name.value.trim()) return
  await run(async verification => {
    const value = await api.changeToken(action.value!, name.value, verification)
    if (closed || ws.closedSession) return
    reset()
    if (value) {
      secret.value = value
      expiry = setTimeout(refresh, 120000)
    } else tokens.value = await api.tokens()
  })
}
</script>

<template>
  <div class="stack" :aria-busy="busy">
    <Notice v-if="error" tone="warning">{{ error }}</Notice>
    <template v-if="secret">
      <Notice tone="warning">{{ t('security.tokenWarning') }}</Notice>
      <span class="help">{{ t('security.userId') }} · <code>{{ ws.user.id }}</code></span>
      <div class="secret">
        <code>{{ visible ? secret : '••••••••••••' }}</code>
        <IconButton :label="t('security.showToken')" :aria-pressed="visible" @click="visible = !visible"><EyeOff v-if="visible"/><Eye v-else/></IconButton>
        <IconButton :label="t('security.copyToken')" @click="copy"><Copy/></IconButton>
      </div>
      <ActionButton @click="refresh">{{ t('security.tokenDone') }}</ActionButton>
    </template>
    <form v-else-if="action" class="stack" @submit.prevent="submit">
      <TextField v-if="action === 'create'" v-model="name" :label="t('security.tokenName')" :disabled="busy" maxlength="128" autocomplete="off"/>
      <Notice v-else tone="warning">{{ t(action === 'revoke' ? 'security.confirmRevoke' : 'security.confirmRegenerate', { name }) }}</Notice>
      <VerificationField v-if="method" v-model="code" :ws="ws" :method="method"/>
      <FormActions :disabled="!ready || !name.trim()" :busy="busy" :destructive="action !== 'create'" submit @cancel="reset">{{ label }}</FormActions>
    </form>
    <Spinner v-else-if="busy"/>
    <template v-else>
      <span v-if="!tokens.length && !error" class="help">{{ t('security.noTokens') }}</span>
      <div v-for="token in tokens" :key="token.name" class="token">
        <div class="grow">
          <strong>{{ token.name }}</strong>
          <div class="help">{{ token.created ? fullTime(token.created) : '' }} · …{{ token.suffix }}</div>
          <div v-if="token.bypass" class="help">{{ t('security.tokenBypass') }}</div>
        </div>
        <IconButton :label="t('security.regenerateToken')" @click="start('regenerate', token.name)"><RefreshCw/></IconButton>
        <IconButton class="danger" :label="t('security.removeToken')" @click="start('revoke', token.name)"><Trash2/></IconButton>
      </div>
      <ActionButton @click="start('create')">{{ t('security.newToken') }}</ActionButton>
    </template>
  </div>
</template>

<style scoped>
.token,.secret { display: flex; align-items: center; gap: var(--space-4); overflow-wrap: anywhere; }
.secret { padding: var(--space-8); border-radius: var(--radius-control); background: var(--fill); }
code { user-select: text; overflow-wrap: anywhere; }
.secret code { flex: 1; min-width: 0; }
</style>
