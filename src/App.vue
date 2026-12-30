<script setup lang="ts">
import { t } from '@/i18n'
import { clockFormat } from './ui/shared/format'
import { applyLanguage } from './i18n'
import LanguageSelect from './ui/features/settings/LanguageSelect.vue'
import { ActionButton, DialogFrame, Spinner, ToastNotice, UiProvider } from '@/ui/components'
import { onMounted, onBeforeUnmount, watch, watchEffect, computed, defineAsyncComponent } from 'vue'
import { LockKeyhole, Plus } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import { useMediaQuery } from './ui/composables/useMediaQuery'
import { useAndroidBack } from './platform/androidBack'
import AccountRail from './ui/features/accounts/AccountRail.vue'
import Avatar from './ui/shared/Avatar.vue'
import ChatArea from './ui/features/rooms/ChatArea.vue'
import Dialogs from './ui/features/shell/Dialogs.vue'
import Sidebar from './ui/features/rooms/Sidebar.vue'

const AccessGate = defineAsyncComponent(() => import('./ui/features/accounts/AccessGate.vue'))
const JoinInvitation = defineAsyncComponent(() => import('./ui/features/accounts/JoinInvitation.vue'))
const Welcome = defineAsyncComponent(() => import('./ui/features/accounts/Welcome.vue'))
const app = useClient()

const updateLanguage = () => applyLanguage(app.preferences.language)
watchEffect(updateLanguage)

const ws = computed(() => app.active)
useAndroidBack(() => app.ui.compact && app.ui.mobileRoom, 1, () => { app.ui.mobileRoom = false })
useAndroidBack(() => !!ws.value?.state.panel && (!app.ui.compact || app.ui.mobileRoom), 2, () => ws.value?.threads.backPanel())
const locked = computed(() => app.selected?.status === 'locked' ? app.selected.identity : undefined)
const dark = useMediaQuery('(prefers-color-scheme: dark)')
const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const compact = useMediaQuery('(max-width: 760px)')
watch(compact, (narrow, previous) => {
  if (narrow && previous === false && ws.value?.room) app.ui.mobileRoom = true
  app.ui.compact = narrow
}, { immediate: true })
watchEffect(() => {
  clockFormat.value = app.preferences.clock
  document.documentElement.style.setProperty('--font-scale', String(app.preferences.scale / 100))
  const preferred = app.preferences.theme
  document.documentElement.dataset.theme = preferred === 'system' ? dark.value ? 'dark' : 'light' : preferred
  const motion = app.preferences.motion
  document.documentElement.dataset.motion = motion === 'system' ? reducedMotion.value ? 'reduce' : 'full' : motion
  const unread = app.unread
  document.title = (unread ? `(${unread}) ` : '') + (ws.value?.server.name ? ws.value.server.name + ' · ' : '') + 'Rocket.Chat Client'
})

let reloading = false
async function reloadApp() {
  if (reloading || app.ui.initializing || app.ui.signingOut) return
  reloading = true
  try {
    // The registry write is serialized behind pending draft and queue writes.
    await app.persist()
    window.location.reload()
  } catch {
    reloading = false
    app.notice('errors.saveAccounts')
  }
}

function skipToChat() {
  document.getElementById('chat-content')?.focus({ preventScroll: true })
}

function keys(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented) return
  if (event.key === 'F5' || (event.ctrlKey || event.metaKey) && event.code === 'KeyR') {
    event.preventDefault()
    if (event.repeat) return
    if (event.shiftKey && event.code === 'KeyR') void reloadApp()
    else if (!ws.value?.identity.required) ws.value?.refreshActive()
    return
  }
  if (document.fullscreenElement || document.querySelector('dialog[open]')) return
  const current = ws.value
  if (current?.state.checkingAccess || current?.identity.required) return
  if (event.shiftKey && (event.key === '?' || event.code === 'Slash') && current && !event.ctrlKey && !event.metaKey && !event.altKey) {
    if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input,textarea,select'))) return
    event.preventDefault()
    app.dialog('shortcuts')
    return
  }
  if (event.key === 'Escape') {
    if (document.querySelector('[aria-haspopup][aria-expanded="true"]')) return
    if ((event.shiftKey || event.ctrlKey) && current) {
      event.preventDefault()
      app.confirmRead(current.state.rooms)
      return
    }
    if (current?.state.panel) current.threads.backPanel()
    else if (app.ui.compact) app.ui.mobileRoom = false
    return
  }
  if (!event.ctrlKey && !event.metaKey) return
  if (event.code === 'Comma' && current) { event.preventDefault(); app.settings() }
  if ((event.code === 'KeyK' || event.code === 'KeyP') && current) { event.preventDefault(); app.dialog('directory') }
  if (event.code === 'KeyF' && current?.room) {
    event.preventDefault()
    app.ui.mobileRoom = true
    current.threads.closePanel()
    current.state.panel = 'search'
  }
  if (/^Digit[1-9]$/.test(event.code)) {
    const other = app.accounts[Number(event.code.at(-1)) - 1]
    if (other) { event.preventDefault(); app.select(other.identity.key) }
  }
}

let stopUpdates: (() => void) | undefined
function activity() {
  for (const session of app.sessions.values()) session.idle.activity()
}

const activityEvents = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'focus'] as const
onMounted(() => {
  for (const event of activityEvents) window.addEventListener(event, activity, { capture: true, passive: true })
  stopUpdates = app.updates.start()
  window.addEventListener('languagechange', updateLanguage)
  window.addEventListener('focus', updateLanguage)
  document.addEventListener('keydown', keys)
  void app.init().catch(() => { app.ui.initializing = false; app.notice('errors.restore') })
})
onBeforeUnmount(() => {
  for (const event of activityEvents) window.removeEventListener(event, activity, true)
  stopUpdates?.()
  window.removeEventListener('languagechange', updateLanguage)
  window.removeEventListener('focus', updateLanguage)
  document.removeEventListener('keydown', keys)
})
</script>

<template>
  <UiProvider>
    <div v-if="app.ui.initializing || app.ui.signingOut" class="empty start" role="status">
      <Spinner class="lg"/> {{ app.ui.initializing ? t('accounts.startup') : t('accounts.signingOut') }}
    </div>
    <Welcome v-else-if="!app.accounts.length"/>
    <div v-else class="application">
      <ActionButton v-if="ws?.room && !ws.state.checkingAccess && !ws.identity.required && (!app.ui.compact || app.ui.mobileRoom)"
        class="skip-chat" variant="primary" @click="skipToChat">{{ t('rooms.skip') }}</ActionButton>
      <AccountRail v-if="app.accounts.length > 1 && !app.ui.compact"/>
      <div v-if="ws?.state.checkingAccess" class="empty" role="status"><Spinner :label="t('common.loading')"/></div>
      <AccessGate v-else-if="ws?.identity.required" :key="ws.key + ws.identity.required" :ws="ws" :step="ws.identity.required"/>
      <template v-else-if="ws">
        <Sidebar v-if="!app.ui.compact || !app.ui.mobileRoom" :key="'rooms-' + ws.key" :ws="ws" />
        <ChatArea v-if="!app.ui.compact || app.ui.mobileRoom" :key="'chat-' + ws.key" :ws="ws"/>
      </template>
      <div v-else-if="locked" class="empty">
        <Avatar :name="locked.user.name" size="large"/>
        <LanguageSelect/>
        <h2>{{ t('common.reauthenticate') }}</h2>
        <p>{{ locked.server.name }} · @{{ locked.user.username }}</p>
        <p>{{ t('accounts.expired') }}</p>
        <ActionButton variant="primary" @click="app.dialog('login', locked.key)"><LockKeyhole/> {{ t('common.signInAgain') }}</ActionButton>
        <ActionButton v-if="app.accounts.length > 1" @click="app.dialog('accounts')">{{ t('common.switchAccount') }}</ActionButton>
        <ActionButton variant="link" @click="app.dialog('login')"><Plus class="sm"/> {{ t('common.addAccount') }}</ActionButton>
        <ActionButton variant="link" class="danger" @click="app.dialog('logout', locked.key)">{{ t('common.signOut') }}</ActionButton>
      </div>
      <Dialogs v-if="app.ui.dialog" :key="app.ui.dialog + app.ui.target"/>
      <DialogFrame v-else-if="ws && !ws.identity.required && !ws.state.checkingAccess && app.ui.invite?.key === ws.key"
        :title="t('accounts.joinByInvite')" @close="app.ui.invite = undefined">
        <JoinInvitation :ws="ws" :token="app.ui.invite.token" @cancel="app.ui.invite = undefined"/>
      </DialogFrame>
    </div>
    <ToastNotice v-if="app.ui.toast && !app.ui.dialog" :key="app.ui.toast" :top="!!app.accounts.length"
      :text="t(app.ui.toast)" @dismiss="app.ui.toast = ''"/>
  </UiProvider>
</template>

<style>
.empty { --field-width: auto; }
.skip-chat { position: fixed; inset-block-start: var(--space-8); inset-inline-start: var(--space-8); z-index: var(--layer-popover); }
.skip-chat:not(:focus) { clip-path: inset(50%); width: 1px; overflow: hidden; white-space: nowrap; pointer-events: none; }
.application,.start { width: 100%; height: 100%; }
.application { display: flex; padding-inline: env(safe-area-inset-left, 0) env(safe-area-inset-right, 0); }
</style>
