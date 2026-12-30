<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'
import { RefreshCw } from '@lucide/vue'
import { metrics, type Administration, type Metric, type Statistics } from '@/domain/admin/console'
import type { Workspace } from '@/app/sessions/workspace'
import { t, language } from '@/i18n'
import { ActionButton, Disclosure, Notice, Spinner } from '@/ui/components'
import { fullTime, sizeLabel } from '@/ui/shared/format'
import ServerInstances from './ServerInstances.vue'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const { error, busy, current, run } = useWorkspaceTask(ws)
const stats = shallowRef<Statistics>()
function metric(key: Metric) {
  const count = stats.value?.counts[key]
  return count === undefined ? '—' : key === 'uploadsTotalSize' ? sizeLabel(count) : count.toLocaleString(language.value)
}
function load(refresh = false) {
  void run(async () => {
    const next = await api.statistics(refresh)
    if (current()) stats.value = next
  })
}
onMounted(() => load())
</script>

<template>
  <div class="stack">
    <div class="toolbar">
      <div>
        <strong>{{ ws.server.name }}</strong>
        <p class="help">{{ t('admin.serverVersion') }} · {{ ws.server.build || ws.server.version }}</p>
      </div>
      <ActionButton :disabled="busy" @click="load(true)"><RefreshCw class="sm"/>{{ t('admin.refresh') }}</ActionButton>
    </div>
    <Disclosure :label="t('admin.instances')"><ServerInstances :ws="ws" :api="api"/></Disclosure>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Spinner v-if="busy"/>
    <template v-if="stats">
      <dl>
        <div v-for="name in metrics" :key="name">
          <dt>{{ t(`admin.${name}`) }}</dt>
          <dd>{{ metric(name) }}</dd>
        </div>
      </dl>
      <div class="help">
        <p v-if="stats.installedAt">{{ t('admin.installed') }} · {{ fullTime(stats.installedAt) }}</p>
        <p v-if="stats.createdAt">{{ t('admin.updated', { time: fullTime(stats.createdAt) }) }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
dl { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); column-gap: var(--space-16); }
dl div { display: flex; flex-direction: column-reverse; justify-content: flex-end; gap: var(--space-4);
  padding-block: var(--space-16); border-top: var(--border-line); }
dt { color: var(--secondary); font-size: var(--text-small); }
dd { color: var(--ink); margin: 0; font-size: var(--text-compact-title); font-weight: var(--weight-heading); font-variant-numeric: tabular-nums; }
</style>
