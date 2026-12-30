<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowLeft, ArrowRight, CalendarCheck, CalendarPlus, ExternalLink, Pencil, RefreshCw, Trash2 } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import { localInput, type CalendarApi, type CalendarEntry } from '@/domain/calendar'
import { t } from '@/i18n'
import { ActionButton, CheckField, FormActions, IconButton, Notice, NumberField, SettingRow, Spinner, TextArea, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { fullTime, sameDay, timeLabel } from '@/ui/shared/format'
import { useClient } from '@/ui/composables/useClient'

const { ws, api } = defineProps<{ ws: Workspace; api: CalendarApi }>()
const app = useClient()
const { busy, error, current, run } = useWorkspaceTask(ws)
const reminder = ws.state.reminder
const dayOf = (time: number) => localInput(time).slice(0, 10)
const day = ref(dayOf(reminder?.start ?? Date.now()))
const events = ref<CalendarEntry[]>([])
const editing = ref<CalendarEntry>()
const removing = ref<CalendarEntry>()
const start = ref('')
const end = ref('')
const writable = computed(() => ws.online)
const timeOf = (time: number, entry: CalendarEntry) => sameDay(time, entry.start) ? timeLabel(time) : fullTime(time)

async function list() {
  events.value = []
  if (!day.value || !current()) return
  const rows = await api.list(Date.parse(day.value + 'T12:00'))
  if (!current()) return
  events.value = rows
  if (reminder && rows.some(row => row.id === reminder.id)) ws.dismissReminder(reminder.id)
}
function load() { void run(list) }
function move(offset: number) {
  const date = new Date(day.value + 'T12:00')
  if (offset && day.value) date.setDate(date.getDate() + offset)
  day.value = dayOf(offset && day.value ? +date : Date.now())
  load()
}
function cancel() {
  removing.value = editing.value = undefined
  error.value = ''
}
function edit(entry?: CalendarEntry) {
  cancel()
  const time = day.value === dayOf(Date.now()) ? Math.ceil((Date.now() + 60000) / 900000) * 900000 : Date.parse(day.value + 'T10:00')
  const item: CalendarEntry = entry ? { ...entry } : {
    id: '', title: '', description: '', link: '', start: time, end: time + 1800000, reminder: 5, busy: true, imported: false,
  }
  start.value = localInput(item.start)
  end.value = item.end ? localInput(item.end) : ''
  editing.value = item
}
function save() {
  const entry = editing.value
  if (!entry || !writable.value) return
  void run(async () => {
    const time = Date.parse(start.value)
    await api.save({ ...entry, start: time, end: Date.parse(end.value), link: entry.link.trim() })
    cancel()
    day.value = dayOf(time)
    await list()
  })
}
function remove(event: CalendarEntry) {
  if (!writable.value || event.imported) return
  void run(async () => {
    await api.remove(event)
    events.value = events.value.filter(item => item.id !== event.id)
    cancel()
  })
}
const pendingReminder = ref<boolean>()
async function setReminders(enabled?: boolean) {
  if (!writable.value || busy.value || enabled === undefined) return
  pendingReminder.value = enabled
  try { await run(() => ws.savePreferences({ notifyCalendarEvents: enabled })) }
  finally { pendingReminder.value = undefined }
}
onMounted(load)
</script>

<template>
  <div class="stack" :aria-busy="busy">
    <form v-if="editing" class="stack" @submit.prevent="save">
      <TextField v-model="editing.title" :label="t('integrations.appointment')" required maxlength="256" :disabled="busy"/>
      <div class="dates">
        <TextField v-model="start" type="datetime-local" :label="t('integrations.start')" required :disabled="busy"/>
        <TextField v-model="end" type="datetime-local" :label="t('integrations.end')" :min="start" required :disabled="busy"/>
      </div>
      <label class="field">{{ t('integrations.details') }}
        <TextArea v-model="editing.description" :label="t('integrations.details')" :rows="3" maxlength="8192" :disabled="busy"/>
      </label>
      <TextField v-model="editing.link" :label="t('integrations.meetingLink')" type="url" :disabled="busy" maxlength="4096"/>
      <div class="field">
        <span>{{ t('integrations.reminder') }}</span>
        <NumberField v-model="editing.reminder" :label="t('integrations.reminder')" :disabled="busy"/>
        <span class="help">{{ t('integrations.never') }}</span>
      </div>
      <CheckField v-model="editing.busy" :disabled="busy">{{ t('integrations.calendarBusy') }}</CheckField>
      <p class="help">{{ t('integrations.calendarHint') }}</p>
      <FormActions :disabled="!editing.title.trim() || !writable" :busy="busy" submit @cancel="cancel">{{ t('common.save') }}</FormActions>
    </form>
    <template v-else-if="removing">
      <Notice tone="warning">{{ t('integrations.deleteEvent', { name: removing.title }) }}</Notice>
      <FormActions destructive :disabled="!writable" :busy="busy" @cancel="cancel" @confirm="remove(removing)">{{ t('common.remove') }}</FormActions>
    </template>
    <template v-else>
      <SettingRow v-if="ws.client.savePreferences" :model-value="pendingReminder ?? ws.account.preferences.notifyCalendarEvents"
        :label="t('settings.notifyCalendarEvents')" :disabled="!writable || busy" @update:model-value="setReminders"/>
      <div class="flex dates-nav">
        <IconButton :label="t('integrations.prevDay')" :disabled="busy" @click="move(-1)"><ArrowLeft/></IconButton>
        <TextField class="grow" type="date" :model-value="day" :label="t('integrations.calendarDate')" :disabled="busy"
          @update:model-value="day = $event" @change="load"/>
        <IconButton :label="t('integrations.nextDay')" :disabled="busy" @click="move(1)"><ArrowRight/></IconButton>
        <IconButton :label="t('integrations.refresh')" :disabled="busy || !day" @click="load"><RefreshCw/></IconButton>
      </div>
      <div class="flex tools">
        <ActionButton small :disabled="busy" @click="move(0)">{{ t('common.today') }}</ActionButton>
        <ActionButton variant="primary" small :disabled="!writable || !day || busy" @click="edit()">
          <CalendarPlus class="sm"/> {{ t('integrations.addAppointment') }}
        </ActionButton>
      </div>
      <Spinner v-if="busy"/>
      <div v-else-if="!events.length && !error" class="empty">
        <CalendarCheck/><p>{{ t('integrations.noEvents') }}</p>
      </div>
      <article v-for="event in events" :key="event.id" :class="{ reminded: event.id === reminder?.id }">
        <div class="flex">
          <div class="grow">
            <time :title="fullTime(event.start)">{{ timeLabel(event.start) }}<template v-if="event.end"> – {{ timeOf(event.end, event) }}</template></time>
            <strong>{{ event.title }}</strong>
          </div>
          <template v-if="writable && !event.imported">
            <IconButton :label="t('common.edit')" :disabled="busy" @click="edit(event)"><Pencil/></IconButton>
            <IconButton :label="t('common.remove')" :disabled="busy" @click="removing = event"><Trash2/></IconButton>
          </template>
        </div>
        <p v-if="event.description">{{ event.description }}</p>
        <span v-if="event.imported" class="help">{{ t('integrations.outlook') }}</span>
        <ActionButton v-if="event.link" variant="link" :title="event.link" @click="app.attempt(() => app.follow(ws, event.link))">
          <ExternalLink class="sm"/> <span class="meeting">{{ t('integrations.meeting') }}</span> <span class="clip">{{ event.link }}</span>
        </ActionButton>
      </article>
    </template>
    <Notice v-if="error" tone="error" role="alert">{{ error }}</Notice>
  </div>
</template>

<style scoped>
.dates { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(204px, 100%), 1fr)); gap: var(--space-12); }
.dates-nav { align-items: flex-end; gap: var(--space-4); }
.tools { flex-wrap: wrap; justify-content: space-between; }
article { display: grid; min-width: 0; gap: var(--space-8); border: var(--border-line); border-radius: var(--radius-surface);
  padding: var(--space-12); overflow-wrap: anywhere; }
article.reminded { border-color: var(--accent); }
article p { white-space: pre-wrap; }
article strong { display: block; color: var(--ink); }
article time { color: var(--accent-text); font-size: var(--text-small); font-variant-numeric: tabular-nums; }
article button { min-width: 0; max-width: 100%; }
.meeting { white-space: nowrap; }
.empty { display: grid; justify-items: center; gap: var(--space-12); color: var(--secondary); padding: var(--space-20) 0; text-align: center; }
</style>
