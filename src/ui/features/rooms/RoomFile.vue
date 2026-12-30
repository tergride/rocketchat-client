<script setup lang="ts">
import { ref } from 'vue'
import { Trash2 } from '@lucide/vue'
import { t } from '@/i18n'
import { problem } from '@/domain/errors'
import type { Attachment } from '@/domain/model'
import type { Workspace } from '@/app/sessions/workspace'
import { DialogFrame, FormActions, IconButton, Notice } from '@/ui/components'
import AttachmentView from '@/ui/shared/AttachmentView.vue'
import { fullTime } from '@/ui/shared/format'

const { ws, file, rid } = defineProps<{ ws: Workspace; file: Attachment; rid: string; gallery: Attachment[] }>()
const emit = defineEmits<{ removed: [file: Attachment] }>()
const confirming = ref(false)
const busy = ref(false)
const error = ref('')
async function remove() {
  if (busy.value || !ws.online || ws.room?.id !== rid) return
  busy.value = true
  try {
    await ws.actions.removeFile(rid, file)
    confirming.value = false
    emit('removed', file)
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
</script>

<template>
  <div class="room-file">
    <AttachmentView :ws="ws" :rid="rid" :file="file" :gallery="gallery" compact/>
    <div class="meta flex">
      <span class="help grow">{{ [file.uploader?.name, file.uploadedAt && fullTime(file.uploadedAt)].filter(Boolean).join(' · ') }}</span>
      <IconButton v-if="ws.actions.canRemoveFile(rid, file)" :disabled="!ws.online" :label="t('rooms.removeFile', { name: file.name })"
        @click="confirming = true"><Trash2 class="sm"/></IconButton>
    </div>
    <DialogFrame v-if="confirming" :title="t('rooms.removeFile', { name: file.name })" @close="!busy && (confirming = false)">
      <div class="stack">
        <Notice tone="warning">{{ t('rooms.fileWarning') }}</Notice>
        <Notice v-if="error" tone="error">{{ error }}</Notice>
        <FormActions :busy="busy" destructive @confirm="remove" @cancel="confirming = false">{{ t('rooms.deleteMessage') }}</FormActions>
      </div>
    </DialogFrame>
  </div>
</template>

<style scoped>
.room-file { margin-block: var(--space-12); }
.meta { gap: var(--space-8); margin-top: var(--space-4); }
</style>
