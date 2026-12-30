<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, DialogFrame, IconButton, MediaPlayer, ProgressBar, Spinner } from '@/ui/components'
import { computed, defineAsyncComponent, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Download, FileText, Image, Music, Play, X, ZoomIn } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import { useAttachmentLoad } from '@/ui/composables/useAttachmentLoad'
import { cachedAttachment, saveAttachment, thumbnail } from '@/app/messages/media'
import { deviceStatus } from '@/platform/device'
import type { Attachment } from '@/domain/model'
import { textFormat } from '@/domain/text-document'
import { sizeLabel } from './format'
import { canDownload } from '@/domain/settings'
import { problem } from '@/domain/errors'

const RoomImages = defineAsyncComponent(() => import('./RoomImages.vue'))
const TextDocument = defineAsyncComponent(() => import('../features/messages/TextDocument.vue'))
const app = useClient()
const { pending, percent, progress, fetchFile, cancel } = useAttachmentLoad()

const props = defineProps<{ ws: Workspace; rid: string; file: Attachment; compact?: boolean; gallery?: Attachment[] }>()
const emit = defineEmits<{ retain: [active: boolean] }>()
const holder = ref<HTMLElement>()
const viewing = ref(false)
const source = ref('')
const data = shallowRef<Blob>()
const busy = ref(false)
const failed = ref(false)
const preview = ref('')
const kind = computed(() => props.file.kind)
const expanded = ref(false)
const collapsed = computed(() => props.ws.account.preferences.collapseMediaByDefault && !expanded.value)
const inline = computed(() => !!source.value && !props.compact && !collapsed.value && ['image', 'video', 'audio'].includes(kind.value))
const visible = ref(false)
const picture = computed(() => !props.compact && !collapsed.value && kind.value === 'image')
const format = computed(() => textFormat(props.file))
const description = computed(() => {
  if (failed.value) return t('chat.retryDownload')
  if (busy.value) return progress.value || t('common.loading')
  const size = props.file.size ? sizeLabel(props.file.size) : ''
  if (!format.value) return size || t('chat.openFile')
  return [t(format.value === 'markdown' ? 'chat.openMarkdown' : 'chat.openText'), size].filter(Boolean).join(' · ')
})
const movie = computed(() => !props.compact && !collapsed.value && kind.value === 'video')
const measuredRatio = ref(0)
function measure(event: Event) {
  const img = event.currentTarget
  if (img instanceof HTMLImageElement && img.naturalWidth && img.naturalHeight) {
    measuredRatio.value = img.naturalWidth / img.naturalHeight
  }
}
const frame = computed(() => {
  if (!picture.value) return
  const dimensions = props.file.dimensions
  const ratio = measuredRatio.value || (dimensions ? dimensions.width / dimensions.height : 16 / 9)
  const width = Math.max(1, Math.min(Math.max(132, dimensions?.width ?? 320), 400, 265 * ratio))
  return { '--picture-width': width + 'px', '--picture-ratio': ratio }
})
let observer: IntersectionObserver | undefined
let closed = false
let delay: ReturnType<typeof setTimeout> | undefined
let loadingPreview: AbortController | undefined

async function loadPreview(file: Attachment, limit: number) {
  if (loadingPreview || preview.value || closed || source.value || !limit) return
  loadingPreview = new AbortController()
  try {
    const small = await thumbnail(props.ws, props.rid, file, limit, { signal: loadingPreview.signal })
    if (small && !closed && !source.value && props.file.url === file.url && !props.ws.closedSession && props.ws.findRoom(props.rid)) {
      preview.value = URL.createObjectURL(small)
      app.scheduleTrim()
    }
  } catch { /* The full attachment remains available if a thumbnail is missing. */ }
  finally { loadingPreview = undefined }
}

const limitEmbeds = computed(() => !props.file.id && app.ui.compact && props.ws.account.preferences.saveMobileBandwidth)

async function load(auto = false) {
  if (busy.value || data.value || closed) return
  if (auto && (collapsed.value || limitEmbeds.value || kind.value === 'image' && !props.ws.account.preferences.autoImageLoad)) return
  const file = props.file
  busy.value = true
  failed.value = false
  try {
    let blob: Blob | undefined
    const rules = app.preferences.loading[(await deviceStatus()).network]
    if (closed) return
    if (auto && (props.compact || !canDownload(rules, file.kind, file.size))) {
      if (file.kind !== 'document') blob = await cachedAttachment(props.ws, props.rid, file)
      if (!blob && (file.thumb || movie.value)) void loadPreview(file, rules.thumbnail)
    } else blob = await fetchFile(props.ws, props.rid, file, auto, rules[file.kind])
    if (closed || !blob || props.ws.closedSession || !props.ws.findRoom(props.rid)) return
    loadingPreview?.abort()
    data.value = blob
    app.scheduleTrim()
    if (file.kind !== 'document') source.value = URL.createObjectURL(blob)
  } catch (error) {
    if (closed || problem(error).reason === 'cancel') return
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

function clearPreview() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
}

function previewFailed() {
  URL.revokeObjectURL(source.value)
  source.value = ''
  measuredRatio.value = 0
  data.value = undefined
  failed.value = true
}

function closeView() {
  viewing.value = false
  emit('retain', false)
}

async function open() {
  if (kind.value === 'document' && !format.value) { await save(); return }
  expanded.value = true
  const dialog = format.value || kind.value === 'image' || props.compact
  if (dialog) emit('retain', true)
  try {
    await load()
    if (dialog && !closed) viewing.value = !!(format.value ? data.value : source.value)
  } finally {
    if (dialog && !viewing.value) emit('retain', false)
  }
}

watch(() => [props.ws.online, collapsed.value, props.ws.account.preferences.autoImageLoad, limitEmbeds.value], ([online]) => {
  if (online && visible.value && !source.value) void load(true)
})
onMounted(() => {
  if (!holder.value || props.compact) return
  observer = new IntersectionObserver(entries => {
    const entry = entries.at(-1)
    clearTimeout(delay)
    if (!entry?.isIntersecting || movie.value && entry.intersectionRatio < 0.01) return
    const reveal = () => {
      observer?.disconnect()
      visible.value = true
      void load(true)
    }
    // Virtualized rows can cross the viewport briefly during measurement.
    if (movie.value) delay = setTimeout(reveal, 350)
    else reveal()
  }, movie.value ? { threshold: 0.01 } : { rootMargin: '220px' })
  observer.observe(holder.value)
})
onBeforeUnmount(() => {
  clearTimeout(delay)
  observer?.disconnect()
  if (viewing.value) closeView()
  closed = true
  loadingPreview?.abort()
  if (source.value) URL.revokeObjectURL(source.value)
  clearPreview()
})
</script>

<template>
  <div ref="holder" class="file" :class="{ picture, movie, compact, sized: !!file.dimensions, loaded: !!measuredRatio }" :style="frame">
    <template v-if="inline">
      <ActionButton variant="plain" v-if="kind === 'image'" class="image" :aria-label="t('chat.viewFile', { name: file.name })" @click="open">
        <img :src="source" :alt="file.name" @load="measure" @error="previewFailed" /><span><ZoomIn/></span>
      </ActionButton>
      <MediaPlayer v-else :poster="preview" :key="source" :label="file.name" :src="source" :video="kind === 'video'">
        <template #actions>
          <IconButton :label="t('chat.saveFile')" :disabled="busy" @click="save"><Download/></IconButton>
        </template>
      </MediaPlayer>
    </template>
    <ActionButton v-else-if="picture || movie" variant="plain" class="placeholder" :disabled="busy" @click="open">
      <span class="poster">
        <img v-if="preview" :src="preview" :alt="t('chat.thumbnail')" @error="clearPreview"/>
        <span class="file-icon"><Spinner v-if="busy"/><Download v-else-if="picture || !preview"/><Play v-else/></span>
      </span>
      <span class="caption">
        <b class="clip">{{ file.name }}</b>
        <span v-if="progress" class="help clip">{{ progress }}</span>
        <span v-else class="help">{{ failed ? t('chat.retryDownload') : busy ? t('common.loading') : t('chat.loadMedia') }}{{ file.size ? ' · ' + sizeLabel(file.size) : '' }}</span>
      </span>
    </ActionButton>
    <template v-else>
      <ActionButton variant="plain" class="info" :disabled="busy" @click="open">
        <img v-if="preview" class="file-icon thumb" :src="preview" :alt="t('chat.thumbnail')"/>
        <span v-else class="file-icon"><Spinner v-if="busy"/><Image v-else-if="kind === 'image'"/><Play v-else-if="kind === 'video'"/><Music v-else-if="kind === 'audio'"/><FileText v-else/></span>
        <span class="grow"><b class="clip">{{ file.name }}</b><span class="help clip">{{ description }}</span></span>
      </ActionButton>
    </template>
    <ProgressBar v-if="pending" class="download" :value="percent" :value-text="progress" :label="t('chat.receiving', { name: pending.name })"/>
    <IconButton v-if="pending" class="save stop" :label="t('chat.cancelDownload', { name: file.name })" @click="cancel"><X/></IconButton>
    <IconButton v-else-if="!movie || !inline" class="save" :label="t('chat.saveFile')" :disabled="busy" @click="save"><Download/></IconButton>
    <DialogFrame v-if="viewing && format && data" wide :title="file.name" @close="closeView">
      <template #actions>
        <IconButton :label="t('chat.saveFile')" :disabled="busy" @click="save"><Download/></IconButton>
      </template>
      <TextDocument :format="format" :data="data" :ws="ws"/>
    </DialogFrame>
    <RoomImages v-else-if="viewing && source && data && kind === 'image'" :ws="ws" :rid="rid" :file="file"
      :src="source" :data="data" :gallery="gallery" @close="closeView"/>
    <DialogFrame v-else-if="viewing && source" viewer :title="file.name" @close="closeView">
      <template v-if="kind !== 'video'" #actions>
        <IconButton :label="t('common.save')" :disabled="busy" @click="save"><Download/></IconButton>
      </template>
      <MediaPlayer class="expanded" :label="file.name" :src="source" :video="kind === 'video'">
        <template #actions>
          <IconButton :label="t('chat.saveFile')" :disabled="busy" @click="save"><Download/></IconButton>
        </template>
      </MediaPlayer>
    </DialogFrame>
  </div>
</template>

<style scoped>
.file { display: flex; position: relative; align-items: center; gap: var(--space-4); width: min(100%, 360px);
  padding: var(--space-8); margin: var(--space-8) 0 var(--space-2); border-radius: var(--radius-surface);
  background: var(--fill); }
.file .download { position: absolute; inset: auto var(--space-4) 0; pointer-events: none; }
.file :is(.placeholder,.info):disabled { opacity: 1; }
.file .help { font-variant-numeric: tabular-nums; }
.file.compact { margin: var(--space-6) 0; }
.file.picture:not(.loaded,.sized):has(.placeholder) { min-height: min(88px, var(--picture-width)); }
.file.picture { min-height: 0; width: min(100%, var(--picture-width)); aspect-ratio: var(--picture-ratio); padding: 0; overflow: hidden; }
.file.movie { width: min(100%, 420px); }
.file.movie:has(.video) { background: transparent; padding: 0; }
.placeholder { min-width: 0; flex: 1; flex-direction: column; container-type: inline-size; }
.poster { position: relative; display: grid; width: 100%; aspect-ratio: 16 / 9; place-items: center;
  border-radius: var(--radius-control); overflow: hidden; background: var(--canvas); }
.movie .poster { background: linear-gradient(140deg, var(--accent-bg), var(--canvas)); }
.movie .poster:not(:has(img)) .file-icon { color: var(--accent-text); background: var(--canvas); border-radius: var(--radius-circle);
  width: 48px; height: 48px; box-shadow: var(--shadow-selected); }
.movie .placeholder:hover:not(:disabled) .poster:not(:has(img)) .file-icon { color: var(--on-solid); background: var(--accent); }
.poster img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.poster .file-icon { position: relative; background: var(--image-control); color: var(--on-solid); }
.placeholder:hover:not(:disabled) .file-icon { background: var(--image-control-hover); }
.caption { display: grid; width: 100%; padding-inline: var(--space-8); font-size: var(--text-small); }
.movie .caption { align-content: center; height: calc(var(--control-md) + 1.5 * var(--text-caption)); }
@container (max-width: 300px) {
  .movie .caption { height: calc(var(--control-md) + var(--control-mini) + 1.5 * var(--text-caption)); }
}
.picture .placeholder, .picture .poster { height: 100%; width: 100%; aspect-ratio: auto; }
.picture .caption { position: absolute; bottom: 0; background: var(--image-control); color: var(--on-solid); }
.picture .help { color: inherit; }
.picture .poster { background: transparent; }
.info { gap: var(--space-10); justify-content: flex-start; text-align: left; min-width: 0; flex: 1; }
.info b { font-size: var(--text-small); font-weight: var(--weight-action); }
.thumb { object-fit: cover; flex-shrink: 0; }
.file-icon { display: grid; place-items: center; width: 38px; height: 38px; border-radius: var(--radius-control);
  color: var(--accent-text); background: var(--accent-bg); }
.image { width: 100%; height: 100%; border-radius: inherit; position: relative; overflow: hidden; display: block; cursor: zoom-in; min-width: 0; }
.image img { display: block; width: 100%; height: 100%; object-fit: contain; }
.image span, :is(.picture,.movie) :deep(.save) { position: absolute; right: var(--space-8); border-radius: var(--radius-control);
  width: 30px; height: 30px; background: var(--image-control); color: var(--on-solid); display: grid;
  place-items: center; opacity: 0; }
.picture.loaded { background: transparent; }
.image span { top: var(--space-8); right: calc(30px + var(--space-12)); pointer-events: none; }
:is(.picture,.movie) :deep(.save) { top: var(--space-8); transition: opacity var(--duration-appear) var(--ease-out); }
:is(.picture,.movie) :deep(.save.stop), .picture:is(:hover,:focus-within) .image span, :is(.picture,.movie):is(:hover,:focus-within) :deep(.save) { opacity: 1; }
:is(.picture,.movie) :deep(.save:hover) { background: var(--image-control-hover); color: var(--on-solid); }
.expanded { width: min(94vw, 820px); padding: var(--space-12); border-radius: var(--radius-surface);
  background: var(--canvas); }
.expanded:not(:fullscreen) :deep(video) { max-height: calc(100dvh - 200px); }
@media (hover: none) { :is(.picture,.movie) :deep(.save) { opacity: 1; } }
</style>
