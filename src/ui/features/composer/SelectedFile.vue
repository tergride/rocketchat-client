<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Pencil, X } from '@lucide/vue'
import { t } from '@/i18n'
import { ActionButton, DialogFrame, FormActions, IconButton, Notice, TextArea, TextField } from '@/ui/components'
import { editFile, previewableImage, validFilename, type ComposedFile } from '@/domain/upload'
import { outgoingFilename } from '@/domain/outbox'
import { sizeLabel } from '@/ui/shared/format'

const { file, disabled, limit, plain } = defineProps<{ file: ComposedFile; disabled: boolean; limit: number; plain: boolean }>()
const emit = defineEmits<{ remove: []; update: [file: ComposedFile] }>()
const editing = ref(false)
const source = ref('')
const name = ref('')
const description = ref('')
const current = computed(() => outgoingFilename(file, t('common.attachment')))
const valid = computed(() => validFilename(name.value, current.value))
const tooLong = computed(() => limit > 0 && description.value.trim().length > limit)
function clear() {
  if (source.value) URL.revokeObjectURL(source.value)
  source.value = ''
}
watch(() => file, value => {
  clear()
  if (previewableImage(value)) source.value = URL.createObjectURL(value)
}, { immediate: true })
onBeforeUnmount(clear)

function edit() {
  name.value = current.value
  description.value = file.description ?? ''
  editing.value = true
}
function save() {
  if (!valid.value || disabled || tooLong.value) return
  emit('update', editFile(file, name.value, plain ? '' : description.value))
  editing.value = false
}
</script>

<template>
  <div class="selected-file">
    <ActionButton variant="plain" :aria-label="t('chat.editAttachment', { name: current })" :disabled="disabled" @click="edit">
      <img v-if="source" :src="source" alt=""/>
      <span class="grow">
        <b class="clip">{{ current }}</b>
        <span class="clip">{{ file.description || sizeLabel(file.size) }}</span>
      </span>
      <Pencil class="sm"/>
    </ActionButton>
    <IconButton :label="t('chat.removeFile')" :disabled="disabled" @click="emit('remove')"><X class="sm"/></IconButton>
    <DialogFrame v-if="editing" :title="t('chat.attachmentDetails')" @close="editing = false">
      <form class="stack" @submit.prevent="save">
        <img v-if="source" class="preview" :src="source" :alt="current"/>
        <TextField v-model="name" :label="t('chat.filename')" :hint="sizeLabel(file.size)" data-focus maxlength="255"/>
        <Notice v-if="!valid" tone="warning">{{ t('chat.invalidFilename') }}</Notice>
        <Notice v-if="plain" tone="warning">{{ t('chat.noFileDescription') }}</Notice>
        <template v-else>
          <label class="stack">{{ t('chat.fileDescription') }}
            <TextArea v-model="description" :label="t('chat.fileDescription')" :rows="3"/>
          </label>
          <Notice v-if="tooLong" tone="warning">{{ t('errors.textLength') }}</Notice>
        </template>
        <FormActions submit :disabled="disabled || !valid || tooLong" @cancel="editing = false">{{ t('common.save') }}</FormActions>
      </form>
    </DialogFrame>
  </div>
</template>

<style scoped>
.selected-file { display: flex; align-items: center; max-width: min(100%, 300px); border-radius: var(--radius-control);
  background: var(--fill); font-size: var(--text-caption); }
.selected-file .plain { text-align: left; min-width: 0; gap: var(--space-8); padding: var(--space-6); }
.selected-file .plain:hover { background: var(--hover); }
.selected-file img { width: var(--control-md); height: var(--control-md); object-fit: cover; border-radius: var(--radius-inline); }
.selected-file .clip { display: block; }
.selected-file .grow span { color: var(--secondary); }
.preview { margin-inline: auto; max-height: min(40dvh, 360px); max-width: 100%; object-fit: contain; border-radius: var(--radius-control); }
</style>
