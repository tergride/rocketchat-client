<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue'
import { Plus, RefreshCw } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import { canDiscard, canPrepare, type Importer, type ImportOperation, type ImportSelection, type PendingKind } from '@/domain/admin/imports'
import { ActionButton, Disclosure, IconButton, Notice, Spinner } from '@/ui/components'
import { fullTime } from '@/ui/shared/format'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import ImportSource from './ImportSource.vue'
import ImportReview from './ImportReview.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const { busy, current, error, run } = useWorkspaceTask(ws)
const operation = shallowRef<ImportOperation>()
const recent = shallowRef<ImportOperation[]>([])
const formats = shallowRef<Importer[]>([])
const records = ref<ImportSelection>()
const preparing = ref(false)
const pending = ref<PendingKind>()
const discard = shallowRef<ImportOperation>()
const idle = computed(() => canPrepare(operation.value))
const loaded = ref(false)
const editing = computed(() => preparing.value || pending.value || records.value || discard.value)
const canRead = computed(() => ws.management.allowed('view-import-operations'))
const canWrite = computed(() => ws.management.allowed('run-import') && ws.online)
let timer: ReturnType<typeof setTimeout> | undefined

async function load(refresh = false) {
  clearTimeout(timer)
  const success = await run(async () => {
    const next = ws.management.allowed('run-import') ? await api.imports.current() : undefined
    if (!current()) return
    const history = canRead.value && (!refresh || canPrepare(next)) ? await api.imports.recent() : recent.value
    if (!current()) return
    const list = canWrite.value && !formats.value.length && canPrepare(next) ? await api.imports.types() : formats.value
    if (!current()) return
    operation.value = next
    recent.value = history
    formats.value = list
    loaded.value = true
  })
  if (success && !editing.value && operation.value && !operation.value.reviewable && ['importing', 'loading'].includes(operation.value.phase)) {
    timer = setTimeout(() => { void load(true) }, 5000)
  }
}
function inspect() {
  const item = operation.value
  if (!item?.reviewable) return
  void run(async () => {
    const result = await api.imports.inspect(item.id)
    if (current()) records.value = result
  }).then(ok => { if (ok && !records.value) void load() })
}
function close() {
  discard.value = undefined
  records.value = undefined
  preparing.value = false
  pending.value = undefined
  void load()
}
async function download() { if (pending.value) await api.imports.pending(pending.value) }
onMounted(() => { void load() })
onScopeDispose(() => clearTimeout(timer))
</script>

<template>
  <ImportSource v-if="preparing" :ws="ws" :api="api.imports" :types="formats" @back="close" @done="close"/>
  <ImportReview v-else-if="records && operation" :ws="ws" :api="api.imports" :operation="operation" :records="records" @back="close" @done="close"/>
  <ConfirmOperation v-else-if="discard" :ws="ws" :target="discard.name" :title="t('admin.discardImport')" type-name destructive
    :description="t('admin.discardWarning')" :execute="() => api.imports.discard(discard!.id)" @cancel="close" @done="close"/>
  <ConfirmOperation v-else-if="pending" :ws="ws" :target="t(`admin.pending_${pending}`)" :title="t('admin.downloadPending')"
    :description="t('admin.pendingWarning')" :execute="download" @cancel="pending = undefined" @done="close"/>
  <div v-else class="stack">
    <div class="toolbar">
      <h4>{{ t('admin.currentOperation') }}</h4>
      <Spinner v-if="busy"/>
      <IconButton :label="t('admin.refresh')" :disabled="busy" @click="load()"><RefreshCw/></IconButton>
    </div>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <template v-if="operation">
      <strong>{{ operation.name }} · {{ t(`admin.phase_${operation.phase}`) }}</strong>
      <span class="help">{{ fullTime(operation.date) }}</span>
      <p>{{ t('admin.importStatus', { total: operation.total, done: operation.completed, errors: operation.errors }) }}</p>
      <ActionButton v-if="operation.reviewable && canWrite" :disabled="busy" @click="inspect">{{ t('admin.reviewImport') }}</ActionButton>
      <ActionButton v-if="canDiscard(operation) && canWrite" :disabled="busy" variant="danger"
        @click="discard = operation">{{ t('admin.discardImport') }}</ActionButton>
    </template>
    <p v-else-if="loaded" class="help">{{ t('admin.noImport') }}</p>
    <template v-if="idle && canWrite && loaded">
      <ActionButton :disabled="busy || !formats.length" @click="preparing = true"><Plus/>{{ t('admin.newImport') }}</ActionButton>
      <Disclosure :label="t('admin.downloadPending')">
        <ActionButton :disabled="busy" @click="pending = 'avatars'">{{ t('admin.pending_avatars') }}</ActionButton>
        <ActionButton :disabled="busy" @click="pending = 'files'">{{ t('admin.pending_files') }}</ActionButton>
      </Disclosure>
    </template>
    <template v-if="recent.length && canRead">
      <h4 class="separator">{{ t('admin.importHistory') }}</h4>
      <div v-for="item in recent" :key="item.id">
        <strong>{{ item.name }} · {{ t(`admin.phase_${item.phase}`) }}</strong>
        <p class="help">{{ fullTime(item.date) }} · {{ t('admin.importStatus', { total: item.total, done: item.completed, errors: item.errors }) }}</p>
      </div>
    </template>
  </div>
</template>
