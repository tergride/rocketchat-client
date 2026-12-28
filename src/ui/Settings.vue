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
import ActionButton from './ActionButton.vue'
import Notice from './Notice.vue'
import QueueItem from './QueueItem.vue'
import SettingRow from './SettingRow.vue'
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
const keys: [string, string][] = [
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
      <Notice v-if="app.ui.toast || warning" role="status" class="feedback">{{ warning || app.ui.toast }}</Notice>
      <template v-if="tab === 'general'">
        <h3>Оформление</h3>
        <SettingRow label="Тема">
          <select v-model="prefs.theme" aria-label="Тема">
            <option value="system">Как в системе</option><option value="light">Светлая</option><option value="dark">Тёмная</option>
          </select>
        </SettingRow>
        <SettingRow v-model="prefs.dense" label="Компактная лента"/>
        <SettingRow v-model="prefs.showPreviews" label="Превью личных сообщений"/>
        <template v-if="app.ui.trayAvailable">
          <SettingRow v-model="prefs.closeToTray" label="При закрытии сворачивать в трей"/>
          <p v-if="prefs.closeToTray" class="help">Откройте окно повторным запуском приложения или через системный значок. Для выхода выберите «Завершить работу» в меню значка.</p>
        </template>
        <h3>Сообщения</h3>
        <SettingRow v-model="prefs.enterToSend" label="Отправлять по Enter"/>
        <SettingRow v-if="ws" v-model="ws.settings.sendTyping" label="Показывать, когда я печатаю"/>
        <SettingRow v-if="ws?.client.encryption && (ws.server.encryption?.enabled || ws.state.rooms.some(r => r.encrypted))" display label="Сквозное шифрование">
          <ActionButton small @click="app.dialog('encryption')">Управление ключами</ActionButton>
        </SettingRow>
        <SettingRow v-if="ws?.server.threads" label="Ответы из треда в комнате">
          <select v-model="preference" :disabled="saving || !ws.online" @change="setPreference">
            <option value="default">Первый ответ</option><option value="always">Всегда</option><option value="never">Никогда</option>
          </select>
        </SettingRow>
        <p v-if="ws" class="help">Параметр ответов сохраняется на сервере для @{{ ws.user.username }}.</p>
        <h3>Автозагрузка</h3>
        <SettingRow v-if="android" label="Тип сети">
          <select v-model="net"><option v-for="key in (['wifi','cellular','roaming'] as const)" :key="key" :value="key">{{ labels[key] }}</option></select>
        </SettingRow>
        <SettingRow v-for="kind in mediaTypes" :key="kind" :label="mediaNames[kind]">
          <select v-model="prefs.loading[net][kind]">
            <option :value="0">Вручную</option>
            <option v-for="value of [1, 5, 10, 25, 50, 100]" :key="value" :value="value">До {{ value }} МБ</option>
            <option :value="-1">Всегда</option>
          </select>
        </SettingRow>
        <section class="desktop">
          <h3>Сочетания клавиш</h3>
          <SettingRow v-for="[key, label] in keys" :key="key" display :label="label"><kbd>{{ key }}</kbd></SettingRow>
        </section>
      </template>
      <template v-else-if="tab === 'notifications'">
        <template v-if="ws">
          <h3>{{ ws.server.name }} · @{{ ws.user.username }}</h3>
          <SettingRow v-model="ws.settings.notifications" label="Уведомления этого аккаунта"/>
          <SettingRow v-model="ws.settings.sound" label="Звук"/>
          <SettingRow label="Содержимое">
            <select v-model="ws.settings.mode">
              <option value="full">Полный режим</option><option value="sender">Только отправитель</option><option value="private">Приватный</option>
            </select>
          </SettingRow>
          <SettingRow label="На экране блокировки">
            <select v-model="ws.settings.locked">
              <option value="same">Как обычно</option><option value="sender">Только отправитель</option><option value="private">Приватный</option>
              <option value="hidden">Скрытый</option>
            </select>
          </SettingRow>
          <p v-if="!android" class="help">Если система не сообщает о блокировке, ограничение действует и для фонового окна.</p>
          <Notice v-if="ws.demo || !isTauri()">Системные уведомления доступны в приложении с подключённым сервером.</Notice>
          <template v-else>
            <h3>Доставка</h3>
            <Notice v-if="permission === false" tone="warning">Уведомления не разрешены. Дайте приложению разрешение при проверке или в настройках устройства.</Notice>
            <Notice v-else>{{ !ws.settings.notifications ? 'Для этого аккаунта уведомления выключены.' :
              ws.state.connection === 'live' ? 'Активное подключение к серверу. Уведомления поступают в реальном времени.' :
              'Нет соединения для уведомлений. После восстановления связи клиент обновит историю.' }}</Notice>
            <SettingRow v-if="android" v-model="ws.settings.background" label="Поддерживать связь в фоне" :disabled="!permission || !ws.settings.notifications"/>
            <p v-if="android" class="help">Фоновое подключение расходует заряд и показывает постоянное уведомление. Если Android остановит приложение, доставка прервётся.</p>
            <p v-if="android" class="help">{{ gateway }} В этой сборке push через FCM и UnifiedPush не настроен.</p>
            <ActionButton :disabled="checking" @click="check(true)">Проверить уведомления</ActionButton>
            <p v-if="checked" class="help" role="status">Тест передан системе. Он проверяет только это устройство. Для проверки сервера попросите кого-нибудь прислать личное сообщение.</p>
          </template>
        </template>
        <p v-else class="help">Войдите, чтобы настроить уведомления.</p>
      </template>
      <StorageView v-else-if="tab === 'storage'"/>
      <template v-else-if="tab === 'queue'">
        <h3>Очередь сообщений</h3>
        <p class="help">{{ sizeLabel(app.ui.usage.reduce((n, item) => n + item.outbox, 0)) }} во временных копиях вложений</p>
        <Notice v-if="!pending.length">У активных аккаунтов нет неотправленных сообщений.</Notice>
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
.settings { display: flex; height: min(660px, calc(87dvh - var(--header))); min-height: 0; overflow: hidden; }
.settings nav { padding: var(--space-14) var(--space-10); background: var(--sidebar); flex: 0 0 196px;
  border-right: var(--border-line); }
.settings nav button { display: flex; justify-content: flex-start; font-size: var(--text-small);
  font-weight: var(--weight-medium); color: var(--secondary); width: 100%; padding: var(--space-12);
  margin-bottom: var(--space-4); gap: var(--space-10); }
.settings nav button:hover { background: var(--hover); }
.settings nav button[aria-pressed=true] { color: var(--accent-text); background: var(--accent-bg); }
.settings .details { overflow-wrap: anywhere; padding: var(--dialog-gutter) var(--dialog-gutter) var(--space-32);
  flex: 1; min-width: 0; }
.settings .details h3 { margin: var(--space-24) 0 var(--space-10); font-size: var(--text-large); }
.settings .details > h3:first-child { margin-top: 0; }
.settings .details p { margin: var(--space-8) 0; }
.settings .details .note { margin-block: var(--space-14); }
.settings .details .feedback { position: sticky; top: 0; margin-top: 0; background: var(--accent-bg);
  color: var(--accent-text); z-index: 1; }
@media (max-width: 760px) {
  .settings { flex-direction: column; }
  .settings nav { padding: var(--space-6) var(--space-4); flex: none; display: flex; flex-wrap: wrap;
    justify-content: center; gap: var(--space-2); border-right: 0; border-bottom: var(--border-line); }
  .settings nav button { width: auto; flex: 1 0 auto; margin: 0; flex-direction: column; white-space: nowrap;
    font-size: var(--text-caption); gap: var(--space-4); padding: var(--space-6) var(--space-4); }
}
@media (max-width: 400px) {
  .settings nav { padding-inline: var(--space-2); }
  .settings nav button { padding-inline: var(--space-2); font-size: var(--text-time); letter-spacing: -.02em; }
}
</style>
