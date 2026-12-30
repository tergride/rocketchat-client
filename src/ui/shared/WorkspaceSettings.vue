<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { RefreshCw } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { ClientError } from '@/domain/errors'
import { canReadSetting, canRunAction, type ActionOutcome, type Setting, type SettingsApi } from '@/domain/admin/settings'
import { ActionButton, IconButton, Notice, SearchField, SelectField, Spinner } from '@/ui/components'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import ConfirmOperation from './ConfirmOperation.vue'
import SettingAsset from './SettingAsset.vue'
import SettingEditor from './SettingEditor.vue'
import { durationLabel } from './setting-format'

const { ws, configuration } = defineProps<{ ws: Workspace; configuration?: SettingsApi }>()
const api = shallowRef(configuration)
const allowed = (id: string) => ws.management.allowed(id)
const { busy, current, error, run } = useWorkspaceTask(ws)
const entries = shallowRef<Setting[]>([])
const selected = shallowRef<Setting>()
const query = ref('')
const group = ref('*')
const saved = ref(false)
const outcome = ref<ActionOutcome>()
const actionable = computed(() => selected.value?.action && canRunAction(selected.value, allowed))
watch(actionable, (next, was) => {
  if (was && !next && selected.value?.action) selected.value = undefined
})
const limit = ref(30)
const visible = computed(() => entries.value.filter(item => canReadSetting(item.id, allowed)))
watch(visible, items => {
  if (selected.value && !items.includes(selected.value)) selected.value = undefined
})
const groups = computed(() => [{ value: '*', label: t('admin.allGroups') }, ...[...new Set(visible.value.map(row => row.group))]
  .filter(Boolean).map(value => ({ value, label: value.replaceAll('_', ' ') }))])
const filtered = computed(() => {
  const keyword = query.value.toLowerCase().trim()
  return visible.value.filter(item => (group.value === '*' || item.group === group.value) &&
    [item.id, label(item), item.section].some(value => value.toLowerCase().includes(keyword)))
})
const canEdit = (item: Setting) => !item.blocked && ws.online && (ws.management.allowed('edit-privileged-setting') ||
  ws.management.allowed('manage-selected-settings') && ws.management.allowed('change-setting-' + item.id)) &&
  (!item.asset || allowed('manage-assets')) &&
  (item.id !== 'Accounts_Default_User_Preferences_featuresPreview' || ws.management.allowed('manage-feature-preview'))

function label(item: Setting) {
  return item.action ? t(`admin.${item.action}`) : item.label
}

function preview(item: Setting) {
  if (item.action) return canRunAction(item, allowed) ? t('admin.runAction') : t('admin.unavailableAction')
  if (item.asset) return t(item.asset.url ? 'admin.assetCustom' : 'admin.assetDefault')
  if (item.confidential) return t('admin.masked')
  if (item.kind === 'timespan' && typeof item.value === 'number') return durationLabel(item.value)
  if (typeof item.value === 'boolean') return t(item.value ? 'admin.enabled' : 'admin.disabled')
  if (item.kind === 'select') return item.options.find(option => option.value === item.value)?.label ?? String(item.value ?? '')
  if (item.multiline || Array.isArray(item.value)) return t('admin.details')
  const value = String(item.value ?? '')
  return value.length > 38 ? value.slice(0, 37) + '…' : value
}

function load() {
  void run(async () => {
    const service = api.value ?? (await ws.client.administration?.())?.configuration
    if (!current()) return
    if (!service) throw new ClientError('unsupported')
    api.value = service
    const data = await service.read()
    if (current()) entries.value = data
  })
}
function done() {
  if (!current()) return
  selected.value = undefined
  saved.value = true
  entries.value = []
  load()
  void ws.refreshPolicy().catch(issue => ws.error(issue))
}
onMounted(load)
</script>

<template>
  <ConfirmOperation v-if="selected?.action && actionable && api" :ws="ws" :target="ws.server.url"
    :title="label(selected)" :description="t(`admin.${selected.action}Hint`)"
    :execute="async proof => { outcome = await api!.execute(selected!, proof) }"
    @cancel="selected = undefined" @done="selected = undefined"/>
  <SettingAsset v-else-if="selected?.asset && api" :ws="ws" :api="api" :item="selected" :asset="selected.asset"
    :editable="canEdit(selected)" @back="selected = undefined" @saved="done"/>
  <SettingEditor v-else-if="selected && api" :ws="ws" :api="api" :item="selected" :editable="!selected.action && canEdit(selected)"
    @back="selected = undefined" @saved="done"/>
  <div v-else class="stack">
    <div class="toolbar">
      <SearchField v-model="query" :label="t('admin.findSetting')" :placeholder="t('admin.findSetting')" :clear-label="t('common.clear')"/>
      <IconButton :label="t('admin.refresh')" :disabled="busy" @click="load"><RefreshCw/></IconButton>
    </div>
    <SelectField v-model="group" :options="groups" :label="t('admin.groups')"/>
    <Notice v-if="outcome" role="status">{{ outcome.closed ? t('admin.ircClosed') :
      t(`admin.${outcome.action}Done`, { count: outcome.devices ?? 0 }) }}</Notice>
    <Notice v-if="saved" role="status">{{ t('admin.saved') }}</Notice>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Spinner v-if="busy"/>
    <p v-else-if="!filtered.length" class="help">{{ t('admin.noResults') }}</p>
    <div v-else>
      <WorkspaceRow v-for="item in filtered.slice(0, limit)" :key="item.id" :title="label(item)"
        :subtitle="item.id" :detail="preview(item)" @select="selected = item; saved = false; outcome = undefined"/>
    </div>
    <ActionButton v-if="filtered.length > limit" @click="limit += 30">{{ t('admin.showMore') }}</ActionButton>
  </div>
</template>
