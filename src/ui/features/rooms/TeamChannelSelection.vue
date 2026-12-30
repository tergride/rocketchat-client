<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { Hash, LockKeyhole } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Room } from '@/domain/model'
import type { TeamMemberChannel } from '@/domain/room-settings'
import { problem } from '@/domain/errors'
import { ActionButton, CheckField, Notice, Spinner } from '@/ui/components'

const { ws, room, userId, purpose, disabled } = defineProps<{
  ws: Workspace
  room: Room
  userId: string
  purpose: 'leave' | 'remove' | 'delete'
  disabled: boolean
}>()
const selected = defineModel<TeamMemberChannel[]>({ required: true })
const channels = ref<TeamMemberChannel[]>([])
const more = ref<number>()
const busy = ref(false)
const error = ref('')
const eligible = computed(() => channels.value.filter(item => purpose === 'delete' || !item.lastOwner))
let closed = false
onBeforeUnmount(() => { closed = true })
onMounted(() => { void load() })

async function load(offset = 0) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const page = await ws.management.memberChannels(room, userId, purpose === 'delete', offset)
    if (closed) return
    const known = new Map((offset ? channels.value : []).map(item => [item.id, item]))
    for (const item of page.items) if (!known.has(item.id)) known.set(item.id, item)
    channels.value = [...known.values()]
    more.value = page.next
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
function toggle(item: TeamMemberChannel, checked: boolean) {
  const others = selected.value.filter(channel => channel.id !== item.id)
  selected.value = checked ? [...others, item] : others
}
</script>

<template>
  <div v-if="busy || error || channels.length || more" class="choices">
    <p class="help">{{ t(purpose === 'delete' ? 'rooms.keepChannels' : purpose === 'remove' ? 'rooms.alsoRemove' : 'rooms.alsoLeave') }}</p>
    <ActionButton v-if="purpose !== 'delete' && eligible.length > 1" small variant="link" :disabled="disabled"
      @click="selected = selected.length ? [] : [...eligible]">
      {{ t(selected.length ? 'rooms.deselectChannels' : 'rooms.selectChannels') }}
    </ActionButton>
    <div v-if="channels.length" class="channels scroll">
      <CheckField v-for="channel in channels" :key="channel.id" :model-value="selected.some(item => item.id === channel.id)"
        :disabled="disabled || purpose !== 'delete' && channel.lastOwner" @update:model-value="toggle(channel, $event)">
        <span class="channel"><component :is="channel.privateRoom ? LockKeyhole : Hash" aria-hidden="true" class="sm"/>
          <span>{{ purpose === 'delete' ? t('rooms.alsoDelete', { name: channel.title }) : channel.title }}</span>
        </span>
        <span v-if="purpose !== 'delete' && channel.lastOwner" class="help">{{ t('rooms.lastChannelOwner') }}</span>
      </CheckField>
    </div>
    <Spinner v-if="busy" :label="t('common.loadingLabel')"/>
    <Notice v-else-if="error" tone="warning">
      {{ error }}
      <ActionButton variant="link" :disabled="disabled" @click="load(more)">{{ t('common.retry') }}</ActionButton>
    </Notice>
    <ActionButton v-else-if="more" small :disabled="disabled" @click="load(more)">{{ t('rooms.more') }}</ActionButton>
  </div>
</template>

<style scoped>
.choices, .channels { display: grid; gap: var(--space-10); min-width: 0; }
.channels { max-height: 34dvh; padding: var(--space-4); }
.channel { display: flex; align-items: center; gap: var(--space-6); overflow-wrap: anywhere; }
.channel svg { color: var(--muted); }
</style>
