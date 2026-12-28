<script setup lang="ts">
import { onMounted, onBeforeUnmount, watchEffect, computed } from 'vue'
import { LockKeyhole, Plus, X } from '@lucide/vue'
import { app } from './app/store'
import { useMediaQuery } from './ui/media'
import { useAndroidBack } from './ui/androidBack'
import AccountRail from './ui/AccountRail.vue'
import ActionButton from './ui/ActionButton.vue'
import Avatar from './ui/Avatar.vue'
import ChatArea from './ui/ChatArea.vue'
import Dialogs from './ui/Dialogs.vue'
import IconButton from './ui/IconButton.vue'
import Sidebar from './ui/Sidebar.vue'
import Spinner from './ui/Spinner.vue'
import Welcome from './ui/Welcome.vue'

const ws = computed(() => app.active)
useAndroidBack(() => app.ui.compact && app.ui.mobileRoom, 1, () => { app.ui.mobileRoom = false })
useAndroidBack(() => !!ws.value?.state.panel && (!app.ui.compact || app.ui.mobileRoom), 2, () => ws.value?.backPanel())
const locked = computed(() => app.selected?.status === 'locked' ? app.selected.identity : undefined)
const dark = useMediaQuery('(prefers-color-scheme: dark)')
const compact = useMediaQuery('(max-width: 760px)')
watchEffect(() => { app.ui.compact = compact.value })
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
    if (current?.state.panel) current.backPanel()
    else if (app.ui.compact) app.ui.mobileRoom = false
    return
  }
  if (!event.ctrlKey && !event.metaKey) return
  if (event.code === 'KeyK' && current) { event.preventDefault(); app.dialog('directory') }
  if (event.code === 'Comma' && app.accounts.length) { event.preventDefault(); app.settings() }
  if (event.code === 'KeyF' && current?.room && !current.room.encrypted) {
    event.preventDefault()
    app.ui.mobileRoom = true
    current.closePanel()
    current.state.panel = 'search'
  }
  if (/^Digit[1-9]$/.test(event.code)) {
    const other = app.accounts[Number(event.code.at(-1)) - 1]
    if (other) { event.preventDefault(); app.select(other.identity.key) }
  }
}

onMounted(() => {
  document.addEventListener('keydown', keys)
  void app.init().catch(() => { app.ui.initializing = false; app.notice('Не удалось восстановить аккаунты на устройстве.') })
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', keys)
})
</script>

<template>
  <div v-if="app.ui.initializing || app.ui.signingOut" class="empty start" role="status">
    <Spinner class="lg"/> {{ app.ui.initializing ? 'Открываем приложение…' : 'Завершаем сеанс…' }}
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
      <h2>Войдите снова</h2>
      <p>{{ locked.server.name }} · @{{ locked.user.username }}</p>
      <p>Сессия недоступна. История и черновики откроются после входа в этот аккаунт.</p>
      <ActionButton variant="primary" @click="app.dialog('login', locked.key)"><LockKeyhole/> Войти снова</ActionButton>
      <ActionButton v-if="app.accounts.length > 1" @click="app.dialog('accounts')">Сменить аккаунт</ActionButton>
      <button class="link" @click="app.dialog('login')"><Plus class="sm"/> Добавить аккаунт</button>
      <button class="link danger" @click="app.dialog('logout', locked.key)">Выйти</button>
    </div>
    <Dialogs v-if="app.ui.dialog" :key="app.ui.dialog + app.ui.target"/>
  </div>
  <div v-if="app.ui.toast && !app.ui.dialog" class="toast" role="status">
    <span>{{ app.ui.toast }}</span>
    <IconButton label="Скрыть уведомление" @click="app.ui.toast = ''"><X class="sm"/></IconButton>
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
