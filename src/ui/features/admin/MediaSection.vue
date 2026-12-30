<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { FileMusic, Play, Plus, Upload } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import { validateMedia, type MediaKind, type Resource } from '@/domain/admin/media'
import { problem } from '@/domain/errors'
import { ActionButton, FilePicker, FormActions, Notice, SearchField, TextField } from '@/ui/components'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import EmojiCode from '@/ui/shared/EmojiCode.vue'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, api, kind } = defineProps<{ ws: Workspace; api: Administration; kind: MediaKind }>()
const emoji = computed(() => kind === 'emoji')
const query = ref('')
const original = ref('')
const form = ref<Resource>()
const picker = ref<InstanceType<typeof FilePicker>>()
const file = shallowRef<File>()
const removing = ref(false)
const task = useWorkspaceTask(ws)
const valid = computed(() => ws.online && form.value?.name.trim() && (form.value.id || file.value))
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => query.value, offset => api.media.list(kind, query.value, offset))

let release: (() => void) | undefined
const stop = () => { release?.(); release = undefined }
onScopeDispose(stop)

function play() {
  const item = form.value
  if (!item) return
  stop()
  void task.run(async () => {
    const end = await ws.management.play(item.id, () => task.current() && form.value === item)
    if (!task.current() || form.value !== item) end?.()
    else release = end
  })
}

function edit(item?: Resource) {
  file.value = undefined
  original.value = item?.name ?? ''
  form.value = item ? { ...item } : { id: '', name: '', extension: '', aliases: '' }
  task.error.value = ''
}

function choose([selected]: File[]) {
  if (!selected || !form.value) return
  file.value = undefined
  task.error.value = ''
  try {
    validateMedia(kind, selected, ws.server.maxFile)
    file.value = selected
    if (!form.value.name) form.value.name = selected.name.replace(/\.[^.]+$/, '').replace(/\s+/g, '_')
  } catch (issue) { task.error.value = t(problem(issue).key) }
}

function done() {
  stop()
  if (emoji.value) ws.emojis.invalidate()
  else ws.management.invalidateSounds()
  form.value = undefined
  file.value = undefined
  removing.value = false
  reset()
}

async function save() {
  if (!form.value || !valid.value) return
  const next = { ...form.value }
  if (await task.run(() => api.media.save(kind, next, file.value))) done()
}
</script>

<template>
  <ConfirmOperation v-if="form && removing" :ws="ws" :target="original" :title="t('common.remove')" destructive
    :execute="() => api.media.remove(kind, form!.id)" @cancel="removing = false" @done="done"/>
  <form v-else-if="form" class="stack" @submit.prevent="save">
    <TextField v-model="form.name" :label="t('admin.resourceName')" required/>
    <TextField v-if="emoji" v-model="form.aliases" :label="t('admin.aliases')"/>
    <div class="toolbar">
      <EmojiCode v-if="emoji && original" :ws="ws" :code="':' + original + ':'"/>
      <ActionButton v-if="!emoji && form.id" :disabled="task.busy.value" @click="play">
        <Play/>{{ t('common.play') }}
      </ActionButton>
      <FilePicker ref="picker" :accept="emoji ? 'image/png,image/jpeg,image/gif,image/webp' : '.mp3,.wav'" @pick="choose"/>
      <ActionButton :disabled="task.busy.value || !ws.online" @click="picker?.open()">
        <Upload/>{{ form.id ? t('admin.replaceMedia') : t('admin.chooseMedia') }}
      </ActionButton>
      <span class="clip">{{ file?.name || (emoji ? 'PNG, JPEG, GIF, WebP' : t('admin.soundTypes')) }}</span>
    </div>
    <Notice v-if="task.error.value" tone="error">{{ task.error.value }}</Notice>
    <ActionButton v-if="form.id" :disabled="task.busy.value || !ws.online" variant="danger" @click="stop(); removing = true">{{ t('common.remove') }}</ActionButton>
    <FormActions :disabled="!valid" :busy="task.busy.value" submit @cancel="stop(); form = undefined; file = undefined">{{ t('common.save') }}</FormActions>
  </form>
  <div v-else class="stack">
    <div class="toolbar">
      <SearchField v-model="query" :label="t('admin.resourceName')" :placeholder="t('admin.resourceName')" :clear-label="t('common.clear')"/>
      <ActionButton :disabled="!ws.online" @click="edit()"><Plus/>{{ t('admin.add') }}</ActionButton>
    </div>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="item in items" :key="item.id" :title="item.name" :subtitle="item.aliases" :detail="item.extension"
        :disabled="!ws.online" @select="edit(item)">
        <template #icon><EmojiCode v-if="emoji" :ws="ws" :code="':' + item.name + ':'"/><FileMusic v-else/></template>
      </WorkspaceRow>
    </WorkspaceResults>
  </div>
</template>
