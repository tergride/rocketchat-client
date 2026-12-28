<script setup lang="ts">
import { t } from '@/i18n'
import { CheckField, DialogFrame, FormActions, Notice, SelectField, TextField } from '@/ui/components'
import { computed, ref } from 'vue'
import { useClient } from '@/ui/composables/useClient'
import type { Presence } from '@/domain/model'
import { problem } from '@/domain/errors'
import { presenceLabel } from '@/ui/shared/format'
import Accounts from '../accounts/Accounts.vue'
import CreateRoom from '../rooms/CreateRoom.vue'
import Directory from '../rooms/Directory.vue'
import EncryptionPanel from '../settings/EncryptionPanel.vue'
import LoginForm from '../accounts/LoginForm.vue'
import Settings from '../settings/Settings.vue'

const app = useClient()

const ws = computed(() => app.active)
const kind = app.ui.dialog
const profile = app.target
const leaving = computed(() => profile && app.sessions.get(profile.identity.key))
const stored = ref<{ drafts: boolean; posts: boolean }>()
const checking = ref(false)
if (kind === 'logout' && profile && !leaving.value) {
  checking.value = true
  void app.db.pendingWork(profile.identity.key).then(value => { stored.value = value })
    .catch(() => undefined).finally(() => { checking.value = false })
}
const pending = computed(() => {
  const session = leaving.value
  if (!session) return stored.value
  if (session.demo) return { drafts: false, posts: false }
  return {
    drafts: [...session.state.drafts.values()].some(draft => !!draft.text.trim() || !!draft.replyTo),
    posts: !!session.state.queue.length,
  }
})
const titles = computed(() => ({
  '': '', login: app.target ? t('common.signInAgain') : t('common.addAccount'), settings: t('common.settings'), accounts: t('common.accounts'),
  invite: t('rooms.inviteTitle'), directory: t('rooms.newChat'), create: t('rooms.createChannel'),
  discussion: t('rooms.createDiscussion'), team: t('rooms.createTeam'), teamChannel: t('rooms.createTeamChannel'),
  status: t('accounts.status'), logout: t('accounts.logoutTitle'), shortcuts: t('common.shortcuts'), encryption: t('common.encryption'),
}))
const remove = ref(true)
const reset = ref(false)
const value = ref(kind === 'status' ? ws.value?.user.statusText ?? '' : '')
const status = ref<Presence>(ws.value?.user.status ?? 'online')
const saving = ref(false)
const error = ref('')
async function submit() {
  const current = ws.value
  saving.value = true
  try {
    if (kind === 'logout' && profile) await app.logout(profile.identity.key, remove.value, reset.value)
    if (current && kind === 'status') {
      await current.account.setStatus(status.value, value.value)
    }
    app.dialog('')
  } catch (e) { error.value = t(problem(e).key) }
  finally { saving.value = false }
}
</script>

<template>
  <DialogFrame :title="titles[kind]" :wide="kind === 'settings'" :sheet="kind === 'accounts'" @close="app.dialog('')">
    <LoginForm v-if="kind === 'login'" :initial="profile?.identity.server.url ?? ws?.server.url" :relogin="!!profile"/>
    <Accounts v-else-if="kind === 'accounts'"/>
    <Settings v-else-if="kind === 'settings'" :ws="ws"/>
    <EncryptionPanel v-else-if="kind === 'encryption' && ws?.encryption" :ws="ws" :keys="ws.encryption"/>
    <Directory v-else-if="ws && (kind === 'directory' || kind === 'invite')" :ws="ws" :invite="kind === 'invite'"/>
    <CreateRoom v-else-if="ws && (kind === 'create' || kind === 'team' || kind === 'discussion' || kind === 'teamChannel')" :ws="ws" :kind="kind"/>
    <form v-else class="stack" @submit.prevent="submit">
      <template v-if="kind === 'logout' && profile">
        <p>{{ profile.identity.user.name }} · {{ profile.identity.server.name }}</p>
        <p v-if="leaving?.demo" class="help">{{ t('accounts.demoLogout') }}</p>
        <template v-else>
          <CheckField v-model="remove">{{ t('accounts.removeData') }}</CheckField>
          <div v-if="checking" class="help" role="status">{{ t('accounts.checkingWork') }}</div>
          <Notice v-else-if="!pending && remove" tone="warning" role="alert">{{ t('accounts.uncheckedWork') }}</Notice>
          <Notice v-else-if="pending?.drafts || pending?.posts" :tone="remove ? 'warning' : undefined" role="status">
            <div v-if="pending.drafts">{{ remove ? t('accounts.deleteDrafts') : t('accounts.keepDrafts') }}</div>
            <div v-if="pending.posts">{{ remove ? t('accounts.deletePosts') : t('accounts.keepPosts') }}</div>
          </Notice>
          <CheckField v-model="reset">{{ t('accounts.reset') }}</CheckField>
          <p class="help">{{ t('accounts.retained') }}</p>
        </template>
      </template>
      <template v-if="kind === 'status'">
        <label class="field">{{ t('accounts.availability') }}
          <SelectField v-model="status"><option v-for="(label, key) of presenceLabel" :key="key" :value="key">{{ label }}</option></SelectField>
        </label>
        <TextField v-model="value" :label="t('accounts.statusText')" data-focus maxlength="120" :placeholder="t('accounts.statusHint')"/>
      </template>
      <Notice v-if="error" tone="error">{{ error }}</Notice>
      <FormActions submit :destructive="kind === 'logout'" :disabled="saving || checking" @cancel="app.dialog('')">
        {{ kind === 'logout' ? t('common.signOut') : t('common.save') }}
      </FormActions>
    </form>
  </DialogFrame>
</template>
