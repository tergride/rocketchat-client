<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { android } from '@/platform/device'
import { Play } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { ChatPreferences } from '@/domain/chat-preferences'
import { usePreferenceDraft } from '@/ui/composables/usePreferenceDraft'
import { previewFlags } from '@/domain/admin/features'
import { confirmHiding, hideAnswers, preferencePatch, notificationVolume } from '@/domain/chat-preferences'
import { problem } from '@/domain/errors'
import type { RoomSound } from '@/domain/room-tools'
import { FormActions, IconButton, Notice, NumberField, SelectField, SettingRow, SliderField, TextField } from '@/ui/components'

const { ws, alerts } = defineProps<{ ws: Workspace; alerts?: boolean }>()
const messages = ['displayAvatars', 'sidebarDisplayAvatar', 'hideUsernames', 'hideRoles', 'mentionsWithSymbol', 'showThreadsInMainChannel',
  'useEmojis', 'convertAsciiEmoji', 'autoImageLoad', 'collapseMediaByDefault', 'saveMobileBandwidth', 'hideFlexTab', 'enableAutoAway'] as const
const channels = ['desktopNotifications', 'pushNotifications', 'emailNotificationMode'] as const
const volumes = ['masterVolume', 'notificationsSoundVolume'] as const
const effects = ['newMessageNotification', 'newRoomNotification'] as const
const draft = usePreferenceDraft(ws)
const askOnHide = computed({
  get: () => confirmHiding(draft.value),
  set: (ask: boolean) => { draft.value.dontAskAgainList = hideAnswers(draft.value, ask, t('rooms.hideFromList')) },
})
const previews = computed(() => new Map(draft.value.featuresPreview?.map(item => [item.name, item.value])))
function setPreview(name: typeof previewFlags[number], value: boolean) {
  draft.value.featuresPreview = [...new Map(previews.value).set(name, value)].map(([name, value]) => ({ name, value }))
}
const words = ref(draft.value.highlights.join(', '))
watch(() => ws.account.preferences.highlights, (next, previous) => {
  if (words.value === previous.join(', ')) words.value = next.join(', ')
})
const highlights = computed(() => [...new Set(words.value.split(',').map(s => s.trim()).filter(Boolean))])
const error = ref('')
const saved = ref(false)
const busy = ref(false)
const rules = computed(() => ws.server.notificationRules)
function available(key: keyof ChatPreferences) {
  switch (key) {
    case 'emailNotificationMode': return !!rules.value?.email
    case 'notifyCalendarEvents': return !!ws.client.calendar
    case 'featuresPreview': return !!ws.server.previewAllowed
    case 'hideRoles': return ws.server.displayRoles !== false
    case 'showThreadsInMainChannel': return !!ws.server.threads
    default: return true
  }
}
const patch = computed(() => {
  const keys: (keyof ChatPreferences)[] = alerts ?
    [...channels, ...volumes, ...effects, 'unreadAlert', 'notifyCalendarEvents', 'muteFocusedConversations',
      'desktopNotificationRequireInteraction'] :
    [...messages, 'highlights', 'idleTimeLimit', 'dontAskAgainList', 'featuresPreview']
  return preferencePatch(ws.account.preferences, { ...draft.value, highlights: highlights.value }, keys.filter(available))
})
const changed = computed(() => Object.keys(patch.value).length > 0)
const invalid = computed(() => !alerts && (highlights.value.length > 100 || highlights.value.some(s => s.length > 256)
  || draft.value.idleTimeLimit < 60 || draft.value.idleTimeLimit > 86400))
const sounds = ref<RoomSound[]>([])
const options = computed(() => [
  { value: 'none', label: t('rooms.none') },
  ...sounds.value.map(sound => ({ value: sound.id, label: sound.name })),
  ...[...new Set(effects.map(key => draft.value[key]))].filter(id => id !== 'none' && !sounds.value.some(s => s.id === id))
    .map(id => ({ value: id, label: id })),
])
const levels = computed(() => [
  { value: 'all', label: t('rooms.allMessages') }, { value: 'mentions', label: t('rooms.onlyMentions') },
  { value: 'nothing', label: t('rooms.none') }, { value: 'default', label: t('settings.serverDefault') },
] as const)

let generation = 0
let stop: (() => void) | undefined
function silence() { generation++; stop?.(); stop = undefined }
onMounted(async () => { if (alerts) sounds.value = await ws.management.sounds() })
onBeforeUnmount(silence)
async function preview(id: string) {
  silence()
  error.value = ''
  const request = generation
  try {
    const release = await ws.management.play(id, () => request === generation, notificationVolume(draft.value))
    if (request === generation) stop = release
    else release?.()
  } catch { if (request === generation) error.value = t('rooms.audioUnavailable') }
}

function reset() {
  silence()
  draft.value = { ...ws.account.preferences }
  words.value = draft.value.highlights.join(', ')
  saved.value = false
  error.value = ''
}
async function save() {
  if (busy.value || !changed.value || invalid.value || !ws.online) return
  busy.value = true
  error.value = ''
  try {
    await ws.savePreferences(patch.value)
    reset()
    saved.value = true
  } catch (e) { error.value = t(problem(e).key); ws.error(e, true) }
  finally { busy.value = false }
}
</script>

<template>
  <div class="stack">
    <p class="help">{{ t('settings.syncServer', { name: ws.server.name, username: '@' + ws.user.username }) }}</p>
    <div v-if="alerts">
      <Notice v-if="android">{{ t('settings.activeDelivery') }}</Notice>
      <SettingRow v-for="key in channels" :key="key" :label="t(`settings.${key}`)">
        <SelectField v-model="draft[key]" :disabled="busy || !available(key)" :options="key === 'emailNotificationMode' ? levels.slice(1) : levels"/>
      </SettingRow>
      <p v-if="!rules?.email" class="help">{{ t('settings.emailDisabled') }}</p>
      <SettingRow v-model="draft.desktopNotificationRequireInteraction" :label="t('settings.desktopNotificationRequireInteraction')" :disabled="busy"/>
      <SettingRow v-model="draft.unreadAlert" :label="t('settings.unreadAlert')" :disabled="busy"/>
      <SettingRow v-if="ws.client.calendar" v-model="draft.notifyCalendarEvents" :label="t('settings.notifyCalendarEvents')" :disabled="busy"/>
      <SettingRow v-model="draft.muteFocusedConversations" :label="t('settings.muteFocusedConversations')" :disabled="busy"/>
      <SettingRow v-for="key in volumes" :key="key" display :label="t(`settings.${key}`)">
        <SliderField v-model="draft[key]" :label="t(`settings.${key}`)" :max="100" :disabled="busy" :value-text="draft[key] + '%'"/>
        <b>{{ draft[key] }}%</b>
      </SettingRow>
      <SettingRow v-for="key in effects" :key="key" :label="t(`settings.${key}`)">
        <IconButton v-if="sounds.some(s => s.id === draft[key])" :label="t('rooms.playSound')" :disabled="busy || !notificationVolume(draft)" @click="preview(draft[key])"><Play/></IconButton>
        <SelectField v-model="draft[key]" :options="options" :disabled="busy" @change="silence"/>
      </SettingRow>
    </div>
    <template v-else>
      <div>
        <template v-for="key in messages" :key="key">
          <SettingRow v-if="key !== 'showThreadsInMainChannel' || ws.server.threads" v-model="draft[key]" :label="t(`settings.${key}`)"
            :disabled="busy || key === 'convertAsciiEmoji' && !draft.useEmojis || !available(key)"/>
        </template>
        <SettingRow v-model="askOnHide" :label="t('settings.askOnHide')" :disabled="busy"/>
        <SettingRow :label="t('settings.idleTimeLimit')" :disabled="!draft.enableAutoAway">
          <NumberField v-model="draft.idleTimeLimit" :disabled="busy || !draft.enableAutoAway"/>
        </SettingRow>
      </div>
      <div v-if="ws.server.previewAllowed">
        <h4>{{ t('settings.webFlags') }}</h4>
        <p class="help">{{ t('settings.webFlagsHint') }}</p>
        <SettingRow v-for="name in previewFlags" :key="name" :label="t(`admin.${name}`)" :disabled="busy"
          :model-value="previews.get(name) ?? false" @update:model-value="setPreview(name, $event === true)"/>
      </div>
      <TextField v-model="words" :label="t('settings.highlights')" :hint="t('settings.highlightsHint')" :disabled="busy" maxlength="25800"/>
    </template>
    <Notice v-if="error" tone="warning">{{ error }}</Notice>
    <Notice v-else-if="invalid" tone="warning">{{ t('settings.invalidPreferences') }}</Notice>
    <Notice v-else-if="saved && !changed">{{ t('settings.preferencesSaved') }}</Notice>
    <FormActions v-if="changed" :busy="busy" :disabled="!ws.online || invalid" @cancel="reset" @confirm="save">{{ t('common.save') }}</FormActions>
  </div>
</template>

<style scoped>
.setting :deep(.slider) { flex: 0 1 min(36%, 150px); min-width: 40px; }
.setting b { min-width: 4ch; text-align: end; font-variant-numeric: tabular-nums; }
</style>
