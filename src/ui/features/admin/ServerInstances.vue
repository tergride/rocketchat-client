<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'
import { RefreshCw } from '@lucide/vue'
import type { Administration, ServerInstance } from '@/domain/admin/console'
import type { Workspace } from '@/app/sessions/workspace'
import { t } from '@/i18n'
import { ActionButton, Notice, Spinner } from '@/ui/components'
import { fullTime } from '@/ui/shared/format'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const { busy, current, error, run } = useWorkspaceTask(ws)
const instances = shallowRef<ServerInstance[]>()

function inspect() {
  void run(async () => {
    const next = await api.instances()
    if (current()) instances.value = next
  })
}
onMounted(inspect)
</script>

<template>
  <div class="stack">
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Spinner v-if="busy"/>
    <p v-else-if="!instances?.length && !error" class="help">{{ t('admin.noInstances') }}</p>
    <article v-for="node in instances" :key="node.id">
      <strong>{{ node.address || node.id }}</strong>
      <div>{{ t(node.connected ? 'admin.nodeConnected' : 'admin.nodeDisconnected') }}{{ node.local ? ' · ' + t('admin.nodeLocal') : '' }}</div>
      <div v-if="node.address" class="help">{{ node.id }}</div>
      <div v-if="node.pid" class="help">PID {{ node.pid }}</div>
      <div v-if="node.created" class="help">{{ t('admin.nodeStarted') }} · {{ fullTime(node.created) }}</div>
      <div v-if="node.heartbeat" class="help">{{ t('admin.lastHeartbeat') }} · {{ fullTime(node.heartbeat) }}</div>
    </article>
    <ActionButton :disabled="busy || !ws.online" @click="inspect"><RefreshCw class="sm"/>{{ t('admin.reloadInstances') }}</ActionButton>
  </div>
</template>

<style scoped>
article { overflow-wrap: anywhere; padding-block: var(--space-8); border-bottom: var(--border-line); }
</style>
