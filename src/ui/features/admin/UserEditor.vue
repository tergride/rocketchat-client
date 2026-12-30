<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { AdminUser, Administration, UserFields } from '@/domain/admin/console'
import type { CustomField } from '@/domain/profile'
import { useClient } from '@/ui/composables/useClient'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import CustomFields from '../accounts/CustomFields.vue'
import { CheckField, FormActions, Notice, TextArea, TextField } from '@/ui/components'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import VerificationField from '@/ui/shared/VerificationField.vue'
import { useChallenge } from '@/ui/composables/useChallenge'
import PasswordHints from '../accounts/PasswordHints.vue'

const { ws, api, user, mail } = defineProps<{
  ws: Workspace; api: Administration; user?: AdminUser; mail?: 'ready' | 'off' | 'unknown'
}>()
const emit = defineEmits<{ cancel: []; saved: [] }>()
const { code, method, busy, error, ready, run, clear } = useChallenge(ws)
const info = computed(() => ws.management.allowed(user ? 'edit-other-user-info' : 'create-user'))
const credentials = computed(() => ws.management.allowed(user ? 'edit-other-user-password' : 'create-user'))
const app = useClient()
const custom = ref<CustomField[]>([])
const fields = useWorkspaceTask(ws)
onMounted(() => {
  if (!info.value || user && !ws.management.allowed('view-full-other-user-info')) return
  void fields.run(async () => {
    const definitions = await app.access(ws.server).fields()
    if (fields.current()) custom.value = definitions.map(field => ({
      ...field, value: user ? user.customFields?.[field.name] ?? '' : field.value,
    }))
  })
})
const form = reactive({
  bio: user?.bio ?? '', nickname: user?.nickname ?? '',
  username: user?.username ?? '', name: user?.name ?? '', email: user?.email ?? '',
  password: '', repeat: '', required: user?.required ?? true, verified: user?.verified ?? false,
  join: true, mail: false, temporary: false,
})
const welcomeEnabled = computed(() => mail === 'ready' && ws.management.allowed('send-mail'))
const canSendPassword = computed(() => credentials.value && welcomeEnabled.value &&
  (!user || !!user.email || info.value && ws.management.allowed('view-full-other-user-info')))
const confirming = ref(false)
watch(canSendPassword, allowed => {
  if (!allowed) form.temporary = false
})
watch(() => form.temporary, () => {
  confirming.value = false
  form.password = form.repeat = ''
  clear()
})
const changes = computed(() => {
  const values: UserFields = {}
  if (info.value) {
    for (const key of ['username', 'name', 'email'] as const) {
      if (form[key].trim() !== user?.[key]) values[key] = form[key].trim()
    }
    for (const key of ['bio', 'nickname'] as const) {
      if (form[key].trim() !== (user?.[key] ?? '')) values[key] = form[key].trim()
    }
    const updated = custom.value.filter(field => !field.disabled && field.value !== (user?.customFields?.[field.name] ?? ''))
    if (updated.length) {
      values.customFields = Object.fromEntries(custom.value.filter(field => !field.disabled).map(field => [field.name, field.value]))
    }
    if (!user || values.email || user.verified !== form.verified) values.verified = form.verified
    if (!user) {
      values.joinDefaultChannels = form.join
      values.sendWelcomeEmail = welcomeEnabled.value && form.mail
    }
  }
  if (form.temporary && canSendPassword.value) {
    values.temporaryPassword = { recipient: form.email.trim(), previousEmail: user?.email }
  } else if (credentials.value) {
    if (form.password) values.password = form.password
    if (user?.required !== form.required) values.requirePasswordChange = form.required
  }
  return values
})
const valid = computed(() => !fields.busy.value && (!fields.error.value || !!user) && ws.online && !user?.federated && !!Object.keys(changes.value).length &&
  (user || !!(form.username.trim() && form.name.trim() && form.email.trim() && (form.password || form.temporary))) &&
  (!form.temporary || !!changes.value.temporaryPassword?.recipient) &&
  (!credentials.value || form.repeat === form.password))

function save() {
  if (!valid.value) return
  if (changes.value.temporaryPassword) {
    confirming.value = true
    return
  }
  const fields = changes.value
  void run(async proof => {
    await api.saveUser(user?.id ?? '', fields, proof)
    form.password = form.repeat = ''
    if (!ws.closedSession) emit('saved')
  })
}
</script>

<template>
  <ConfirmOperation v-if="confirming && valid && changes.temporaryPassword" :ws="ws" type-name
    :title="t('admin.temporaryPassword')" :target="changes.temporaryPassword.recipient" :description="t('admin.temporaryPasswordHint')"
    :execute="proof => api.saveUser(user?.id ?? '', changes, proof)" @cancel="confirming = false" @done="emit('saved')"/>
  <form v-else class="stack" @submit.prevent="save">
    <h4>{{ user ? t('admin.editUser', { user: user.username }) : t('admin.addUser') }}</h4>
    <div class="split">
      <TextField v-model="form.username" :label="t('admin.username')" :disabled="busy || !info" autocomplete="off" required/>
      <TextField v-model="form.name" :label="t('accounts.displayName')" :disabled="busy || !info" autocomplete="off" required/>
    </div>
    <template v-if="!user || user.email || ws.management.allowed('view-full-other-user-info')">
      <TextField v-model="form.email" @update:model-value="form.verified = false" type="email" :label="t('accounts.email')"
        :disabled="busy || !info" :required="!user || !!user.email || form.temporary" autocomplete="off"/>
      <CheckField v-model="form.verified" :disabled="busy || !info || !form.email.trim()">{{ t('admin.verified') }}</CheckField>
    </template>
    <template v-if="info">
      <TextField v-model="form.nickname" :label="t('accounts.nickname')" :disabled="busy" maxlength="120"/>
      <label class="field">{{ t('accounts.bio') }}
        <TextArea v-model="form.bio" :label="t('accounts.bio')" :rows="3" maxlength="260" :disabled="busy"/>
      </label>
      <Notice v-if="fields.error.value" tone="error">{{ fields.error.value }}</Notice>
      <CustomFields :fields="custom"/>
    </template>
    <template v-if="credentials">
      <template v-if="ws.management.allowed('send-mail')">
        <CheckField v-model="form.temporary" :disabled="busy || !canSendPassword">{{ t('admin.temporaryPassword') }}</CheckField>
        <p v-if="user && mail && !welcomeEnabled" class="help">{{ mail === 'unknown' ? t('admin.mailUnknown') : t('admin.mailOff') }}</p>
      </template>
      <p v-if="form.temporary" class="help">{{ t('admin.passwordByMail') }}</p>
      <template v-else>
        <div class="split">
          <TextField v-model="form.password" :label="t('accounts.newPassword')" type="password" :disabled="busy" :required="!user" autocomplete="new-password"/>
          <TextField v-model="form.repeat" :label="t('accounts.repeatPassword')" type="password" :disabled="busy" :required="!user || !!form.password" autocomplete="new-password"/>
        </div>
        <PasswordHints v-if="form.password" :rules="ws.server.accountRules?.password" :value="form.password"/>
        <Notice v-if="form.repeat && form.repeat !== form.password" tone="warning">{{ t('accounts.passwordMismatch') }}</Notice>
        <CheckField v-model="form.required" :disabled="busy">{{ t('admin.forceChange') }}</CheckField>
      </template>
    </template>
    <template v-if="!user">
      <CheckField v-model="form.join" :disabled="busy">{{ t('admin.defaultChannels') }}</CheckField>
      <template v-if="ws.management.allowed('send-mail')">
        <CheckField v-model="form.mail" :disabled="busy || !welcomeEnabled">{{ t('admin.welcome') }}</CheckField>
        <p v-if="mail && !welcomeEnabled" class="help">{{ mail === 'unknown' ? t('admin.mailUnknown') : t('admin.mailOff') }}</p>
        <Notice v-if="welcomeEnabled && form.mail" tone="warning">{{ t('admin.welcomePassword') }}</Notice>
      </template>
    </template>
    <VerificationField v-if="method" :ws="ws" :method="method" v-model="code"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <FormActions :disabled="!valid || !ready" :busy="busy" submit @cancel="emit('cancel')">{{ t('common.save') }}</FormActions>
  </form>
</template>
