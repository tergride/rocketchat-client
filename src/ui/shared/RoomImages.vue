<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Download, X } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { useAttachmentLoad } from '@/ui/composables/useAttachmentLoad'
import { saveAttachment } from '@/app/messages/media'
import { collectRemovedFiles, galleryImages, olderImages } from '@/domain/gallery'
import type { Attachment } from '@/domain/model'
import { problem } from '@/domain/errors'
import { ActionButton, DialogFrame, IconButton, ImageViewer, Notice, ProgressBar, Spinner } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

const props = defineProps<{ ws: Workspace; rid: string; file: Attachment; src: string; data: Blob; gallery?: Attachment[] }>()
const { ws, rid, file } = props
const emit = defineEmits<{ close: [] }>()
const app = useClient()
const { pending, percent, progress, fetchFile, cancel } = useAttachmentLoad()
const current = shallowRef(file)
const images = shallowRef<Attachment[]>([file])
const position = computed(() => images.value.findIndex(image => image.id === current.value.id))
const offset = ref<number>()
const busy = ref(false)
const saving = ref(false)
const error = ref('')
const failed = shallowRef<{ file: Attachment; direction: 1 | -1 }>()
const removed = new Set<string>()
let closed = false
let url = ''
let content: Blob | undefined
const source = ref(props.src)
const room = computed(() => ws.findRoom(rid))
const allowed = (image: Attachment) => !closed && !ws.closedSession && app.active === ws && !!room.value &&
  (!image.id || !removed.has(image.id)) && (!image.encryption || room.value.keyState === 'ready')
const previous = computed(() => position.value + 1 < images.value.length || offset.value !== undefined)
const next = computed(() => position.value > 0)
const canSkip = computed(() => {
  const item = failed.value
  if (!item) return false
  const index = images.value.indexOf(item.file)
  return index !== -1 && (item.direction === 1 ? index + 1 < images.value.length || offset.value !== undefined : index > 0)
})

watch(() => ws.feeds.get(rid), (messages, old) => {
  const size = removed.size
  collectRemovedFiles(removed, messages, old)
  if (removed.size === size) return
  if (pending.value?.id && removed.has(pending.value.id)) cancel()
  if (current.value.id && removed.has(current.value.id)) return emit('close')
  images.value = images.value.filter(image => !image.id || !removed.has(image.id))
  if (failed.value && !images.value.includes(failed.value.file)) {
    failed.value = undefined
    error.value = ''
  }
}, { immediate: true })
watch([room, () => room.value?.keyState, () => props.file.url, () => ws.state.current], () => {
  if (!allowed(current.value) || props.file.url !== file.url || ws.state.current !== rid) emit('close')
})

async function extend(start: number) {
  if (!room.value || !file.id || !ws.client.images || !ws.online) {
    offset.value = undefined
    return
  }
  const page = await ws.client.images(room.value, file.id, start)
  if (!allowed(current.value)) return
  const updated = galleryImages([...images.value, ...page.files], removed)
  offset.value = page.next
  images.value = updated
}

onMounted(async () => {
  if (!file.id || !allowed(file)) return
  const local = olderImages(file, ws.feeds.get(rid), props.gallery)
  if (room.value?.encrypted || file.encryption || !ws.online || !ws.client.images) {
    images.value = galleryImages([file, ...local], removed)
    return
  }
  try {
    await extend(0)
  } catch (issue) {
    if (!allowed(file)) return
    if (problem(issue).reason === 'expired') ws.error(issue)
    else if (problem(issue).reason !== 'denied') images.value = galleryImages([file, ...local], removed)
  }
})

function release() {
  if (url) URL.revokeObjectURL(url)
  url = ''
  content = undefined
}

async function move(delta: 1 | -1, from = current.value) {
  if (busy.value || saving.value || !allowed(current.value)) return
  busy.value = true
  error.value = ''
  failed.value = undefined
  let candidate = ''
  let target: Attachment | undefined
  try {
    if (delta === 1 && from === images.value.at(-1) && offset.value !== undefined) await extend(offset.value)
    const index = images.value.indexOf(from)
    if (index === -1) return
    target = images.value[index + delta]
    if (!target || !allowed(target)) return
    const blob = target.id === file.id ? props.data : await fetchFile(ws, rid, target)
    if (!allowed(target)) return
    if (target.id !== file.id) {
      candidate = URL.createObjectURL(blob)
      const image = new Image()
      image.src = candidate
      await image.decode()
      if (!allowed(target)) return
    }
    release()
    url = candidate
    candidate = ''
    source.value = url || props.src
    current.value = target
    content = blob
    app.scheduleTrim()
  } catch (issue) {
    if (!closed && problem(issue).reason !== 'cancel' && (!target || allowed(target))) {
      if (target) failed.value = { file: target, direction: delta }
      const failure = problem(issue)
      if (failure.reason === 'expired') ws.error(issue)
      error.value = t(failure.reason === 'offline' ? 'errors.downloadOffline' : 'chat.galleryFailure')
    }
  } finally {
    if (candidate) URL.revokeObjectURL(candidate)
    busy.value = false
  }
}

async function save() {
  if (busy.value || saving.value || !allowed(current.value)) return
  failed.value = undefined
  error.value = ''
  saving.value = true
  try {
    if (await saveAttachment(ws, rid, current.value, content ?? props.data)) app.notice('chat.saved')
  } catch (issue) {
    if (!closed) error.value = t(problem(issue).key)
  } finally { saving.value = false }
}

onBeforeUnmount(() => {
  closed = true
  release()
})
</script>

<template>
  <DialogFrame viewer :title="current.name" @close="emit('close')">
    <template #actions>
      <span v-if="progress" class="transfer clip">{{ progress }}</span>
      <Spinner v-else-if="busy || saving" :label="t('common.loadingLabel')"/>
      <IconButton v-if="pending" :label="t('chat.cancelDownload', { name: pending.name })" @click="cancel"><X/></IconButton>
      <IconButton v-else :label="t('common.save')" :disabled="busy || saving" @click="save"><Download/></IconButton>
    </template>
    <div class="gallery">
      <ProgressBar v-if="pending" class="download" :value="percent" :value-text="progress" :label="t('chat.receiving', { name: pending.name })"/>
      <Notice v-if="error" tone="error">
        {{ error }}
        <ActionButton v-if="canSkip && failed" variant="link" @click="move(failed.direction, failed.file)">
          {{ t('chat.skipImage') }}
        </ActionButton>
      </Notice>
      <ImageViewer :src="source" :label="current.name" :previous="previous" :next="next" :busy="busy || saving"
        @previous="move(1)" @next="move(-1)" @close="emit('close')"/>
    </div>
  </DialogFrame>
</template>

<style scoped>
.transfer { max-width: 32vw; font-size: var(--text-small); font-variant-numeric: tabular-nums; }
.download { position: absolute; inset: 0 0 auto; z-index: 1; pointer-events: none; }
.gallery { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; min-width: 0; }
</style>
