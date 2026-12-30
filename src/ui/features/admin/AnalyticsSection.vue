<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import type { Counter } from '@/domain/admin/settings'
import { ActionButton, Notice, SearchField, Spinner } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const { busy, current, error, run } = useWorkspaceTask(ws)
const values = shallowRef<Counter[]>([])
const query = ref('')
const entries = computed(() => values.value.filter(entry => entry.id.toLowerCase().includes(query.value.toLowerCase())))
function load() {
  void run(async () => {
    const data = await api.configuration.analytics()
    if (current()) values.value = data
  })
}
onMounted(load)
</script>

<template>
  <div class="stack">
    <p class="help">{{ t('admin.analyticsHint') }}</p>
    <SearchField v-model="query" :label="t('common.search')" :placeholder="t('common.search')" :clear-label="t('common.clear')"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <ActionButton v-if="error" @click="load">{{ t('common.retry') }}</ActionButton>
    <Spinner v-if="busy"/>
    <dl v-else>
      <div v-for="entry in entries" :key="entry.id">
        <dt>{{ entry.id }}</dt>
        <dd>{{ typeof entry.value === 'boolean' ? t(entry.value ? 'admin.enabled' : 'admin.disabled') : entry.value }}</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
dl { margin: 0; }
dl div { display: flex; justify-content: space-between; gap: var(--space-12); padding-block: var(--space-10);
  border-top: var(--border-line); font-size: var(--text-small); }
dd { margin: 0; font-weight: var(--weight-action); }
</style>
