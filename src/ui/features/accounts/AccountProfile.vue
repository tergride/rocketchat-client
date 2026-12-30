<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { profileChanges, type AvatarSelection, type AvatarSuggestion, type OwnProfile, type Verification } from '@/domain/profile'
import { problem } from '@/domain/errors'
import { useClient } from '@/ui/composables/useClient'
import { ActionButton, ChoiceGroup, FormActions, Notice, Spinner, TextField } from '@/ui/components'
import PasswordHints from './PasswordHints.vue'
import ProfileDetails from './ProfileDetails.vue'
import ProfileStatus from './ProfileStatus.vue'

const { ws, statusOnly } = defineProps<{ ws: Workspace; statusOnly: boolean }>()
const app = useClient()
const tab = ref<'details' | 'status' | 'password'>(statusOnly ? 'status' : 'details')
const original = ref<OwnProfile>()
const draft = ref<OwnProfile>()
const avatar = ref<AvatarSelection>()
const suggestions = shallowRef<AvatarSuggestion[]>([])
const duration = ref(0)
const date = ref('')
const savedDate = ref('')
const dateChanged = computed(() => duration.value === -1 ? date.value !== savedDate.value : !!duration.value || !!savedDate.value)
const status = ref<InstanceType<typeof ProfileStatus>>()
const password = ref('')
const repeat = ref('')
const method = ref<Verification['method']>()
const code = ref('')
const busy = ref(false)
const error = ref('')
const notice = ref('')
let closed = false
onUnmounted(() => { closed = true })

const patch = computed(() => original.value && draft.value && profileChanges(original.value, draft.value))
const fieldsChanged = computed(() => !!patch.value && (!!Object.keys(patch.value.data).length || !!patch.value.customFields))
const offsetChanged = computed(() => original.value?.can.utcOffset && draft.value?.utcOffset !== original.value.utcOffset)
const detailsChanged = computed(() => fieldsChanged.value || avatar.value !== undefined || offsetChanged.value)
const statusChanged = computed(() => original.value?.can.status && (dateChanged.value ||
  draft.value?.status !== original.value.status || draft.value?.message !== original.value.message))
const visibilityChanged = computed(() => original.value?.can.visibility &&
  JSON.stringify(draft.value?.hiddenFrom) !== JSON.stringify(original.value.hiddenFrom))
const presenceChanged = computed(() => statusChanged.value || visibilityChanged.value)
const sensitive = computed(() => tab.value === 'password' ? draft.value?.can.password :
  tab.value === 'details' && patch.value?.data.email !== undefined)
const changed = computed(() => tab.value === 'details' ? detailsChanged.value :
  tab.value === 'status' ? presenceChanged.value : draft.value?.can.password && !!password.value && !!repeat.value)

function clearSecrets() {
  code.value = password.value = repeat.value = ''
  method.value = undefined
}
watch(tab, () => {
  clearSecrets()
  notice.value = error.value = ''
})
watch(sensitive, () => {
  code.value = ''
  method.value = undefined
})
const factor = computed(() => method.value ?? (sensitive.value ? original.value?.factor : undefined))

async function run(job: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  notice.value = error.value = ''
  try { await job() }
  catch (e) {
    const failure = problem(e)
    if (failure.reason === '2fa' || failure.reason === 'bad-code') {
      method.value = failure.factor ?? factor.value ?? 'totp'
      code.value = ''
    }
    error.value = t(failure.reason === '2fa' ? 'errors.verification' :
      failure.key === 'errors.rejected' ? 'accounts.profileError' : failure.key)
  } finally { busy.value = false }
}

function load() {
  return run(async () => {
    const profile = statusOnly ? await ws.account.statusProfile() : await ws.account.profile.load()
    if (!statusOnly && profile.can.avatar && profile.linked) {
      void ws.account.profile.suggestions().then(items => { suggestions.value = items }).catch(() => undefined)
    }
    original.value = profile
    draft.value = structuredClone(profile)
    if (profile.expiresAt) {
      const end = new Date(profile.expiresAt)
      savedDate.value = date.value = new Date(end.getTime() - end.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
      duration.value = -1
    }
  })
}
onMounted(() => { if (ws.online) void load() })

function request(confirm: boolean) {
  return run(async () => {
    if (confirm && original.value) await ws.account.profile.confirmEmail(original.value.details.email)
    else await app.requestEmailCode(ws.server, ws.user.username)
    notice.value = t(confirm ? 'accounts.emailRequested' : 'common.emailSent')
  })
}

async function submit() {
  const before = original.value
  const next = draft.value
  if (!before || !next || !ws.online || !changed.value || (factor.value && !code.value)) return
  const verification = factor.value ? { method: factor.value, code: code.value } : undefined
  await run(async () => {
    if (tab.value === 'password') {
      if (password.value !== repeat.value) {
        error.value = t('accounts.passwordMismatch')
        return
      }
      await ws.account.profile.password(password.value, verification)
    } else if (tab.value === 'details') {
      if (fieldsChanged.value && patch.value) {
        await ws.account.updateProfile(patch.value, verification)
        if (before.details.email !== next.details.email) before.verified = false
        before.details = { ...next.details, phones: next.details.phones.map(item => ({ ...item })) }
        before.custom = next.custom.map(item => ({ ...item }))
        if (avatar.value !== undefined || offsetChanged.value) notice.value = t('accounts.partial')
      }
      if (before.can.avatar && avatar.value !== undefined) {
        await ws.account.changeAvatar(avatar.value)
        avatar.value = undefined
        if (offsetChanged.value) notice.value = t('accounts.partial')
      }
      if (offsetChanged.value && next.utcOffset !== undefined) {
        await ws.account.profile.saveOffset(next.utcOffset)
        before.utcOffset = next.utcOffset
        ws.account.invalidateStatus()
      }
    } else {
      if (statusChanged.value) {
        const expiresAt = !dateChanged.value && before.expiresAt
          ? new Date(before.expiresAt).toISOString() : status.value?.expiration()
        await ws.account.setStatus(next.status, before.can.message ? next.message : undefined, expiresAt)
        before.expiresAt = expiresAt ? Date.parse(expiresAt) : undefined
        savedDate.value = duration.value < 0 ? date.value : ''
        before.status = next.status
        before.message = next.message
        if (duration.value > 0) duration.value = 0
        if (visibilityChanged.value) notice.value = t('accounts.partial')
      }
      if (visibilityChanged.value) {
        await ws.account.profile.visibility(next.hiddenFrom)
        ws.account.invalidateStatus()
        before.hiddenFrom = [...next.hiddenFrom]
      }
    }
    clearSecrets()
    if (closed) return
    if (detailsChanged.value || presenceChanged.value) notice.value = t('accounts.updated')
    else {
      app.dialog('')
      app.notice('accounts.updated')
    }
  })
}
</script>

<template>
  <div v-if="!draft || !original" class="stack">
    <Spinner v-if="busy" :label="t('common.loading')"/>
    <template v-else>
      <Notice tone="error" role="alert">{{ error || t('accounts.unavailable') }}</Notice>
      <ActionButton :disabled="!ws.online" @click="load">{{ t('common.retry') }}</ActionButton>
    </template>
  </div>
  <form v-else class="stack profile-editor" :inert="busy" @submit.prevent="submit">
    <ChoiceGroup v-if="!statusOnly" v-model="tab" :label="t('accounts.myProfile')" :options="[
      { id: 'details', label: t('accounts.details') }, { id: 'status', label: t('accounts.status') },
      { id: 'password', label: t('accounts.password') },
    ]"/>
    <ProfileDetails v-if="tab === 'details'" v-model:avatar="avatar" @offset="draft.utcOffset = $event" :ws="ws" :original="original" :draft="draft"
      :suggestions="suggestions" @confirm="request(true)"/>
    <ProfileStatus v-else-if="tab === 'status'" ref="status" :text-only="statusOnly" v-model:duration="duration" v-model:date="date" v-model:draft="draft"/>
    <template v-else>
      <p v-if="!draft.can.password" class="help">{{ t('accounts.lockedField') }}</p>
      <TextField v-model="password" :label="t('accounts.newPassword')" autocomplete="new-password" type="password"
        :disabled="!draft.can.password" maxlength="256" required/>
      <PasswordHints v-if="draft.can.password" :rules="ws.server.accountRules?.password" :value="password"/>
      <TextField v-model="repeat" :label="t('accounts.repeatPassword')" autocomplete="new-password" type="password"
        :disabled="!draft.can.password" maxlength="256" required/>
    </template>
    <template v-if="factor">
      <TextField v-if="factor === 'password'" v-model="code" :label="t('security.accountPassword')" type="password" autocomplete="current-password" required/>
      <TextField v-else v-model="code" :label="factor === 'email' ? t('security.emailCode') : t('security.appCode')" autocomplete="one-time-code" required/>
      <ActionButton v-if="factor === 'email'" variant="link" @click="request(false)">{{ t('security.requestEmail') }}</ActionButton>
    </template>
    <Notice v-if="notice" role="status">{{ notice }}</Notice>
    <Notice v-if="error || !ws.online" tone="error" role="alert">{{ error || t('accounts.unavailable') }}</Notice>
    <FormActions class="profile-actions" submit :busy="busy" :disabled="!changed || !ws.online || (!!factor && !code)" @cancel="app.dialog('')">
      {{ tab === 'password' ? t('security.changePassword') : t('common.save') }}
    </FormActions>
  </form>
</template>

<style scoped>
.profile-editor :deep(:is(input, textarea, button)) { scroll-margin-block-end: calc(var(--control-md) + var(--dialog-gutter) + var(--space-16)); }
.profile-actions { position: sticky; bottom: calc(-1 * var(--dialog-gutter)); padding-block: var(--space-12) var(--dialog-gutter);
  margin-bottom: calc(-1 * var(--dialog-gutter)); border-top: var(--border-line); background: var(--canvas); }
</style>
