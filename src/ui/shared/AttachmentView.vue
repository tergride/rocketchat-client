<script setup lang="ts">
import { t } from '@/i18n'
import { IconButton, Spinner } from '@/ui/components'
import { computed, onMounted, onBeforeUnmount, ref, shallowRef } from 'vue'
import { Download, FileText, Image, Music, Play, X, ZoomIn } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import { attachment, cachedAttachment, saveAttachment, thumbnail } from '@/app/messages/media'
import { deviceStatus } from '@/platform/device'
import type { Attachment } from '@/domain/model'
import { sizeLabel } from './format'
import { canDownload } from '@/domain/settings'
import { problem } from '@/domain/errors'
import { useAndroidBack } from '@/platform/androidBack'

const app = useClient()

const props = defineProps<{ ws: Workspace; rid: string; file: Attachment; compact?: boolean }>()
const holder = ref<HTMLElement>()
const viewer = ref<HTMLDialogElement>()
const viewing = ref(false)
useAndroidBack(() => viewing.value, 8, () => viewer.value?.close())
const source = ref('')
const data = shallowRef<Blob>()
const busy = ref(false)
const failed = ref(false)
const preview = ref('')
const kind = computed(() => props.file.kind)
const inline = computed(() => !!source.value && !props.compact && ['image', 'video', 'audio'].includes(kind.value))
let observer: IntersectionObserver | undefined
let closed = false

async function load(auto = false) {
  if (busy.value || data.value || closed) return
  const file = props.file
  busy.value = true
  failed.value = false
  try {
    let blob: Blob | undefined
    const rules = app.preferences.loading[(await deviceStatus()).network]
    if (closed) return
    if (auto && (props.compact || !canDownload(rules, file.kind, file.size))) {
      if (file.kind !== 'document') blob = await cachedAttachment(props.ws, props.rid, file)
      if (!blob && file.thumb && rules.thumbnail) {
        const small = await thumbnail(props.ws, props.rid, file, rules.thumbnail).catch(() => undefined)
        if (small && !closed) preview.value = URL.createObjectURL(small)
      }
    } else blob = await attachment(props.ws, props.rid, file, auto, rules[file.kind])
    if (closed || !blob || props.ws.closedSession || !props.ws.findRoom(props.rid)) return
    data.value = blob
    app.scheduleTrim()
    if (file.kind !== 'document') source.value = URL.createObjectURL(blob)
  } catch (error) {
    failed.value = true
    if (!auto) app.notice(problem(error).key)
  } finally { busy.value = false }
}

async function save() {
  if (closed || busy.value) return
  busy.value = true
  try {
    if (await saveAttachment(props.ws, props.rid, props.file, data.value)) app.notice('chat.saved')
    app.scheduleTrim()
  } catch (error) {
    if (!closed) app.notice(problem(error).key)
  } finally { busy.value = false }
}

function previewFailed() {
  URL.revokeObjectURL(source.value)
  source.value = ''
  data.value = undefined
  failed.value = true
}

async function open() {
  if (kind.value === 'document') { await save(); return }
  await load()
  if (source.value && (kind.value === 'image' || props.compact) && viewer.value) {
    viewer.value.showModal()
    viewing.value = true
  }
}

onMounted(() => {
  if (!holder.value || props.compact) return
  observer = new IntersectionObserver(entries => {
    if (!entries.some(e => e.isIntersecting)) return
    observer?.disconnect()
    void load(true)
  }, { rootMargin: '220px' })
  observer.observe(holder.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  closed = true
  if (source.value) URL.revokeObjectURL(source.value)
  if (preview.value) URL.revokeObjectURL(preview.value)
})
</script>

<template>
  <div ref="holder" class="file" :class="{ picture: inline && kind === 'image', compact }">
    <template v-if="inline">
      <button v-if="kind === 'image'" class="image" :aria-label="t('chat.viewFile', { name: file.name })" @click="open">
        <img :src="source" :alt="file.name" @error="previewFailed" /><span><ZoomIn/></span>
      </button>
      <video v-else-if="kind === 'video'" controls playsinline :src="source"/>
      <audio v-else controls :src="source"/>
    </template>
    <template v-else>
      <button class="info" :disabled="busy" @click="open">
        <img v-if="preview" class="file-icon thumb" :src="preview" :alt="t('chat.thumbnail')"/>
        <span v-else class="file-icon"><Spinner v-if="busy"/><Image v-else-if="kind === 'image'"/><Play v-else-if="kind === 'video'"/><Music v-else-if="kind === 'audio'"/><FileText v-else/></span>
        <span class="grow"><b class="clip">{{ file.name }}</b><span class="help">{{ failed ? t('chat.retryDownload') : busy ? t('common.loading') : file.size ? sizeLabel(file.size) : t('chat.openFile') }}</span></span>
      </button>
    </template>
    <IconButton class="save" :label="t('chat.saveFile')" :disabled="busy" @click="save"><Download/></IconButton>
    <dialog ref="viewer" :aria-label="file.name" @click.self="viewer?.close()" @close="viewing = false">
      <div class="viewer-tools flex">
        <b class="grow clip">{{ file.name }}</b>
        <IconButton :label="t('common.save')" @click="save"><Download/></IconButton>
        <IconButton :label="t('common.close')" @click="viewer?.close()"><X/></IconButton>
      </div>
      <img v-if="kind === 'image' && source" :src="source" :alt="file.name"/>
      <video v-else-if="kind === 'video' && source && compact" :src="source" controls playsinline/>
      <audio v-else-if="kind === 'audio' && source && compact" :src="source" controls/>
    </dialog>
  </div>
</template>

<style scoped>
.file { display: flex; position: relative; align-items: center; gap: var(--space-4); width: min(100%, 360px);
  padding: var(--space-8); margin: var(--space-8) 0 var(--space-2); border-radius: var(--radius-surface);
  background: var(--fill); }
.file.compact { margin: var(--space-6) 0; }
.file.picture { width: fit-content; max-width: min(100%, 400px); padding: 0; overflow: hidden; }
.info { gap: var(--space-10); justify-content: flex-start; text-align: left; min-width: 0; flex: 1; }
.info b { font-size: var(--text-small); font-weight: var(--weight-action); }
.thumb { object-fit: cover; flex-shrink: 0; }
.file-icon { display: grid; place-items: center; width: 38px; height: 38px; border-radius: var(--radius-control);
  color: var(--accent-text); background: var(--accent-bg); }
.image { border-radius: inherit; position: relative; overflow: hidden; display: block; cursor: zoom-in; min-width: 0; }
.image img { display: block; max-width: 100%; max-height: 265px; object-fit: contain; }
.image span, .picture .save { position: absolute; right: var(--space-8); border-radius: var(--radius-control);
  width: 30px; height: 30px; background: var(--image-control); color: var(--on-solid); display: grid;
  place-items: center; opacity: 0; }
.image span { bottom: var(--space-8); }
.picture .save { top: var(--space-8); }
.picture:hover span,.picture:hover button,.picture:focus-within span,.picture:focus-within button { opacity: 1; }
.picture .save:hover { background: var(--image-control-hover); color: var(--on-solid); }
video,audio { max-width: calc(100% - 39px); min-width: 0; max-height: 310px; border-radius: var(--radius-control); }
dialog { background: transparent; padding: 0; border: 0; width: 100vw; max-width: 100vw; height: 100dvh;
  max-height: 100dvh; }
dialog[open] { display: grid; place-items: center; }
dialog::backdrop { background: var(--viewer-backdrop); }
dialog img,dialog video { max-width: 95vw; max-height: 82dvh; }
.viewer-tools { position: absolute; left: 0; top: var(--safe-top); right: 0; padding: var(--space-12) var(--space-20);
  color: var(--on-solid); }
.viewer-tools .icon { color: var(--on-solid); background: var(--overlay-control); }
@media (hover: none) { .picture .save { opacity: 1; } }
</style>
