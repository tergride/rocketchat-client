<script setup lang="ts">
import { onMounted, onBeforeUnmount, watchEffect, computed, ref } from 'vue'
import { LoaderCircle, LockKeyhole, Plus, X } from '@lucide/vue'
import { app } from './app/store'
import AccountRail from './ui/AccountRail.vue'
import Welcome from './ui/Welcome.vue'
import Sidebar from './ui/Sidebar.vue'
import ChatArea from './ui/ChatArea.vue'
import Dialogs from './ui/Dialogs.vue'
import Avatar from './ui/Avatar.vue'
import { useAndroidBack } from './ui/androidBack'

const ws = computed(() => app.active)
useAndroidBack(() => app.ui.compact && app.ui.mobileRoom, 1, () => { app.ui.mobileRoom = false })
useAndroidBack(() => !!ws.value?.state.panel && (!app.ui.compact || app.ui.mobileRoom), 2, () => ws.value?.backPanel())
const locked = computed(() => app.selected?.status === 'locked' ? app.selected.identity : undefined)
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')
const dark = ref(systemTheme.matches)
const update = () => { dark.value = systemTheme.matches }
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
  systemTheme.addEventListener('change', update)
  document.addEventListener('keydown', keys)
  void app.init().catch(() => { app.ui.initializing = false; app.notice('Не удалось восстановить аккаунты на устройстве.') })
})
onBeforeUnmount(() => {
  systemTheme.removeEventListener('change', update)
  document.removeEventListener('keydown', keys)
})
</script>

<template>
  <div v-if="app.ui.initializing" class="empty start"><LoaderCircle class="spinner lg"/> Открываем приложение…</div>
  <div v-else-if="app.ui.signingOut" class="empty start"><LoaderCircle class="spinner lg"/> Завершаем сеанс…</div>
  <Welcome v-else-if="!app.accounts.length"/>
  <div v-else class="application">
    <AccountRail v-if="app.accounts.length > 1 && !app.ui.compact"/>
    <template v-if="ws">
      <Sidebar v-if="!app.ui.compact || !app.ui.mobileRoom" :key="'rooms-' + ws.key" :ws="ws" />
      <ChatArea v-if="!app.ui.compact || app.ui.mobileRoom" :key="'chat-' + ws.key" :ws="ws"/>
    </template>
    <div v-else-if="locked" class="empty">
      <Avatar :name="locked.user.name" :size="57"/>
      <h2>Войдите снова</h2>
      <p>{{ locked.server.name }} · @{{ locked.user.username }}</p>
      <p>Сессия недоступна. История и черновики откроются после входа в этот аккаунт.</p>
      <button class="btn primary" @click="app.dialog('login', locked.key)"><LockKeyhole/> Войти снова</button>
      <button v-if="app.accounts.length > 1" class="btn" @click="app.dialog('accounts')">Сменить аккаунт</button>
      <button class="link" @click="app.dialog('login')"><Plus class="sm"/> Добавить аккаунт</button>
      <button class="link danger" @click="app.dialog('logout', locked.key)">Выйти</button>
    </div>
    <Dialogs v-if="app.ui.dialog" :key="app.ui.dialog + app.ui.target"/>
  </div>
  <div v-if="app.ui.toast && !app.ui.dialog" class="toast" role="status">
    <span>{{ app.ui.toast }}</span><button aria-label="Скрыть уведомление" @click="app.ui.toast = ''"><X class="sm"/></button>
  </div>
</template>

<style>
.application,.start { width: 100%; height: 100%; }
.application { display: flex; padding-inline: env(safe-area-inset-left, 0) env(safe-area-inset-right, 0); }
.toast { z-index: 36; position: fixed; left: 50%; transform: translateX(-50%); bottom: calc(27px + var(--safe-bottom)); pointer-events: none; color: white; background: #222b40;
  box-shadow: var(--shadow); display: flex; align-items: center; gap: 18px; font-size: 13px; border-radius: 12px; padding: 12px 16px; max-width: min(94vw, 460px); width: max-content; }
.application + .toast { bottom: auto; top: calc(12px + var(--safe-top)); }
.toast button { opacity: .8; pointer-events: auto; }
</style>
