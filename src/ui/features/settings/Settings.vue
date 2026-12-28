<script setup lang="ts">
import { t } from '@/i18n'
import type { TextKey } from '@/i18n/catalog'
import { ActionButton, Notice, SelectField, SettingRow } from '@/ui/components'
import { computed, ref, watch } from 'vue'
import { Bell, HardDrive, Inbox, SlidersHorizontal, UserRound } from '@lucide/vue'
import { android, deviceStatus, isTauri, network } from '@/platform/device'
import type { ThreadPreference } from '@/domain/model'
import { mediaNames, sizeLabel } from '@/ui/shared/format'
import { mediaTypes, type Network } from '@/domain/settings'
import { problem } from '@/domain/errors'
import { useClient } from '@/ui/composables/useClient'
import type { SettingsTab } from '@/app/store'
import { clearNotifications, notificationPermission, testNotification } from '@/app/sessions/notifications'
import type { Workspace } from '@/app/sessions/workspace'
import Accounts from '../accounts/Accounts.vue'
import QueueItem from '../messages/QueueItem.vue'
import AppUpdates from './AppUpdates.vue'
import LanguageSelect from './LanguageSelect.vue'
import StorageView from './StorageView.vue'

const app = useClient()

const props = defineProps<{ ws?: Workspace }>()
const settings = computed(() => props.ws?.settings)
const tabs = computed(() => [
  { id: 'general', label: t('settings.general'), icon: SlidersHorizontal },
  { id: 'notifications', label: t('settings.notifications'), icon: Bell },
  { id: 'storage', label: t('settings.storage'), icon: HardDrive },
  { id: 'queue', label: t('settings.outbox'), icon: Inbox },
  { id: 'accounts', label: t('settings.accounts'), icon: UserRound },
] as const)
const tab = computed(() => app.ui.tab)
const prefs = app.preferences
const section = ref<HTMLElement>()
const saving = ref(false)
const warning = ref<TextKey | ''>('')
const feedback = computed(() => warning.value || app.ui.toast)
const net = ref<Network>(network())
if (android) void deviceStatus().then(status => { net.value = status.network })
const labels = computed<Record<Network, string>>(() => ({ desktop: t('settings.desktop'), wifi: 'Wi-Fi', cellular: t('settings.cellular'), roaming: t('settings.roaming') }))
const preference = ref(props.ws?.identity.preference)
const pending = computed(() => [...app.sessions.values()].filter(s => s.state.queue.length))
const permission = ref<boolean>()
const gateway = ref<TextKey | ''>('')
const checked = ref(false)
const checking = ref(false)
const keys = computed<[string, string][]>(() => [
  ['Ctrl K', t('common.findPeople')], ['Ctrl F', t('settings.searchRoom')], ['Ctrl ,', t('settings.openSettings')],
  ['Ctrl 1…9', t('settings.selectAccount')], ['Ctrl Enter', t('settings.sendMessage')], ['Shift Enter', t('settings.newLine')],
  ['↑', t('settings.editLast')], ['Esc', t('common.closePanel')],
])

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
    await ws.account.setPreference(requested)
  } catch (e) {
    warning.value = problem(e).key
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
  } catch { warning.value = 'settings.noticeFailed' }
  finally { checking.value = false }
  if (!android) return
  gateway.value = 'settings.checkingServer'
  const info = ws.online ? await ws.account.pushInfo() : undefined
  if (props.ws !== ws) return
  gateway.value = !info ? 'settings.gatewayUnknown' : !info.enabled ? 'settings.gatewayOff'
    : info.standard ? 'settings.gatewayDefault' : 'settings.gatewayCustom'
}
watch([tab, () => props.ws?.key], ([value]) => { if (value === 'notifications') void check() }, { immediate: true })
watch(() => props.ws?.settings.notifications, enabled => {
  if (enabled === false && props.ws) void clearNotifications(props.ws.key).catch(() => undefined)
})
</script>

<template>
  <div class="settings">
    <nav :aria-label="t('settings.sections')">
      <button v-for="item of tabs" :key="item.id" :aria-pressed="tab === item.id" @click="changeTab(item.id)">
        <component :is="item.icon"/> {{ item.label }}
      </button>
    </nav>
    <div ref="section" class="details scroll">
      <Notice v-if="feedback" role="status" class="feedback">{{ t(feedback) }}</Notice>
      <template v-if="tab === 'general'">
        <h3>{{ t('settings.appearance') }}</h3>
        <SettingRow :label="t('common.language')"><LanguageSelect/></SettingRow>
        <SettingRow :label="t('settings.theme')">
          <SelectField v-model="prefs.theme" :aria-label="t('settings.theme')">
            <option value="system">{{ t('common.system') }}</option><option value="light">{{ t('settings.light') }}</option><option value="dark">{{ t('settings.dark') }}</option>
          </SelectField>
        </SettingRow>
        <SettingRow v-model="prefs.dense" :label="t('settings.dense')"/>
        <SettingRow v-model="prefs.showPreviews" :label="t('settings.previews')"/>
        <template v-if="app.ui.trayAvailable">
          <SettingRow v-model="prefs.closeToTray" :label="t('settings.minimize')"/>
          <p v-if="prefs.closeToTray" class="help">{{ t('settings.trayHint') }}</p>
        </template>
        <AppUpdates v-if="isTauri()"/>
        <h3>{{ t('settings.messages') }}</h3>
        <SettingRow v-model="prefs.enterToSend" :label="t('settings.enterToSend')"/>
        <SettingRow v-if="settings" v-model="settings.sendTyping" :label="t('settings.typing')"/>
        <SettingRow v-if="ws?.encryption && (ws.server.encryption?.enabled || ws.state.rooms.some(r => r.encrypted))" display :label="t('common.encryption')">
          <ActionButton small @click="app.dialog('encryption')">{{ t('settings.manageKeys') }}</ActionButton>
        </SettingRow>
        <SettingRow v-if="ws?.server.threads" :label="t('settings.threadReplies')">
          <SelectField v-model="preference" :disabled="saving || !ws.online" @change="setPreference">
            <option value="default">{{ t('settings.firstReply') }}</option><option value="always">{{ t('settings.always') }}</option><option value="never">{{ t('settings.never') }}</option>
          </SelectField>
        </SettingRow>
        <p v-if="ws" class="help">{{ t('settings.savedFor', { user: '@' + ws.user.username }) }}</p>
        <h3>{{ t('settings.autoDownload') }}</h3>
        <SettingRow v-if="android" :label="t('settings.network')">
          <SelectField v-model="net"><option v-for="key in (['wifi','cellular','roaming'] as const)" :key="key" :value="key">{{ labels[key] }}</option></SelectField>
        </SettingRow>
        <SettingRow v-for="kind in mediaTypes" :key="kind" :label="mediaNames[kind]">
          <SelectField v-model="prefs.loading[net][kind]">
            <option :value="0">{{ t('settings.manual') }}</option>
            <option v-for="value of [1, 5, 10, 25, 50, 100]" :key="value" :value="value">{{ t('settings.upTo', { size: value }) }}</option>
            <option :value="-1">{{ t('settings.always') }}</option>
          </SelectField>
        </SettingRow>
        <section class="desktop">
          <h3>{{ t('common.shortcuts') }}</h3>
          <SettingRow v-for="[key, label] in keys" :key="key" display :label="label"><kbd>{{ key }}</kbd></SettingRow>
        </section>
      </template>
      <template v-else-if="tab === 'notifications'">
        <template v-if="ws && settings">
          <h3>{{ ws.server.name }} · @{{ ws.user.username }}</h3>
          <SettingRow v-model="settings.notifications" :label="t('settings.accountNotifications')"/>
          <SettingRow v-model="settings.sound" :label="t('settings.sound')"/>
          <SettingRow :label="t('settings.content')">
            <SelectField v-model="settings.mode">
              <option value="full">{{ t('settings.full') }}</option><option value="sender">{{ t('settings.sender') }}</option><option value="private">{{ t('settings.private') }}</option>
            </SelectField>
          </SettingRow>
          <SettingRow :label="t('settings.lockScreen')">
            <SelectField v-model="settings.locked">
              <option value="same">{{ t('settings.same') }}</option><option value="sender">{{ t('settings.sender') }}</option><option value="private">{{ t('settings.private') }}</option>
              <option value="hidden">{{ t('settings.hidden') }}</option>
            </SelectField>
          </SettingRow>
          <p v-if="!android" class="help">{{ t('settings.lockHint') }}</p>
          <Notice v-if="ws.demo || !isTauri()">{{ t('settings.nativeOnly') }}</Notice>
          <template v-else>
            <h3>{{ t('settings.delivery') }}</h3>
            <Notice v-if="permission === false" tone="warning">{{ t('settings.permission') }}</Notice>
            <Notice v-else>{{ !ws.settings.notifications ? t('settings.disabled') :
              ws.state.connection === 'live' ? t('settings.live') :
              t('settings.disconnected') }}</Notice>
            <SettingRow v-if="android" v-model="settings.background" :label="t('settings.background')" :disabled="!permission || !ws.settings.notifications"/>
            <p v-if="android" class="help">{{ t('settings.backgroundHint') }}</p>
            <p v-if="android" class="help">{{ gateway ? t(gateway) : '' }} {{ t('settings.noPush') }}</p>
            <ActionButton :disabled="checking" @click="check(true)">{{ t('settings.test') }}</ActionButton>
            <p v-if="checked" class="help" role="status">{{ t('settings.testHint') }}</p>
          </template>
        </template>
        <p v-else class="help">{{ t('settings.login') }}</p>
      </template>
      <StorageView v-else-if="tab === 'storage'"/>
      <template v-else-if="tab === 'queue'">
        <h3>{{ t('settings.queue') }}</h3>
        <p class="help">{{ t('settings.copies', { size: sizeLabel(app.ui.usage.reduce((n, item) => n + item.outbox, 0)) }) }}</p>
        <Notice v-if="!pending.length">{{ t('settings.noPending') }}</Notice>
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
