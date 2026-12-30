<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ActionButton, DialogFrame, Hint, ImageViewer } from '@/ui/components'
import type { Workspace } from '@/app/sessions/workspace'
import { t } from '@/i18n'
import { colorFor, initials, presenceLabel } from './format'

const props = defineProps<{
  ws?: Workspace; username?: string; roomId?: string; tag?: string; name: string; size?: 'small' | 'list' | 'large'; presence?: boolean; square?: boolean; preview?: boolean; previewSource?: string
}>()
const source = ref('')
const photo = computed(() => props.previewSource || source.value)
const viewing = ref(false)
const label = computed(() => t('accounts.openPhoto', { name: props.name }))
watch(photo, () => { viewing.value = false })
const full = ref('')
watch(viewing, async (open, _, cleanup) => {
  full.value = ''
  const { ws, username, roomId, tag, previewSource } = props
  if (!open || !ws?.online || previewSource || !username && !(roomId && tag)) return
  let active = true
  let href = ''
  cleanup(() => {
    active = false
    if (href) URL.revokeObjectURL(href)
  })
  const blob = await ws.account.avatar(username || roomId!, roomId && tag ? { id: roomId, tag } : undefined, true)
  if (active && blob?.type.startsWith('image/')) {
    href = URL.createObjectURL(blob)
    full.value = href
  }
})
const status = computed(() => props.username && props.ws?.state.profiles.get(props.username)?.status)
const holder = ref<HTMLElement>()
const visible = ref(false)
let observer: IntersectionObserver | undefined
onMounted(() => {
  observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return
    observer?.disconnect()
    visible.value = true
  }, { rootMargin: '96px' })
  observer.observe(holder.value!)
})
onBeforeUnmount(() => observer?.disconnect())

watch([() => props.username, () => props.ws?.online, () => props.ws, visible, () => props.ws?.account.avatarVersion(props.username), () => props.roomId, () => props.tag], async ([username, online, ws, shown], _, cleanup) => {
  source.value = ''
  const room = props.roomId && props.tag ? { id: props.roomId, tag: props.tag } : undefined
  if (!shown || !ws || (!username && !room) || !online || username?.includes('/')) return
  let cancelled = false
  let href = ''
  cleanup(() => { cancelled = true; if (href) URL.revokeObjectURL(href) })
  const image = await ws.account.avatar(username || room!.id, room)
  if (!cancelled && image?.type.startsWith('image/')) {
    href = URL.createObjectURL(image)
    source.value = href
  }
}, { immediate: true })
</script>

<template>
  <span ref="holder" class="avatar" :class="[size, { square }]" :style="photo ? undefined : { '--bg': colorFor(name) }">
    <span class="photo">
      <ActionButton v-if="preview && photo" variant="plain" class="view-photo" :aria-label="label" @click.stop="viewing = true">
        <img :src="photo" alt="" @error="source = ''"/>
      </ActionButton>
      <img v-else-if="photo" :src="photo" alt="" @error="source = ''"/>
      <span v-else aria-hidden="true" :data-initials="initials(name)"/>
    </span>
    <Hint v-if="presence && status" :text="presenceLabel[status]">
      <span role="img" class="presence" :class="status" :aria-label="presenceLabel[status]"/>
    </Hint>
    <DialogFrame v-if="viewing && photo" viewer :title="name" @close="viewing = false">
      <ImageViewer :src="full || photo" :label="name" @close="viewing = false"/>
    </DialogFrame>
  </span>
</template>

<style scoped>
.avatar { display: inline-flex; position: relative; flex-shrink: 0; width: var(--avatar-size);
  height: var(--avatar-size); user-select: none; }
.avatar.small { --avatar-size: var(--avatar-small); }
.avatar.list { --avatar-size: var(--avatar-list); }
.avatar.large { --avatar-size: var(--avatar-large); }
.photo { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%;
  border-radius: var(--radius-circle); overflow: hidden;
  color: var(--on-solid); font-size: calc(var(--avatar-size) * .38); font-weight: var(--weight-bold); line-height: 1;
  background: var(--bg, transparent); letter-spacing: -.03em; }
.view-photo { width: 100%; height: 100%; cursor: zoom-in; border-radius: inherit; }
.view-photo:focus-visible { outline-offset: -3px; }
.photo [data-initials]::before { content: attr(data-initials); }
.photo img,.photo svg { width: 100%; height: 100%; object-fit: cover; }
.square .photo { border-radius: var(--radius-surface); }
.presence { position: absolute; bottom: -1px; right: -1px; width: 32%; height: 32%; border-radius: var(--radius-circle);
  border: 2px solid var(--badge-bg, var(--canvas)); background: var(--presence-offline); }
.presence.online { background: var(--online); }
.presence.busy { background: var(--presence-busy); }
.presence.away { background: var(--presence-away); }
</style>
