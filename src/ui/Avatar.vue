<script lang="ts">
const cache = new WeakMap<Workspace, Map<string, Promise<Blob | undefined>>>()
</script>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Workspace } from '../app/workspace'
import { colorFor, initials, presenceLabel } from './format'
import Portrait from '../demo/Portrait.vue'

const props = defineProps<{
  ws?: Workspace; username?: string; name: string; size?: 'small' | 'list' | 'large'; presence?: boolean; square?: boolean
}>()
const source = ref('')
const status = computed(() => props.username && props.ws?.state.profiles.get(props.username)?.status)
watch(() => [props.username, props.ws?.online] as const, async ([username, online], _, cleanup) => {
  source.value = ''
  const ws = props.ws
  if (!ws || !username || ws.demo || !online || username.includes('/')) return
  let cancelled = false
  let href = ''
  cleanup(() => { cancelled = true; if (href) URL.revokeObjectURL(href) })
  const store = cache.get(ws) ?? new Map<string, Promise<Blob | undefined>>()
  cache.set(ws, store)
  if (!store.has(username)) {
    if (store.size >= 160) store.delete(store.keys().next().value!)
    store.set(username, ws.client.asset('/avatar/' + encodeURIComponent(username) + '?size=96', 768000)
      .catch(() => undefined))
  }
  const image = await store.get(username)
  if (!cancelled && image?.type.startsWith('image/')) {
    href = URL.createObjectURL(image)
    source.value = href
  }
}, { immediate: true })
</script>

<template>
  <span class="avatar" :class="[size, { square }]" :style="{ '--bg': colorFor(name) }">
    <span class="photo">
      <Portrait v-if="ws?.demo && username" :username="username" />
      <img v-else-if="source" :src="source" alt="" @error="source = ''" />
      <span v-else aria-hidden="true">{{ initials(name) }}</span>
    </span>
    <span v-if="presence && status" class="presence" :class="status" :title="presenceLabel[status]" :aria-label="presenceLabel[status]" />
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
  background: var(--bg); letter-spacing: -.03em; }
.photo img,.photo svg { width: 100%; height: 100%; object-fit: cover; }
.square .photo { border-radius: var(--radius-surface); }
.presence { position: absolute; bottom: -1px; right: -1px; width: 32%; height: 32%; border-radius: var(--radius-circle);
  border: 2px solid var(--badge-bg, var(--canvas)); background: var(--presence-offline); }
.presence.online { background: var(--online); }
.presence.busy { background: var(--presence-busy); }
.presence.away { background: var(--presence-away); }
</style>
