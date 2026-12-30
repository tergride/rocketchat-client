<script setup lang="ts">
import { t } from '@/i18n'
import ServerPreferences from './ServerPreferences.vue'
import { Disclosure } from '@/ui/components'
import KeyboardShortcuts from './KeyboardShortcuts.vue'
import type { TextKey } from '@/i18n/catalog'
import { ActionButton, ChoiceGroup, Notice, SelectField, SettingRow } from '@/ui/components'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { Bell, CloudFog, Eclipse, HardDrive, Inbox, Monitor, Moon, ShieldCheck, SlidersHorizontal, Sun, UserRound } from '@lucide/vue'
import { android, deviceStatus, isTauri, network, windows } from '@/platform/device'
import type { ThreadPreference } from '@/domain/model'
import { mediaNames, sizeLabel } from '@/ui/shared/format'
import { mediaTypes, type Network } from '@/domain/settings'
import { problem } from '@/domain/errors'
import { useClient } from '@/ui/composables/useClient'
import type { SettingsTab } from '@/app/store'
import { clearNotifications } from '@/app/sessions/notifications'
import NotificationChecks from './NotificationChecks.vue'
import type { Workspace } from '@/app/sessions/workspace'
import AccountSecurity from './AccountSecurity.vue'
import Accounts from '../accounts/Accounts.vue'
import QueueItem from '../messages/QueueItem.vue'
import GraphicsSetting from './GraphicsSetting.vue'
import AppUpdates from './AppUpdates.vue'
import LanguageSelect from './LanguageSelect.vue'
import StorageView from './StorageView.vue'

const OperatorPreferences = defineAsyncComponent(() => import('../support/OperatorPreferences.vue'))
const app = useClient()

const props = defineProps<{ ws?: Workspace }>()
const settings = computed(() => props.ws?.settings)
const tabs = computed(() => [
  { id: 'general', label: t('settings.general'), icon: SlidersHorizontal },
  { id: 'notifications', label: t('settings.notifications'), icon: Bell },
  { id: 'storage', label: t('settings.storage'), icon: HardDrive },
  { id: 'queue', label: t('settings.outbox'), icon: Inbox },
  { id: 'security', label: t('security.title'), icon: ShieldCheck },
  { id: 'accounts', label: t('settings.accounts'), icon: UserRound },
] as const)
const general = ref('appearance')
const sections = computed(() => [
  { id: 'appearance', label: t('settings.appearance') },
  { id: 'messages', label: t('settings.messages') },
  { id: 'downloads', label: t('settings.autoDownload') },
  { id: 'application', label: t('settings.application') },
])
const tab = computed(() => app.ui.tab)
const prefs = app.preferences
const section = ref<HTMLElement>()
const saving = ref(false)
const warning = ref<TextKey | ''>('')
const feedback = computed(() => warning.value || app.ui.toast)
const net = ref<Network>(network())
if (android) void deviceStatus().then(status => { net.value = status.network })
const labels = computed<Record<Network, string>>(() => ({ desktop: t('settings.desktop'), wifi: 'Wi-Fi', cellular: t('settings.cellular'), roaming: t('settings.roaming') }))
const preference = ref<ThreadPreference>(props.ws?.identity.preference ?? 'default')
watch(() => props.ws?.identity.preference, value => { if (!saving.value) preference.value = value ?? 'default' })
const downloadOptions = computed(() => [
  { value: 0, label: t('settings.manual') },
  ...[1, 5, 10, 25, 50, 100].map(size => ({ value: size, label: t('settings.upTo', { size }) })),
  { value: -1, label: t('settings.always') },
])
const pending = computed(() => [...app.sessions.values()].filter(s => s.state.queue.length))
const hasGraphicsSetting = isTauri() && !android && (windows || /Linux/i.test(navigator.userAgent))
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
watch(() => props.ws?.settings.notifications, enabled => {
  if (enabled === false && props.ws) void clearNotifications(props.ws.key, props.ws.disk).catch(() => undefined)
})
</script>

<template>
  <div class="settings">
    <nav :aria-label="t('settings.sections')">
      <ChoiceGroup :model-value="tab" :options="tabs" :label="t('settings.sections')" navigation @update:model-value="changeTab"/>
    </nav>
    <div ref="section" class="details scroll">
      <Notice v-if="feedback" role="status" class="feedback">{{ t(feedback) }}</Notice>
      <template v-if="tab === 'general'">
        <ChoiceGroup v-model="general" :options="sections" :label="t('settings.general')" class="subsections"/>
        <template v-if="general === 'appearance'">
          <SettingRow :label="t('common.language')"><LanguageSelect/></SettingRow>
          <SettingRow :label="t('settings.theme')">
            <SelectField v-model="prefs.theme" :options="[
              { value: 'system', label: t('common.system'), icon: Monitor },
              { value: 'light', label: t('settings.light'), icon: Sun },
              { value: 'dark', label: t('settings.dark'), icon: Moon },
              { value: 'graphite', label: t('settings.graphite'), icon: Eclipse },
              { value: 'mist', label: t('settings.mist'), icon: CloudFog },
            ]"/>
          </SettingRow>
          <SettingRow :label="t('settings.scale')">
            <SelectField v-model="prefs.scale" :options="[90, 100, 110, 125, 150].map(value => ({ value, label: value + '%' }))"/>
          </SettingRow>
          <SettingRow :label="t('settings.clock')">
            <SelectField v-model="prefs.clock" :options="[
              { value: 'auto', label: t('settings.localeClock') },
              { value: 'h23', label: t('settings.hours24') },
              { value: 'h12', label: t('settings.hours12') },
            ]"/>
          </SettingRow>
          <SettingRow v-model="prefs.roleLabels" :label="t('settings.roleLabels')"/>
          <SettingRow :label="t('settings.motion')">
            <SelectField v-model="prefs.motion" :options="[
              { value: 'system', label: t('common.system') },
              { value: 'reduce', label: t('settings.reduceMotion') },
              { value: 'full', label: t('settings.fullMotion') },
            ]"/>
          </SettingRow>
          <SettingRow v-model="prefs.dense" :label="t('settings.dense')"/>
          <SettingRow v-model="prefs.showPreviews" :label="t('settings.previews')"/>
        </template>
        <template v-else-if="general === 'messages'">
          <SettingRow v-model="prefs.enterToSend" :label="t('settings.enterToSend')"/>
          <SettingRow v-if="settings" v-model="settings.sendTyping" :label="t('settings.typing')"/>
          <SettingRow v-if="ws?.encryption && (ws.server.encryption?.enabled || ws.state.rooms.some(r => r.encrypted))" display :label="t('common.encryption')">
            <ActionButton small @click="app.dialog('encryption')">{{ t('settings.manageKeys') }}</ActionButton>
          </SettingRow>
          <SettingRow v-if="ws?.server.threads" :label="t('settings.threadReplies')">
            <SelectField v-model="preference" :disabled="saving || !ws.online" @change="setPreference" :options="[
              { value: 'default', label: t('settings.firstReply') },
              { value: 'always', label: t('settings.always') },
              { value: 'never', label: t('settings.never') },
            ]"/>
          </SettingRow>
          <p v-if="ws" class="help">{{ t('settings.savedFor', { user: '@' + ws.user.username }) }}</p>
          <Disclosure v-if="ws?.client.savePreferences" :key="ws.key" :label="t('settings.serverMessages')">
            <ServerPreferences :ws="ws"/>
          </Disclosure>
          <Disclosure v-if="ws?.supportSections.includes('preferences') && ws.client.savePreferences" :key="'operator-' + ws.key" :label="t('support.preferences')">
            <OperatorPreferences :ws="ws"/>
          </Disclosure>
        </template>
        <template v-else-if="general === 'downloads'">
          <SettingRow v-if="android" :label="t('settings.network')">
            <SelectField v-model="net" :options="(['wifi', 'cellular', 'roaming'] as const).map(value => ({ value, label: labels[value] }))"/>
          </SettingRow>
          <SettingRow v-for="kind in mediaTypes" :key="kind" :label="mediaNames[kind]">
            <SelectField v-model="prefs.loading[net][kind]" :options="downloadOptions"/>
          </SettingRow>
        </template>
        <template v-else>
          <template v-if="app.ui.trayAvailable">
            <SettingRow v-model="prefs.closeToTray" :label="t('settings.minimize')"/>
            <p v-if="prefs.closeToTray" class="help">{{ t('settings.trayHint') }}</p>
          </template>
          <GraphicsSetting v-if="hasGraphicsSetting"/>
          <AppUpdates v-if="isTauri()"/>
          <section v-if="!android">
            <h3>{{ t('common.shortcuts') }}</h3>
            <KeyboardShortcuts/>
          </section>
        </template>
      </template>
      <template v-else-if="tab === 'notifications'">
        <template v-if="ws && settings">
          <h3>{{ ws.server.name }} · @{{ ws.user.username }}</h3>
          <SettingRow v-model="settings.notifications" :label="t('settings.accountNotifications')"/>
          <SettingRow v-model="settings.sound" :label="t('settings.sound')"/>
          <SettingRow :label="t('settings.content')">
            <SelectField v-model="settings.mode" :options="[
              { value: 'full', label: t('settings.full') },
              { value: 'sender', label: t('settings.sender') },
              { value: 'private', label: t('settings.private') },
            ]"/>
          </SettingRow>
          <SettingRow :label="t('settings.lockScreen')">
            <SelectField v-model="settings.locked" :options="[
              { value: 'same', label: t('settings.same') },
              { value: 'sender', label: t('settings.sender') },
              { value: 'private', label: t('settings.private') },
              { value: 'hidden', label: t('settings.hidden') },
            ]"/>
          </SettingRow>
          <p v-if="!android" class="help">{{ t('settings.lockHint') }}</p>
          <Disclosure v-if="ws.client.savePreferences" :key="ws.key" :label="t('settings.serverAlerts')">
            <ServerPreferences :ws="ws" alerts/>
          </Disclosure>
          <Notice v-if="!isTauri()">{{ t('settings.nativeOnly') }}</Notice>
          <NotificationChecks v-else :key="ws.key" v-model:background="settings.background" :ws="ws"/>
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
      <AccountSecurity v-else-if="tab === 'security' && ws" :key="ws.key" :ws="ws"/>
      <Accounts v-else/>
    </div>
  </div>
</template>

<style scoped>
.settings { display: flex; height: min(660px, calc(87dvh - var(--header))); min-height: 0; overflow: hidden; }
.settings nav { padding: var(--space-14) var(--space-10); background: var(--sidebar); flex: 0 0 196px;
  border-right: var(--border-line); }
.settings .details { overflow-wrap: anywhere; padding: var(--dialog-gutter) var(--dialog-gutter) var(--space-32);
  flex: 1; min-width: 0; }
.subsections { margin-bottom: var(--space-16); }
.settings .details :deep(h3) { margin: var(--space-24) 0 var(--space-10); font-size: var(--text-large); }
.settings .details > :deep(h3:first-child) { margin-top: 0; }
.settings .details :deep(p) { margin: var(--space-8) 0; }
.settings .details .note { margin-block: var(--space-14); }
.settings .details .feedback { position: sticky; top: 0; margin-top: 0; background: var(--accent-bg);
  color: var(--accent-text); z-index: 1; }
@media (max-width: 760px) {
  .settings { flex-direction: column; }
  .settings nav { padding: var(--space-6) var(--space-4); flex: none; border-right: 0; border-bottom: var(--border-line); }
}
</style>
