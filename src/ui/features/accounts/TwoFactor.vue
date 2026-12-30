<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { FactorState } from '@/domain/security'
import { t } from '@/i18n'
import { ActionButton, TextField, Notice, Spinner } from '@/ui/components'
import VerificationField from '@/ui/shared/VerificationField.vue'
import { useChallenge } from '@/ui/composables/useChallenge'

const { ws, mandatory } = defineProps<{ ws: Workspace; mandatory?: boolean }>()
const emit = defineEmits<{ complete: [] }>()
const { code, method, busy, error, ready, run, clear } = useChallenge(ws)
const api = ws.client.security
const rules = ws.server.accountRules
const state = ref<FactorState>()
const action = ref<'begin' | 'confirm' | 'disable' | 'regenerate' | 'email'>()
const qr = ref('')
const secret = ref('')
const otp = ref('')
const backup = ref<string[]>([])
const totp = computed(() => rules?.totp && state.value?.totp)
const email = computed(() => rules?.email && state.value?.email)
const needsMethod = computed(() => mandatory || state.value?.mandatory)
const requiredDone = computed(() => mandatory && (totp.value || email.value))
const label = computed(() => {
  switch (action.value) {
    case 'begin': return t('security.connectApp')
    case 'confirm': return t('security.confirmApp')
    case 'disable': return t('security.removeApp')
    case 'regenerate': return t('security.newCodes')
    case 'email': return email.value ? t('security.emailOff') : t('security.emailOn')
    default: return t('common.save')
  }
})

function cancel() {
  clear()
  action.value = undefined
  qr.value = secret.value = otp.value = ''
}
async function load() {
  if (!api) return
  state.value = await api.factors()
}
function complete() {
  backup.value = []
  cancel()
  if (mandatory) emit('complete')
  else void run(load)
}
function submit() {
  if (!api) return
  void run(async verification => {
    switch (action.value) {
      case 'begin': {
        const { secret: key, url } = await api.begin(verification)
        secret.value = key
        action.value = 'confirm'
        // Always leave the manual key available, even if the image cannot be drawn.
        qr.value = await import('qrcode').then(module => module.toDataURL(url, { width: 256, margin: 4 })).catch(() => '')
        return
      }
      case 'confirm':
        backup.value = await api.confirm(otp.value, verification)
        break
      case 'disable':
        await api.disable(otp.value)
        break
      case 'regenerate':
        backup.value = await api.regenerate(otp.value)
        break
      case 'email':
        await api.email(!email.value, verification)
        break
      default: return
    }
    cancel()
    if (!backup.value.length) {
      if (mandatory) emit('complete')
      else await load()
    }
  })
}
onMounted(() => { if (rules?.totp || rules?.email) void run(load) })
</script>

<template>
  <div class="stack" :aria-busy="busy">
    <Notice v-if="error" tone="error" role="alert">{{ error }}</Notice>
    <p v-if="!api || !rules?.totp && !rules?.email" class="help">{{ t('security.unavailable') }}</p>
    <template v-else-if="backup.length">
      <Notice tone="warning">{{ t('security.keepCodes') }}</Notice>
      <div class="codes"><code v-for="entry in backup" :key="entry">{{ entry }}</code></div>
      <ActionButton variant="primary" @click="complete">{{ t('security.savedCodes') }}</ActionButton>
    </template>
    <template v-else-if="!state">
      <Spinner v-if="busy" :label="t('common.loading')"/>
      <ActionButton v-else @click="run(load)">{{ t('common.retry') }}</ActionButton>
    </template>
    <form v-else-if="action" class="stack" :inert="busy" @submit.prevent="submit">
      <h4>{{ label }}</h4>
      <template v-if="secret">
        <p>{{ t('security.scan') }}</p>
        <img v-if="qr" class="qr" :src="qr" :alt="t('security.qr')"/>
        <code>{{ secret }}</code>
      </template>
      <Notice v-if="action === 'regenerate'" tone="warning">{{ t('security.invalidate') }}</Notice>
      <p v-else-if="action === 'begin' || action === 'email' && !email" class="help">{{ t('security.factorWarning') }}</p>
      <TextField v-if="action === 'confirm' || action === 'disable' || action === 'regenerate'" v-model="otp"
        :label="t('security.appCode')" autocomplete="one-time-code" required/>
      <VerificationField v-if="method" v-model="code" :ws="ws" :method="method"/>
      <ActionButton type="submit" :disabled="!ready" :variant="action === 'disable' || action === 'email' && email ? 'negative' : 'primary'">{{ label }}</ActionButton>
      <ActionButton @click="cancel">{{ t('common.cancel') }}</ActionButton>
    </form>
    <ActionButton v-else-if="requiredDone" :disabled="busy" @click="complete">{{ t('common.retry') }}</ActionButton>
    <template v-else>
      <p v-if="needsMethod" class="help">{{ t('security.requiredFactor') }}</p>
      <template v-if="rules.totp">
        <ActionButton v-if="!totp" :disabled="busy" @click="action = 'begin'">{{ t('security.connectApp') }}</ActionButton>
        <template v-else>
          <p v-if="state.remaining !== undefined">{{ t('security.remaining', { n: state.remaining }) }}</p>
          <ActionButton :disabled="busy" @click="action = 'regenerate'">{{ t('security.newCodes') }}</ActionButton>
          <ActionButton :disabled="busy || needsMethod && !email" @click="action = 'disable'">{{ t('security.removeApp') }}</ActionButton>
        </template>
      </template>
      <ActionButton v-if="rules.email" :disabled="busy || !!(email && needsMethod && !totp)" @click="action = 'email'">
        {{ email ? t('security.emailOff') : t('security.emailOn') }}
      </ActionButton>
    </template>
  </div>
</template>

<style scoped>
.qr { width: min(220px, 100%); height: auto; margin: auto; }
.codes { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(126px, 100%), 1fr)); gap: var(--space-8); }
code { user-select: text; overflow-wrap: anywhere; background: var(--fill); padding: var(--space-8); border-radius: var(--radius-control); }
</style>
