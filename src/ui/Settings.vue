<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Bell, HardDrive, Inbox, SlidersHorizontal, UserRound } from '@lucide/vue'
import { isTauri } from '@tauri-apps/api/core'
import type { ThreadPreference } from '../domain/model'
import { android, mediaNames, mediaTypes, network, sizeLabel, type Network } from '../domain/settings'
import { problem } from '../rocket/errors'
import { app, type SettingsTab } from '../app/store'
import { clearNotifications, notificationPermission, testNotification } from '../app/notifications'
import { deviceStatus } from '../app/device'
import type { Workspace } from '../app/workspace'
import Accounts from './Accounts.vue'
import QueueItem from './QueueItem.vue'
import StorageView from './StorageView.vue'

const props = defineProps<{ ws?: Workspace }>()
const tabs = [
  { id: 'general', label: 'Основные', icon: SlidersHorizontal },
  { id: 'notifications', label: 'Уведомления', icon: Bell },
  { id: 'storage', label: 'Память', icon: HardDrive },
  { id: 'queue', label: 'Исходящие', icon: Inbox },
  { id: 'accounts', label: 'Аккаунты', icon: UserRound },
] as const
const tab = computed(() => app.ui.tab)
const prefs = app.preferences
const section = ref<HTMLElement>()
const saving = ref(false)
const warning = ref('')
const net = ref<Network>(network())
if (android) void deviceStatus().then(status => { net.value = status.network })
const labels: Record<Network, string> = { desktop: 'Компьютер', wifi: 'Wi-Fi', cellular: 'Мобильная сеть', roaming: 'Роуминг' }
const preference = ref(props.ws?.identity.preference)
const pending = computed(() => [...app.sessions.values()].filter(s => s.state.queue.length))
const permission = ref<boolean>()
const gateway = ref('')
const checked = ref(false)
const checking = ref(false)
const keys = [
  ['Ctrl K', 'Найти людей и каналы'], ['Ctrl F', 'Искать в комнате'], ['Ctrl ,', 'Открыть настройки'],
  ['Ctrl 1…9', 'Выбрать аккаунт'], ['Ctrl Enter', 'Отправить сообщение'], ['Shift Enter', 'Новая строка'],
  ['↑', 'Изменить последнее сообщение'], ['Esc', 'Закрыть панель'],
]

function changeTab(value: SettingsTab) {
  app.ui.tab = value
  warning.value = ''
  if (section.value) section.value.scrollTop = 0
}
async function setPreference() {
  const ws = props.ws
  if (!ws || !preference.value) return
  const requested: ThreadPreference = preference.value
  saving.value = true
  warning.value = ''
  try {
    await ws.client.setPreference(requested)
    ws.identity.preference = requested
  } catch (e) {
    warning.value = problem(e).message
    preference.value = ws.identity.preference
    ws.error(e, true)
  } finally { saving.value = false }
}
async function check(request = false) {
  const ws = props.ws
  if (!ws || ws.demo || !isTauri() || checking.value) return
  checking.value = true
  checked.value = false
  warning.value = ''
  try {
    permission.value = await notificationPermission(request)
    if (request && permission.value) {
      await testNotification(ws)
      checked.value = true
    }
  } catch { warning.value = 'Не удалось показать уведомление. Проверьте разрешения устройства.' }
  finally { checking.value = false }
  if (!android) return
  gateway.value = 'Проверяем настройки сервера…'
  const info = ws.online ? await ws.client.pushInfo?.().catch(() => undefined) : undefined
  if (props.ws !== ws) return
  gateway.value = !info ? 'Состояние шлюза неизвестно.' : !info.enabled ? 'Шлюз отключён.'
    : info.standard ? 'Включён шлюз официального клиента.' : 'Сервер использует собственный шлюз.'
}
watch([tab, () => props.ws?.key], ([value]) => { if (value === 'notifications') void check() }, { immediate: true })
watch(() => props.ws?.settings.notifications, enabled => {
  if (enabled === false && props.ws) void clearNotifications(props.ws.key).catch(() => undefined)
})
</script>

<template>
  <div class="settings">
    <nav aria-label="Разделы настроек">
      <button v-for="item of tabs" :key="item.id" :aria-pressed="tab === item.id" @click="changeTab(item.id)">
        <component :is="item.icon"/> {{ item.label }}
      </button>
    </nav>
    <div ref="section" class="details scroll">
      <div v-if="app.ui.toast || warning" role="status" class="note feedback">{{ warning || app.ui.toast }}</div>
      <template v-if="tab === 'general'">
        <h3>Оформление</h3>
        <label class="setting">Тема
          <select v-model="prefs.theme" aria-label="Тема">
            <option value="system">Как в системе</option><option value="light">Светлая</option><option value="dark">Тёмная</option>
          </select>
        </label>
        <label class="setting">Компактная лента<input v-model="prefs.dense" type="checkbox"/></label>
        <label class="setting">Превью личных сообщений<input v-model="prefs.showPreviews" type="checkbox"/></label>
        <template v-if="app.ui.trayAvailable">
          <label class="setting">При закрытии сворачивать в трей<input v-model="prefs.closeToTray" type="checkbox"/></label>
          <p v-if="prefs.closeToTray" class="help">Откройте окно повторным запуском приложения или через системный значок. Для выхода выберите «Завершить работу» в меню значка.</p>
        </template>
        <h3>Сообщения</h3>
        <label class="setting">Отправлять по Enter<input v-model="prefs.enterToSend" type="checkbox"/></label>
        <label v-if="ws" class="setting">Показывать, когда я печатаю<input v-model="ws.settings.sendTyping" type="checkbox"/></label>
        <div v-if="ws?.client.encryption && (ws.server.encryption?.enabled || ws.state.rooms.some(r => r.encrypted))" class="setting">
          Сквозное шифрование <button class="btn small" @click="app.dialog('encryption')">Управление ключами</button>
        </div>
        <label v-if="ws?.server.threads" class="setting">Ответы из треда в комнате
          <select v-model="preference" :disabled="saving || !ws.online" @change="setPreference">
            <option value="default">Первый ответ</option><option value="always">Всегда</option><option value="never">Никогда</option>
          </select>
        </label>
        <p v-if="ws" class="help">Параметр ответов сохраняется на сервере для @{{ ws.user.username }}.</p>
        <h3>Автозагрузка</h3>
        <label v-if="android" class="setting">Тип сети
          <select v-model="net"><option v-for="key in (['wifi','cellular','roaming'] as const)" :key="key" :value="key">{{ labels[key] }}</option></select>
        </label>
        <label v-for="kind in mediaTypes" :key="kind" class="setting">
          {{ mediaNames[kind] }}
          <select v-model="prefs.loading[net][kind]">
            <option :value="0">Вручную</option>
            <option v-for="value of [1, 5, 10, 25, 50, 100]" :key="value" :value="value">До {{ value }} МБ</option>
            <option :value="-1">Всегда</option>
          </select>
        </label>
        <section class="desktop">
          <h3>Сочетания клавиш</h3>
          <div v-for="[key, label] in keys" :key="key" class="setting">{{ label }} <kbd>{{ key }}</kbd></div>
        </section>
      </template>
      <template v-else-if="tab === 'notifications'">
        <template v-if="ws">
          <h3>{{ ws.server.name }} · @{{ ws.user.username }}</h3>
          <label class="setting">Уведомления этого аккаунта<input v-model="ws.settings.notifications" type="checkbox"/></label>
          <label class="setting">Звук<input v-model="ws.settings.sound" type="checkbox"/></label>
          <label class="setting">Содержимое
            <select v-model="ws.settings.mode">
              <option value="full">Полный режим</option><option value="sender">Только отправитель</option><option value="private">Приватный</option>
            </select>
          </label>
          <label class="setting">На экране блокировки
            <select v-model="ws.settings.locked">
              <option value="same">Как обычно</option><option value="sender">Только отправитель</option><option value="private">Приватный</option>
              <option value="hidden">Скрытый</option>
            </select>
          </label>
          <p v-if="!android" class="help">Если система не сообщает о блокировке, ограничение действует и для фонового окна.</p>
          <div v-if="ws.demo || !isTauri()" class="note">Системные уведомления доступны в приложении с подключённым сервером.</div>
          <template v-else>
            <h3>Доставка</h3>
            <p v-if="permission === false" class="note warning">Уведомления не разрешены. Дайте приложению разрешение при проверке или в настройках устройства.</p>
            <p v-else class="note">{{ !ws.settings.notifications ? 'Для этого аккаунта уведомления выключены.' :
              ws.state.connection === 'live' ? 'Активное подключение к серверу. Уведомления поступают в реальном времени.' :
              'Нет соединения для уведомлений. После восстановления связи клиент обновит историю.' }}</p>
            <label v-if="android" class="setting">Поддерживать связь в фоне
              <input v-model="ws.settings.background" type="checkbox" :disabled="!permission || !ws.settings.notifications"/>
            </label>
            <p v-if="android" class="help">Фоновое подключение расходует заряд и показывает постоянное уведомление. Если Android остановит приложение, доставка прервётся.</p>
            <p v-if="android" class="help">{{ gateway }} В этой сборке push через FCM и UnifiedPush не настроен.</p>
            <button type="button" class="btn" :disabled="checking" @click="check(true)">Проверить уведомления</button>
            <p v-if="checked" class="help" role="status">Тест передан системе. Он проверяет только это устройство. Для проверки сервера попросите кого-нибудь прислать личное сообщение.</p>
          </template>
        </template>
        <p v-else class="help">Войдите, чтобы настроить уведомления.</p>
      </template>
      <StorageView v-else-if="tab === 'storage'"/>
      <template v-else-if="tab === 'queue'">
        <h3>Очередь сообщений</h3>
        <p class="help">{{ sizeLabel(app.ui.usage.reduce((n, item) => n + item.outbox, 0)) }} во временных копиях вложений</p>
        <p v-if="!pending.length" class="note">У активных аккаунтов нет неотправленных сообщений.</p>
        <div v-for="account in pending" :key="account.key">
          <h4>{{ account.server.name }} · @{{ account.user.username }}</h4>
          <QueueItem v-for="post of account.state.queue" :key="post.id" :ws="account" :post="post" compact/>
        </div>
      </template>
      <Accounts v-else/>
    </div>
  </div>
</template>

<style>
.settings { display: flex; height: min(660px, calc(87dvh - 74px)); min-height: 0; overflow: hidden; border-radius: 0 0 18px 18px; }
.settings nav { padding: 14px 10px; background: var(--sidebar); flex: 0 0 196px; border-right: 1px solid var(--line); }
.settings nav button { display: flex; justify-content: flex-start; font-size: 13px; font-weight: 525; color: var(--secondary); width: 100%; padding: 12px; margin-bottom: 4px; gap: 10px; }
.settings nav button:hover { background: var(--hover); }
.settings nav button[aria-pressed=true] { color: var(--accent-text); background: var(--accent-bg); }
.settings .details { padding: 23px 26px 32px; flex: 1; min-width: 0; }
.settings .details h3 { margin: 24px 0 10px; font-size: 15px; }
.settings .details > h3:first-child { margin-top: 0; }
.settings .setting { display: flex; align-items: center; justify-content: space-between; gap: 11px; min-height: 42px; padding: 8px 0; color: var(--text); font-size: 13px; }
.settings .setting + .setting { border-top: 1px solid var(--line); }
.settings .setting select { min-height: 34px; padding: 6px 9px; font-size: 13px; max-width: 54%; }
.settings .details p { margin: 8px 0; }
.settings .details .note { margin-block: 14px; }
.settings .details .feedback { position: sticky; top: 0; margin-top: 0; background: var(--accent-bg); color: var(--accent-text); z-index: 1; }
@media (max-width:760px) {
  .settings { flex-direction: column; border-radius: 0; }
  .settings nav { padding: 7px; flex: none; display: flex; overflow: auto; gap: 4px; border-right: 0; }
  .settings nav button { min-width: max-content; width: auto; margin: 0; gap: 6px; padding: 9px; }
  .settings .details { padding: 17px; }
  .settings .setting { min-height: 49px; }
}
</style>
