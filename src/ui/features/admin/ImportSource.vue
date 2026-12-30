<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { Upload } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { checkedSource, type ImportApi, type Importer, type ImportSource } from '@/domain/admin/imports'
import { problem } from '@/domain/errors'
import { ActionButton, FilePicker, FormActions, Notice, SelectField, TextField } from '@/ui/components'
import { sizeLabel } from '@/ui/shared/format'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api, types } = defineProps<{ ws: Workspace; api: ImportApi; types: Importer[] }>()
defineEmits<{ back: []; done: [] }>()
const modes = computed(() => (['upload', 'url', 'path'] as const).map(value => ({ value, label: t(`admin.source_${value}`) })))
const formats = computed(() => types.map(type => ({ value: type.key, label: type.name.replaceAll('_', ' ') })))
const key = ref(types[0]?.key ?? '')
const mode = ref<ImportSource['type']>('upload')
const address = ref('')
const file = shallowRef<File>()
const picker = ref<InstanceType<typeof FilePicker>>()
const pending = shallowRef<ImportSource>()
const error = ref('')
function confirm() {
  error.value = ''
  const source = mode.value === 'upload' ? file.value && { type: 'upload' as const, file: file.value } : { type: mode.value, value: address.value }
  if (!key.value || !source) return
  try { pending.value = checkedSource(source, ws.server.maxFile) }
  catch (e) { error.value = t(problem(e).key) }
}
</script>

<template>
  <ConfirmOperation v-if="pending" :ws="ws" :title="t('admin.prepareImport')"
    :target="pending.type === 'upload' ? pending.file.name : t(`admin.source_${pending.type}`)"
    :description="t('admin.importPrepareHint')" :execute="() => api.prepare(key, pending!, ws.server.maxFile)"
    @cancel="pending = undefined" @done="$emit('done')"/>
  <form v-else class="stack" @submit.prevent="confirm">
    <SelectField v-model="key" :label="t('admin.importFormat')" :options="formats"/>
    <SelectField v-model="mode" :label="t('admin.importFrom')" :options="modes" @update:model-value="address = ''; error = ''"/>
    <template v-if="mode === 'upload'">
      <FilePicker ref="picker" @pick="file = $event[0]; error = ''"/>
      <div class="toolbar">
        <ActionButton @click="picker?.open()"><Upload/>{{ t('admin.chooseMedia') }}</ActionButton>
        <span v-if="file" class="clip">{{ file.name }} · {{ sizeLabel(file.size) }}</span>
      </div>
    </template>
    <TextField v-else v-model="address" :label="t(`admin.source_${mode}`)" spellcheck="false" autocomplete="off" required/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <FormActions :disabled="!key || !ws.online || (mode === 'upload' ? !file : !address.trim())" submit @cancel="$emit('back')">
      {{ t('admin.prepareImport') }}
    </FormActions>
  </form>
</template>
