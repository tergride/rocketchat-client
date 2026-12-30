<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { ArrowLeft, ImagePlus } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { checkWorkspaceImage, type WorkspaceImage } from '@/domain/admin/assets'
import type { Setting, SettingsApi } from '@/domain/admin/settings'
import { ClientError } from '@/domain/errors'
import { ActionButton, FilePicker, Notice, Spinner } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import ConfirmOperation from './ConfirmOperation.vue'

const { ws, api, item, asset, editable } = defineProps<{
  ws: Workspace; api: SettingsApi; item: Setting; asset: WorkspaceImage; editable: boolean
}>()
const emit = defineEmits<{ back: []; saved: [] }>()
const { run, current, busy, error } = useWorkspaceTask(ws)
const picker = ref<InstanceType<typeof FilePicker>>()
const pending = ref<'replace' | 'restore'>()
const preview = ref('')
const draft = shallowRef<{ file: File; url: string }>()
const controller = new AbortController()
const formats = computed(() => asset.extensions.map(ext => '.' + ext).join(', '))
const size = computed(() => asset.width || asset.height ? (asset.width ?? '…') + ' × ' + (asset.height ?? '…') : '')
const restoring = computed(() => pending.value === 'restore')

function discard() {
  pending.value = undefined
  if (draft.value) URL.revokeObjectURL(draft.value.url)
  draft.value = undefined
}

onScopeDispose(() => {
  controller.abort()
  if (preview.value) URL.revokeObjectURL(preview.value)
  discard()
})
watch(() => editable, value => { if (!value) discard() })

async function decode(file: Blob) {
  const url = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = url
    await image.decode()
    return { url, width: image.naturalWidth, height: image.naturalHeight }
  } catch {
    URL.revokeObjectURL(url)
    throw new ClientError('invalid', 'admin.assetInvalid')
  }
}

onMounted(() => {
  const path = asset.url || asset.original
  if (!path) return
  void run(async () => {
    const file = await ws.client.asset(path, 16 * 1024 * 1024, { signal: controller.signal })
    const { url } = await decode(file)
    if (current()) preview.value = url
    else URL.revokeObjectURL(url)
  })
})

function choose([input]: File[]) {
  if (!input || busy.value || !editable) return
  discard()
  void run(async () => {
    const file = checkWorkspaceImage(asset, input, ws.server.maxFile)
    const { width, height, url } = await decode(file)
    if (!current() || !editable) { URL.revokeObjectURL(url); return }
    if (asset.width && asset.width !== width || asset.height && asset.height !== height) {
      URL.revokeObjectURL(url)
      error.value = t('admin.assetDimensions', { size: size.value })
      return
    }
    draft.value = { file, url }
  })
}

async function apply() {
  if (!editable || !pending.value || !current() || (restoring.value ? !asset.url : !draft.value)) throw new ClientError('denied')
  await api.image(item, restoring.value ? undefined : draft.value?.file)
}
</script>

<template>
  <ConfirmOperation v-if="pending" :ws="ws" :target="item.id" :destructive="restoring" :execute="apply"
    :title="t(restoring ? 'admin.assetRestore' : 'admin.assetApply')" :description="t('admin.assetEffect')"
    @cancel="pending = undefined" @done="emit('saved')">
    <img v-if="draft && !restoring" :src="draft.url" :alt="draft.file.name"/>
  </ConfirmOperation>
  <section v-else class="stack">
    <ActionButton variant="link" class="back" @click="emit('back')"><ArrowLeft class="sm"/>{{ t('admin.back') }}</ActionButton>
    <div><h4>{{ item.label }}</h4><p class="help">{{ item.id }}</p></div>
    <Spinner v-if="busy" :label="t('common.loadingLabel')"/>
    <img v-else-if="draft || preview" :src="draft?.url || preview" :alt="draft?.file.name || item.label"/>
    <p v-else-if="!error" class="help">{{ t('admin.assetEmpty') }}</p>
    <p v-if="draft" class="filename"><bdi>{{ draft.file.name }}</bdi></p>
    <p class="help">{{ [formats, size].filter(Boolean).join(' · ') }}</p>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <template v-if="editable">
      <FilePicker ref="picker" :accept="formats" @pick="choose"/>
      <div class="actions">
        <ActionButton :disabled="busy" @click="picker?.open()"><ImagePlus class="sm"/>{{ t('admin.assetChoose') }}</ActionButton>
        <template v-if="draft">
          <ActionButton @click="discard">{{ t('common.cancel') }}</ActionButton>
          <ActionButton variant="primary" @click="pending = 'replace'">{{ t('common.save') }}</ActionButton>
        </template>
        <ActionButton v-else-if="asset.url" :disabled="busy" variant="danger" @click="pending = 'restore'">{{ t('admin.assetRestore') }}</ActionButton>
      </div>
    </template>
    <Notice v-else>{{ t('admin.assetView') }}</Notice>
  </section>
</template>

<style scoped>
img { display: block; max-width: 100%; max-height: 28dvh; margin-inline: auto; object-fit: contain; border-radius: var(--radius-control); }
.filename { overflow-wrap: anywhere; }
</style>
