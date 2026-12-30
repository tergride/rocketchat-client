<script setup lang="ts">
import { t } from '@/i18n'
import { CheckField, DialogFrame, FormActions, Notice } from '@/ui/components'
import { computed, defineAsyncComponent, ref } from 'vue'
import { useClient } from '@/ui/composables/useClient'
import { confirmHiding, hideAnswers } from '@/domain/chat-preferences'
import { problem } from '@/domain/errors'

const LoginForm = defineAsyncComponent(() => import('../accounts/LoginForm.vue'))
const AnnouncementsDialog = defineAsyncComponent(() => import('../integrations/AnnouncementsDialog.vue'))
const PhoneHistory = defineAsyncComponent(() => import('../integrations/PhoneHistory.vue'))
const SupportPane = defineAsyncComponent(() => import('../support/SupportPane.vue'))
const AdministrationPane = defineAsyncComponent(() => import('../admin/AdministrationPane.vue'))
const CalendarPane = defineAsyncComponent(() => import('../integrations/CalendarPane.vue'))
const PersonCard = defineAsyncComponent(() => import('../rooms/PersonCard.vue'))
const AccountProfile = defineAsyncComponent(() => import('../accounts/AccountProfile.vue'))
const Accounts = defineAsyncComponent(() => import('../accounts/Accounts.vue'))
const CreateRoom = defineAsyncComponent(() => import('../rooms/CreateRoom.vue'))
const Directory = defineAsyncComponent(() => import('../rooms/Directory.vue'))
const EncryptionPanel = defineAsyncComponent(() => import('../settings/EncryptionPanel.vue'))
const Settings = defineAsyncComponent(() => import('../settings/Settings.vue'))
const KeyboardShortcuts = defineAsyncComponent(() => import('../settings/KeyboardShortcuts.vue'))

const app = useClient()

const ws = computed(() => app.active)
const kind = app.ui.dialog
const profile = app.target
const leaving = computed(() => profile && app.sessions.get(profile.identity.key))
const stored = ref<{ drafts: boolean; posts: boolean }>()
const checking = ref(false)
const skipHide = ref(false)
const hidden = computed(() => kind === 'hideRoom' && ws.value?.key === app.ui.target ? ws.value.findRoom(app.ui.hideTarget) : undefined)
if (kind === 'logout' && profile && !leaving.value) {
  checking.value = true
  void app.db.pendingWork(profile.identity.key).then(value => { stored.value = value })
    .catch(() => undefined).finally(() => { checking.value = false })
}
const pending = computed(() => {
  const session = leaving.value
  if (!session) return stored.value
  return {
    drafts: [...session.state.drafts.values()].some(draft => !!draft.text.trim() || !!draft.replyTo || !!draft.quoteIds?.length),
    posts: !!session.state.queue.length,
  }
})
const titles = computed(() => ({
  hideRoom: hidden.value?.type === 'd' ? t('rooms.confirmHide') : t('rooms.confirmHideRoom'),
  '': '', login: app.target ? t('common.signInAgain') : t('common.addAccount'), settings: t('common.settings'), accounts: t('common.accounts'),
  phone: t('integrations.callHistory'),
  announcements: t('integrations.announcements'),
  support: t('support.title'),
  admin: t('admin.title'),
  calendar: t('integrations.calendar'),
  person: t('rooms.personCard'), invite: t('rooms.inviteTitle'), directory: t('rooms.newChat'), create: t('rooms.createChannel'),
  discussion: t('rooms.createDiscussion'), team: t('rooms.createTeam'), teamChannel: t('rooms.createTeamChannel'),
  profile: t('accounts.myProfile'), status: t('accounts.status'), logout: t('accounts.logoutTitle'), shortcuts: t('common.shortcuts'), readAll: t('rooms.markAll'), encryption: t('common.encryption'),
}))
const remove = ref(true)
const reset = ref(false)
const saving = ref(false)
const error = ref('')
async function submit() {
  if (saving.value) return
  saving.value = true
  try {
    if (kind === 'hideRoom') {
      const session = ws.value
      const target = hidden.value
      if (!session?.online || !target || target.type === 'l') return
      const remember = skipHide.value
      await session.rooms.hide(target)
      if (remember && session.online && confirmHiding(session.account.preferences)) {
        const list = hideAnswers(session.account.preferences, false, t('rooms.hideFromList'))
        await session.run(() => session.savePreferences({ dontAskAgainList: list }))
      }
      if (app.ui.dialog !== kind || app.ui.target !== session.key || app.ui.hideTarget !== target.id) return
    }
    if (kind === 'readAll' && ws.value && ws.value.key === app.ui.target) await ws.value.rooms.markAll([...app.ui.readTargets])
    if (kind === 'logout' && profile) await app.logout(profile.identity.key, remove.value, reset.value)
    app.dialog('')
  } catch (e) { error.value = t(problem(e).key) }
  finally { saving.value = false }
}
</script>

<template>
  <AnnouncementsDialog v-if="kind === 'announcements' && ws?.key === app.ui.target" :ws="ws"/>
  <DialogFrame v-else :title="titles[kind]" :wide="kind === 'settings' || kind === 'admin' || kind === 'support'" :sheet="kind === 'accounts'" @close="app.dialog('')">
    <LoginForm v-if="kind === 'login'" :initial="profile?.identity.server.url ?? ws?.server.url" :relogin="!!profile"/>
    <Accounts v-else-if="kind === 'accounts'"/>
    <template v-else-if="kind === 'person'">
      <PersonCard v-if="app.ui.person && ws?.key === app.ui.target && ws.room?.id === app.ui.person.rid"
        :ws="ws" :room="ws.room" :person="app.ui.person.user" :banned="app.ui.person.banned"/>
      <Notice v-else>{{ t('errors.denied') }}</Notice>
    </template>
    <AccountProfile v-else-if="ws && (kind === 'profile' || kind === 'status')" :ws="ws" :status-only="kind === 'status'"/>
    <div v-else-if="kind === 'phone' && ws?.key === app.ui.target && ws.client.phone" class="stack">
      <PhoneHistory :ws="ws" :api="ws.client.phone" :initial="app.ui.parentMessage"/>
    </div>
    <SupportPane v-else-if="kind === 'support' && ws?.key === app.ui.target" :ws="ws" :rid="app.ui.supportRoom"/>
    <AdministrationPane v-else-if="kind === 'admin' && ws?.key === app.ui.target" :ws="ws"/>
    <CalendarPane v-else-if="kind === 'calendar' && ws?.key === app.ui.target && ws.client.calendar" :ws="ws" :api="ws.client.calendar"/>
    <KeyboardShortcuts v-else-if="kind === 'shortcuts'"/>
    <Settings v-else-if="kind === 'settings'" :ws="ws"/>
    <EncryptionPanel v-else-if="kind === 'encryption' && ws?.encryption" :ws="ws" :keys="ws.encryption"/>
    <Directory v-else-if="ws && (kind === 'directory' || kind === 'invite')" :ws="ws" :invite="kind === 'invite'"/>
    <CreateRoom v-else-if="ws && (kind === 'create' || kind === 'team' || kind === 'discussion' || kind === 'teamChannel')" :ws="ws" :kind="kind"/>
    <form v-else class="stack" @submit.prevent="submit">
      <template v-if="kind === 'hideRoom'">
        <p v-if="hidden">{{ t('rooms.hideExplanation', { room: hidden.title }) }}</p>
        <Notice v-else>{{ t('errors.denied') }}</Notice>
        <CheckField v-if="hidden && ws?.client.savePreferences" v-model="skipHide" :disabled="saving">{{ t('rooms.skipConfirmation') }}</CheckField>
      </template>
      <p v-if="kind === 'readAll'">{{ t('rooms.readConfirm', { count: app.ui.readTargets.length, server: ws?.server.name ?? '' }) }}</p>
      <template v-if="kind === 'logout' && profile">
        <p>{{ profile.identity.user.name }} · {{ profile.identity.server.name }}</p>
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
      <Notice v-if="error" tone="error">{{ error }}</Notice>
      <FormActions submit :destructive="kind === 'logout'" :disabled="checking || kind === 'hideRoom' && (!hidden || !ws?.online)" :busy="saving" @cancel="app.dialog('')">
        {{ kind === 'hideRoom' ? t('rooms.hide') : kind === 'logout' ? t('common.signOut') : kind === 'readAll' ? t('rooms.markRead') : t('common.save') }}
      </FormActions>
    </form>
  </DialogFrame>
</template>
