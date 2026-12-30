<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Play } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Room } from '@/domain/model'
import type { RoomNotifications, RoomSound } from '@/domain/room-tools'
import { problem } from '@/domain/errors'
import { FormActions, IconButton, Notice, SelectField, SettingRow } from '@/ui/components'

const { ws, room } = defineProps<{ ws: Workspace; room: Room }>()
const draft = ref<RoomNotifications>({ ...room.notifications ?? {
  enabled: !room.muted, unread: true, unreadAlert: 'default', mentions: true, muteGroup: false,
  desktop: 'default', mobile: 'default', email: 'default', sound: 'default',
} })
const busy = ref(false)
const error = ref('')
const sounds = ref<RoomSound[]>([])
const channels = ['desktop', 'mobile', 'email'] as const
const levels = computed(() => [
  { value: 'default', label: t('rooms.defaultAlert') }, { value: 'all', label: t('rooms.allMessages') },
  { value: 'mentions', label: t('rooms.onlyMentions') }, { value: 'nothing', label: t('rooms.none') },
] as const)
const soundOptions = computed(() => {
  const options = [{ value: 'default', label: t('rooms.defaultAlert') }, { value: 'none', label: t('rooms.none') },
    ...sounds.value.map(sound => ({ value: sound.id, label: sound.name }))]
  if (!options.some(option => option.value === draft.value.sound)) options.push({ value: draft.value.sound, label: draft.value.sound })
  return options
})
let stop: (() => void) | undefined
let generation = 0
function cancelSound() { generation++; stop?.(); stop = undefined }
async function preview() {
  cancelSound()
  const request = generation
  error.value = ''
  try {
    const release = await ws.management.play(draft.value.sound, () => request === generation)
    if (request === generation) stop = release
    else release?.()
  } catch { if (request === generation) error.value = t('rooms.audioUnavailable') }
}
onBeforeUnmount(cancelSound)
onMounted(async () => { sounds.value = await ws.management.sounds() })

async function save() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await ws.management.save(room.id, { ...draft.value })
    if (ws.state.current === room.id && ws.state.panel === 'roomNotifications') ws.threads.closePanel()
  } catch (e) { error.value = t(problem(e).key); ws.error(e, true) }
  finally { busy.value = false }
}
</script>

<template>
  <div class="stack">
    <strong class="clip">{{ room.title }}</strong>
    <div>
      <SettingRow v-model="draft.enabled" :label="t('rooms.enabled')"/>
      <SettingRow v-model="draft.muteGroup" :disabled="!draft.enabled" :label="t('rooms.muteGroup')"/>
      <SettingRow v-model="draft.unread" :label="t('rooms.counter')"/>
      <SettingRow :label="t('rooms.unreadIndicator')" :disabled="!draft.unread">
        <SelectField :model-value="draft.unreadAlert ?? 'default'" :disabled="!draft.unread" :options="levels"
          @update:model-value="draft.unreadAlert = $event"/>
      </SettingRow>
      <SettingRow v-model="draft.mentions" :label="t('rooms.mentionStatus')"/>
    </div>
    <div>
      <SettingRow v-for="channel in channels" :key="channel" :disabled="!draft.enabled" :label="t(`rooms.${channel}Alert`)">
        <SelectField v-model="draft[channel]" :disabled="!draft.enabled" :options="levels"/>
      </SettingRow>
      <SettingRow :label="t('rooms.sound')" :disabled="!draft.enabled || draft.desktop === 'nothing'">
        <IconButton v-if="sounds.some(s => s.id === draft.sound)" :label="t('rooms.playSound')"
          :disabled="!draft.enabled || draft.desktop === 'nothing'" @click="preview"><Play/></IconButton>
        <SelectField v-model="draft.sound" :options="soundOptions" :disabled="!draft.enabled || draft.desktop === 'nothing'" @change="cancelSound"/>
      </SettingRow>
    </div>
    <p class="help">{{ t('rooms.syncAlerts') }}</p>
    <Notice v-if="error" role="alert" tone="error">{{ error }}</Notice>
    <FormActions :disabled="!ws.online" :busy="busy" @cancel="ws.threads.closePanel()" @confirm="save">{{ t('common.save') }}</FormActions>
  </div>
</template>
