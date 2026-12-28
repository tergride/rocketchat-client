<script setup lang="ts">
import { t } from '@/i18n'
import { applyLanguage } from './i18n'
import LanguageSelect from './ui/features/settings/LanguageSelect.vue'
import { ActionButton, IconButton, Spinner } from '@/ui/components'
import { onMounted, onBeforeUnmount, watch, watchEffect, computed } from 'vue'
import { LockKeyhole, Plus, X } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import { useMediaQuery } from './ui/composables/useMediaQuery'
import { useAndroidBack } from './platform/androidBack'
import AccountRail from './ui/features/accounts/AccountRail.vue'
import Avatar from './ui/shared/Avatar.vue'
import ChatArea from './ui/features/rooms/ChatArea.vue'
import Dialogs from './ui/features/shell/Dialogs.vue'
import Sidebar from './ui/features/rooms/Sidebar.vue'
import Welcome from './ui/features/accounts/Welcome.vue'

const app = useClient()

const updateLanguage = () => applyLanguage(app.preferences.language)
watchEffect(updateLanguage)

const ws = computed(() => app.active)
useAndroidBack(() => app.ui.compact && app.ui.mobileRoom, 1, () => { app.ui.mobileRoom = false })
useAndroidBack(() => !!ws.value?.state.panel && (!app.ui.compact || app.ui.mobileRoom), 2, () => ws.value?.threads.backPanel())
const locked = computed(() => app.selected?.status === 'locked' ? app.selected.identity : undefined)
const dark = useMediaQuery('(prefers-color-scheme: dark)')
const compact = useMediaQuery('(max-width: 760px)')
watch(compact, (narrow, previous) => {
  if (narrow && previous === false && ws.value?.room) app.ui.mobileRoom = true
  app.ui.compact = narrow
}, { immediate: true })
watchEffect(() => {
  const preferred = app.preferences.theme
  document.documentElement.dataset.theme = preferred === 'system' ? dark.value ? 'dark' : 'light' : preferred
  const unread = [...app.sessions.values()].reduce((total, session) => total + session.unread, 0)
  document.title = (unread ? `(${unread}) ` : '') + (ws.value?.server.name ? ws.value.server.name + ' · ' : '') + 'Rocket.Chat Client'
})

function keys(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented || document.querySelector('dialog[open]')) return
  const current = ws.value
  if (event.key === 'Escape') {
    if (document.querySelector('[aria-haspopup][aria-expanded="true"]')) return
    if (current?.state.panel) current.threads.backPanel()
    else if (app.ui.compact) app.ui.mobileRoom = false
    return
  }
  if (!event.ctrlKey && !event.metaKey) return
  if (event.code === 'KeyK' && current) { event.preventDefault(); app.dialog('directory') }
  if (event.code === 'Comma' && app.accounts.length) { event.preventDefault(); app.settings() }
  if (event.code === 'KeyF' && current?.room && !current.room.encrypted) {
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
onMounted(() => {
  stopUpdates = app.updates.start()
  window.addEventListener('languagechange', updateLanguage)
  window.addEventListener('focus', updateLanguage)
  document.addEventListener('keydown', keys)
  void app.init().catch(() => { app.ui.initializing = false; app.notice('errors.restore') })
})
onBeforeUnmount(() => {
  stopUpdates?.()
  window.removeEventListener('languagechange', updateLanguage)
  window.removeEventListener('focus', updateLanguage)
  document.removeEventListener('keydown', keys)
})
</script>

<template>
  <div v-if="app.ui.initializing || app.ui.signingOut" class="empty start" role="status">
    <Spinner class="lg"/> {{ app.ui.initializing ? t('accounts.startup') : t('accounts.signingOut') }}
  </div>
  <Welcome v-else-if="!app.accounts.length"/>
  <div v-else class="application">
    <AccountRail v-if="app.accounts.length > 1 && !app.ui.compact"/>
    <template v-if="ws">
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
      <button class="link" @click="app.dialog('login')"><Plus class="sm"/> {{ t('common.addAccount') }}</button>
      <button class="link danger" @click="app.dialog('logout', locked.key)">{{ t('common.signOut') }}</button>
    </div>
    <Dialogs v-if="app.ui.dialog" :key="app.ui.dialog + app.ui.target"/>
  </div>
  <div v-if="app.ui.toast && !app.ui.dialog" class="toast" role="status">
    <span>{{ t(app.ui.toast) }}</span>
    <IconButton :label="t('accounts.dismiss')" @click="app.ui.toast = ''"><X class="sm"/></IconButton>
  </div>
</template>

<style>
.application,.start { width: 100%; height: 100%; }
.application { display: flex; padding-inline: env(safe-area-inset-left, 0) env(safe-area-inset-right, 0); }
.toast { z-index: 36; position: fixed; left: 50%; transform: translateX(-50%);
  bottom: calc(var(--space-24) + var(--safe-bottom)); pointer-events: none; color: var(--on-solid);
  background: var(--toast);
  box-shadow: var(--shadow); display: flex; align-items: center; gap: var(--space-16); font-size: var(--text-small);
  border-radius: var(--radius-surface); padding: var(--space-12) var(--space-16); max-width: min(94vw, 460px);
  width: max-content; }
.application + .toast { bottom: auto; top: calc(var(--space-12) + var(--safe-top)); }
.toast .icon { width: 24px; height: 24px; color: inherit; pointer-events: auto; }
.toast .icon:hover { background: var(--overlay-control); }
</style>
