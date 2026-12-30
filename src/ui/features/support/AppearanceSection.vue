<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { SupportApi } from '@/domain/support/service'
import type { WidgetSetting } from '@/domain/support/widget'
import { ActionButton, Notice, Spinner } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import SettingEditor from '@/ui/shared/SettingEditor.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const { error, busy, current, run } = useWorkspaceTask(ws)
const entries = shallowRef<WidgetSetting[]>([])
const selected = shallowRef<WidgetSetting>()
const saved = ref(false)

function preview(item: WidgetSetting) {
  if (item.confidential) return t('admin.masked')
  if (typeof item.value === 'boolean') return t(item.value ? 'admin.enabled' : 'admin.disabled')
  return String(item.value ?? '').slice(0, 40)
}

function load() {
  void run(async () => {
    const data = await api.widget.appearance()
    if (current()) entries.value = data
  })
}
function done() {
  selected.value = undefined
  saved.value = true
  entries.value = []
  load()
}
onMounted(load)
</script>

<template>
  <SettingEditor v-if="selected" :ws="ws" :api="api.widget" :item="selected" :editable="!selected.blocked && ws.online"
    @back="selected = undefined" @saved="done"/>
  <div v-else class="stack">
    <Notice v-if="saved" role="status">{{ t('admin.saved') }}</Notice>
    <template v-if="error">
      <Notice tone="error">{{ error }}</Notice>
      <ActionButton @click="load">{{ t('common.retry') }}</ActionButton>
    </template>
    <Spinner v-if="busy"/>
    <p v-else-if="!entries.length" class="help">{{ t('admin.noResults') }}</p>
    <div v-else>
      <WorkspaceRow v-for="item in entries" :key="item.id" :title="t(`support.${item.id}`)" :detail="preview(item)"
        @select="selected = { ...item, label: t(`support.${item.id}`) }; saved = false"/>
    </div>
  </div>
</template>
