<script setup lang="ts">
import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { RefreshCw } from '@lucide/vue'
import { t } from '@/i18n'
import type { TextKey } from '@/i18n/catalog'
import type { Workspace } from '@/app/sessions/workspace'
import { notificationPermission, testNotification } from '@/app/sessions/notifications'
import { android, deliveryStatus, type DeliveryStatus } from '@/platform/device'
import { ActionButton, IconButton, Notice, SettingRow } from '@/ui/components'

const { ws } = defineProps<{ ws: Workspace }>()
const background = defineModel<boolean>('background', { required: true })
const permission = ref<boolean>()
const gateway = ref<TextKey>('settings.checkingServer')
const device = shallowRef<DeliveryStatus>()
const checked = ref(false)
const warning = ref(false)
const busy = ref(false)
const updating = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let revision = 0
let disposed = false

async function inspectDevice() {
  const id = ++revision
  updating.value = true
  const next = await deliveryStatus().catch(() => undefined)
  if (id !== revision || disposed) return
  device.value = next
  updating.value = false
}

async function inspectServer() {
  if (!android) return
  gateway.value = 'settings.checkingServer'
  const info = ws.online ? await ws.account.pushInfo() : undefined
  if (disposed) return
  gateway.value = !info || !ws.online ? 'settings.gatewayUnknown' : !info.enabled ? 'settings.gatewayOff'
    : info.standard ? 'settings.gatewayDefault' : 'settings.gatewayCustom'
}

async function check(request = false) {
  if (disposed || busy.value || ws.closedSession) return
  busy.value = true
  warning.value = false
  if (request) checked.value = false
  try {
    permission.value = await notificationPermission(request)
    if (!disposed && !ws.closedSession && request && permission.value) {
      await testNotification(ws)
      checked.value = true
    }
  } catch { warning.value = true }
  finally { busy.value = false }
  if (android && !disposed) {
    void inspectDevice()
    void inspectServer()
  }
}
function refresh() {
  if (!document.hidden) void check()
}
watch(() => ws.online, () => { void inspectServer() })
watch(() => [ws.settings.notifications, ws.settings.background], () => {
  if (!android) return
  updating.value = true
  clearTimeout(timer)
  timer = setTimeout(() => { void inspectDevice() }, 750)
})
onMounted(() => {
  void check()
  document.addEventListener('visibilitychange', refresh)
})
onScopeDispose(() => {
  disposed = true
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', refresh)
})
</script>

<template>
  <div class="stack">
    <div class="heading">
      <h3>{{ t('settings.delivery') }}</h3>
      <IconButton :disabled="busy || updating" :label="t('settings.refreshDelivery')" @click="check()"><RefreshCw/></IconButton>
    </div>
    <Notice v-if="permission === false || device?.enabled === false" tone="warning">{{ t('settings.permission') }}</Notice>
    <Notice v-else>{{ !ws.settings.notifications ? t('settings.disabled') :
      ws.state.connection === 'live' ? t('settings.live') : t('settings.disconnected') }}</Notice>
    <template v-if="android">
      <SettingRow v-model="background" :label="t('settings.background')"
        :disabled="!ws.settings.background && (!permission || !ws.settings.notifications || device?.enabled === false)"/>
      <p class="help">{{ t('settings.backgroundHint') }}</p>
      <template v-if="ws.settings.notifications && ws.settings.background">
        <p v-if="updating" class="help" role="status">{{ t('settings.serviceUpdating') }}</p>
        <p v-else-if="device?.service" class="help">{{ t('settings.serviceActive') }}</p>
        <Notice v-else tone="warning">{{ t(device ? 'settings.serviceMissing' : 'settings.serviceUnknown') }}</Notice>
      </template>
      <Notice v-if="device?.messagesBlocked || device?.silentBlocked" tone="warning">
        <p v-if="device.messagesBlocked">{{ t('settings.messagesBlocked') }}</p>
        <p v-if="device.silentBlocked">{{ t('settings.silentBlocked') }}</p>
      </Notice>
      <Notice v-if="device?.restricted" tone="warning">{{ t('settings.dataRestricted') }}</Notice>
      <p class="help">{{ t(gateway) }} {{ t('settings.noPush') }}</p>
    </template>
    <ActionButton :disabled="busy" @click="check(true)">{{ t('settings.test') }}</ActionButton>
    <Notice v-if="warning" tone="error">{{ t('settings.noticeFailed') }}</Notice>
    <p v-if="checked" class="help" role="status">{{ t('settings.testHint') }}</p>
  </div>
</template>

<style scoped>
.heading { display: flex; align-items: center; justify-content: space-between; gap: var(--space-8); }
</style>
