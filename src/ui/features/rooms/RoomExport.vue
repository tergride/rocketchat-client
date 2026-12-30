<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { exportable, exportMessages } from '@/domain/room-export'
import { problem } from '@/domain/errors'
import type { Room } from '@/domain/model'
import type { RoomExport } from '@/domain/room-settings'
import { saveFile } from '@/platform/files'
import { android } from '@/platform/device'
import { ActionButton, CheckField, DialogFrame, FormActions, Notice, SearchField, SelectField, TextField } from '@/ui/components'
import { fullTime } from '@/ui/shared/format'
import UsernameField from '@/ui/shared/UsernameField.vue'

const { ws, room } = defineProps<{ ws: Workspace; room: Room }>()
const emit = defineEmits<{ close: [] }>()
const method = ref<'local' | 'print' | 'file' | 'email'>('local')
const formats = [{ value: 'json', label: 'JSON' }, { value: 'html', label: 'HTML' }] as const
const format = ref<'html' | 'json'>('json')
const options = computed(() => {
  const values: { value: typeof method.value; label: string }[] = [{ value: 'local', label: t('rooms.localJson') }]
  if (!android && ws.management.allowed('export-messages-as-pdf', room)) values.push({ value: 'print', label: t('rooms.print') })
  if (ws.management.rights(room).export && ws.online) {
    values.push({ value: 'file', label: t('rooms.exportFile') }, { value: 'email', label: t('rooms.exportMail') })
  }
  return values
})
const to = ref('')
const from = ref('')
const users = ref('')
const mail = ref('')
const subject = ref(room.title)
const term = ref('')
const limit = ref(30)
const ids = ref(new Set<string>())
const busy = ref(false)
const reviewing = ref<RoomExport>()
const error = ref('')
const result = ref('')
const printed = ref<ReturnType<typeof exportMessages>>()
const list = computed(() => ws.messages.filter(m => exportable(room, m) && (method.value !== 'email' || !m.encrypted)))
const selectable = computed(() => {
  const query = term.value.toLocaleLowerCase().trim()
  return list.value.filter(m => !query || (m.author.name + ' ' + m.text).toLocaleLowerCase().includes(query)).reverse()
})
const chosen = computed(() => list.value.filter(m => ids.value.has(m.id)))
const names = computed(() => users.value.trim().split(/[,\s]+/).map(s => s.replace(/^@/, '')).filter(Boolean))
const addresses = computed(() => mail.value.split(/[,;\s]+/).filter(Boolean))
const invalid = computed(() => !options.value.some(entry => entry.value === method.value) ||
  !ws.management.allowed('mail-messages', room) || (method.value === 'file'
    ? !from.value || !to.value || from.value > to.value || !ws.online
    : !chosen.value.length || (method.value === 'email' && (!ws.online || !subject.value.trim() ||
      !(names.value.length || addresses.value.length) || addresses.value.some(s => !/^[^@\s]+@[^@\s]+$/.test(s))))))
function toggle(id: string) {
  if (ids.value.has(id)) ids.value.delete(id)
  else ids.value.add(id)
}
async function submit() {
  if (busy.value || invalid.value || ws.room?.id !== room.id || ws.closedSession) return
  result.value = error.value = ''
  if (method.value === 'file') {
    reviewing.value = { method: 'file', from: from.value, to: to.value, format: format.value }
    return
  }
  if (method.value === 'email') {
    reviewing.value = { method: 'email', ids: chosen.value.map(item => item.id), addresses: addresses.value,
      usernames: names.value, subject: subject.value.trim() }
    return
  }
  const data = exportMessages(room, ws.user, ws.messages, ids.value)
  if (!data.messages.length) return
  busy.value = true
  try {
    if (method.value === 'local') {
      if (await saveFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'messages-' + room.title + '.json')) {
        result.value = t('rooms.downloaded')
      }
    } else {
      printed.value = data
      await nextTick()
      document.documentElement.classList.add('printing-export')
      try { window.print() } finally { document.documentElement.classList.remove('printing-export') }
    }
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false; printed.value = undefined }
}
async function send() {
  if (!reviewing.value || invalid.value || busy.value || ws.closedSession) return
  busy.value = true
  try {
    await ws.management.exportHistory(room, reviewing.value)
    result.value = t('rooms.exportRequested')
    ids.value.clear()
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false; reviewing.value = undefined }
}
</script>

<template>
  <div class="stack">
    <h3>{{ t('rooms.exportMessages') }}</h3>
    <SelectField v-model="method" :options="options" :label="t('rooms.exportMethod')" @change="result = error = ''"/>
    <template v-if="method === 'file'">
      <SelectField v-model="format" :options="formats" :label="t('rooms.exportFormat')"/>
      <TextField v-model="from" type="date" :label="t('rooms.fromDay')" required/>
      <TextField v-model="to" type="date" :min="from" :label="t('rooms.toDay')" required/>
    </template>
    <template v-else>
      <template v-if="method === 'email'">
        <UsernameField v-model="users" :ws="ws" :label="t('rooms.recipients')"/>
        <TextField v-model="mail" type="email" multiple :label="t('rooms.addresses')"/>
        <TextField v-model="subject" :label="t('rooms.subject')" required/>
      </template>
      <Notice v-if="room.encrypted || chosen.some(m => m.encrypted)" tone="warning">{{ t('rooms.clearExport') }}</Notice>
      <SearchField v-model="term" :label="t('rooms.selectMessages')" :clear-label="t('rooms.clearSearch')"/>
      <p class="help">{{ t('rooms.loadedCount', { count: chosen.length }) }}</p>
      <div class="selection scroll stack">
        <CheckField v-for="msg in selectable.slice(0, limit)" :key="msg.id" :model-value="ids.has(msg.id)" @update:model-value="toggle(msg.id)">
          <b>{{ msg.author.name }}</b> · {{ fullTime(msg.time) }}
          <p>{{ msg.text.slice(0, 180) || msg.attachments[0]?.name }}</p>
        </CheckField>
        <ActionButton v-if="selectable.length > limit" small @click="limit += 30">{{ t('rooms.more') }}</ActionButton>
      </div>
    </template>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Notice v-if="result" role="status">{{ result }}</Notice>
    <FormActions :disabled="invalid" :busy="busy" @confirm="submit" @cancel="emit('close')">{{ t('rooms.exportGo') }}</FormActions>
    <DialogFrame v-if="reviewing" :title="t('rooms.confirmExport')" @close="!busy && (reviewing = undefined)">
      <div class="stack">
        <b>{{ room.title }}</b>
        <p v-if="reviewing.method === 'email'">{{ reviewing.subject }} · {{ reviewing.ids.length }}<br>
          {{ [...reviewing.usernames.map(name => '@' + name), ...reviewing.addresses].join(', ') }}</p>
        <p v-else>{{ reviewing.from }} — {{ reviewing.to }} · {{ reviewing.format.toUpperCase() }}</p>
        <Notice tone="warning">{{ t('rooms.sendExportWarning') }}</Notice>
        <FormActions :disabled="invalid" :busy="busy" @confirm="send" @cancel="reviewing = undefined">{{ t('common.send') }}</FormActions>
      </div>
    </DialogFrame>
    <Teleport v-if="printed" to="body">
      <section id="message-print">
        <h1>{{ room.title }}</h1>
        <article v-for="m in printed.messages" :key="m._id">
          <b>{{ m.u.name }} · {{ fullTime(Date.parse(m.ts)) }}</b>
          <p>{{ m.msg }}</p>
          <p v-for="(file, index) in m.attachments" :key="index">{{ file.title }}</p>
        </article>
      </section>
    </Teleport>
  </div>
</template>

<style scoped>
.selection { max-height: 36vh; overflow-wrap: anywhere; font-size: var(--text-small); }
</style>
<style>
#message-print { display: none; }
@media print {
  html.printing-export, .printing-export body { overflow: visible; height: auto; background: white; }
  .printing-export body > :not(#message-print) { display: none !important; }
  #message-print { display: block; color: black; white-space: pre-wrap; overflow-wrap: anywhere; }
  #message-print article { margin-block: 1em; break-inside: avoid; }
}
</style>
