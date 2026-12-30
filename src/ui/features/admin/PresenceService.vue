<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { RefreshCw } from '@lucide/vue'
import type { Administration } from '@/domain/admin/console'
import { broadcastSetting, type ServiceStatus } from '@/domain/admin/statuses'
import type { Verification } from '@/domain/profile'
import type { Workspace } from '@/app/sessions/workspace'
import { ClientError } from '@/domain/errors'
import { t } from '@/i18n'
import { ActionButton, IconButton, Notice, Spinner } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const { busy, current, run, error } = useWorkspaceTask(ws)
const data = shallowRef<ServiceStatus>()
const confirming = ref(false)
const editable = ref(false)
const allowed = (key: string) => ws.management.allowed(key)
const permitted = computed(() => allowed('manage-user-status') && (allowed('edit-privileged-setting') ||
  allowed('manage-selected-settings') && allowed('change-setting-' + broadcastSetting)))
watch(permitted, value => { if (!value) confirming.value = false })

async function canEnable() {
  if (!permitted.value || !current()) return false
  const setting = (await api.configuration.read()).find(row => row.id === broadcastSetting)
  return setting?.value === true && !setting.blocked && permitted.value && current()
}

function load(afterEnable = false) {
  confirming.value = false
  void run(async () => {
    editable.value = false
    const status = await api.statuses.service()
    // Rocket.Chat updates the public flag asynchronously after saving the private setting.
    if (afterEnable) {
      for (const delay of [250, 600, 1250]) {
        if (status.disabled === false || !current()) break
        await new Promise(resolve => setTimeout(resolve, delay))
        if (!current()) return
        status.disabled = await api.statuses.broadcastDisabled()
      }
      if (status.disabled !== false) error.value = t('admin.presencePending')
    }
    if (!current()) return
    data.value = status
    if (status.disabled) editable.value = await canEnable()
  })
}

async function enable(code?: Verification) {
  if (!await canEnable()) throw new ClientError('denied')
  await api.statuses.enableBroadcast(code)
}
onMounted(() => load())
</script>

<template>
  <ConfirmOperation v-if="confirming" :ws="ws" :title="t('admin.resumePresence')" :target="ws.server.url"
    :description="t('admin.resumePresenceHint')" :execute="enable" @cancel="confirming = false" @done="load(true)"/>
  <section v-else class="stack">
    <div class="toolbar">
      <strong>{{ t('admin.presenceService') }}</strong>
      <IconButton :label="t('admin.refresh')" :disabled="busy || !ws.online" @click="load()"><RefreshCw/></IconButton>
    </div>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Spinner v-if="busy"/>
    <template v-else-if="data">
      <div class="toolbar">
        <span>{{ t('admin.activeConnections') }} · <strong>{{ data.current }}</strong></span>
        <span>{{ t('admin.peakConnections') }} · <strong>{{ data.peak }}</strong></span>
      </div>
      <Notice v-if="data.disabled" tone="warning">{{ t('admin.broadcastOff') }}</Notice>
      <p v-else-if="data.disabled === false" class="help">{{ t('admin.broadcastOn') }}</p>
      <ActionButton v-if="data.disabled && permitted" :disabled="!editable || !ws.online" @click="confirming = true">
        {{ t('admin.resumePresence') }}
      </ActionButton>
    </template>
  </section>
</template>
