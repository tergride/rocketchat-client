<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { configurableEvents } from '@/domain/events'
import type { Room } from '@/domain/model'
import type { RoomInfo } from '@/domain/room-tools'
import type { Listing } from '@/domain/admin/rooms'
import type { RoomPatch } from '@/domain/room-settings'
import { problem } from '@/domain/errors'
import { ActionButton, CheckField, Disclosure, FilePicker, FormActions, Notice, NumberField, TextField } from '@/ui/components'
import Avatar from '@/ui/shared/Avatar.vue'

const { ws, room, info, administration } = defineProps<{
  ws: Workspace; room: Room; info: RoomInfo
  administration?: { listing: Listing; save: (patch: RoomPatch, listing?: Listing) => Promise<void> }
}>()
const listing = ref(administration && { ...administration.listing })
const listingChange = computed(() => listing.value && JSON.stringify(listing.value) !== JSON.stringify(administration?.listing)
  ? { ...listing.value } : undefined)
const emit = defineEmits<{ close: []; saved: [] }>()
const source = { ...room }
const direct = room.type === 'd'
const rights = computed(() => ws.management.rights(room))
const base = {
  name: info.name || room.title, topic: info.topic, description: info.description, announcement: info.announcement,
  readOnly: info.readOnly, reactWhenReadOnly: !!room.reactWhenReadOnly,
}
const form = reactive({ ...base })
const hidden = ref([...(room.hiddenEvents ?? [])])
const originalHidden = new Set(hidden.value)
const privateRoom = ref(room.type === 'p')
const code = ref('')
const replaceCode = ref(false)
const removeCode = ref(false)
const retention = ref(info.retention && { ...info.retention })
const photo = ref<string>()
const picker = ref<InstanceType<typeof FilePicker>>()
const busy = ref(false)
const error = ref('')
const confirmed = ref(false)
// The administrative projection omits E2EE. Only a current subscription can establish that a private channel is safe to open.
const typeAllowed = computed(() => {
  const local = ws.findRoom(room.id)
  return rights.value.changeType && (!info.isDefault || !!ws.user.roles?.includes('admin')) &&
    (!administration || room.type === 'c' || local && local.type === room.type && !local.encrypted && !local.encryptionDisabled)
})
const blocked = computed(() => !ws.online || !rights.value.edit || !direct && !form.name.trim() ||
  replaceCode.value && !removeCode.value && !code.value.trim() ||
  patch.value.retention?.enabled && patch.value.retention.override && patch.value.retention.maxAge <= 0)

const patch = computed<RoomPatch>(() => {
  const values: RoomPatch = {}
  if (base.topic !== form.topic) values.topic = form.topic.trim()
  if (direct) return values
  if (form.name.trim() !== base.name) values.name = form.name.trim()
  if (form.announcement !== base.announcement) values.announcement = form.announcement
  if (form.description !== base.description) values.description = form.description
  if (rights.value.readOnly && form.readOnly !== base.readOnly) values.readOnly = form.readOnly
  if (rights.value.react && form.readOnly && form.reactWhenReadOnly !== base.reactWhenReadOnly) values.reactWhenReadOnly = form.reactWhenReadOnly
  if (typeAllowed.value && privateRoom.value !== (source.type === 'p')) values.type = privateRoom.value ? 'p' : 'c'
  if (source.type === 'c' && !privateRoom.value && replaceCode.value) values.code = removeCode.value ? '' : code.value
  if (rights.value.avatar && photo.value !== undefined) values.avatar = photo.value
  if (hidden.value.some(id => !originalHidden.has(id)) || [...originalHidden].some(id => !hidden.value.includes(id))) {
    // Preserve events added by another client while this form was open.
    const all = new Set(room.hiddenEvents)
    for (const id of originalHidden) if (!hidden.value.includes(id)) all.delete(id)
    for (const id of hidden.value) if (!originalHidden.has(id)) all.add(id)
    values.hidden = [...all]
  }
  if (rights.value.retention && ws.server.retention && retention.value && JSON.stringify(retention.value) !== JSON.stringify(info.retention)) {
    values.retention = { ...retention.value }
  }
  return values
})
const changed = computed(() => !!listingChange.value || !!Object.keys(patch.value).length)
const caution = computed(() => !!patch.value.retention || patch.value.type === 'c' || patch.value.code === '')
watch([() => patch.value.type, () => patch.value.code, () => JSON.stringify(patch.value.retention)], () => { confirmed.value = false })
async function choose(files: File[]) {
  const file = files[0]
  if (!file || busy.value) return
  if (!/^image\/(?:png|webp|jpeg|gif)$/.test(file.type)) { error.value = t('accounts.avatarInvalid'); return }
  if (file.size > 5 * 1024 * 1024) { error.value = t('rooms.avatarLimit'); return }
  error.value = ''
  busy.value = true
  try {
    const source = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsDataURL(file)
    })
    const preview = new Image()
    preview.src = source
    await preview.decode()
    photo.value = source
  } catch { error.value = t('accounts.avatarInvalid') }
  finally { busy.value = false }
}
async function submit() {
  if (busy.value || blocked.value || !changed.value || caution.value && !confirmed.value) return
  busy.value = true
  error.value = ''
  try {
    if (administration) await administration.save(patch.value, listingChange.value)
    else await ws.management.edit(source, patch.value)
    emit('saved')
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
</script>

<template>
  <form class="stack" @submit.prevent="submit">
    <h3>{{ t('rooms.edit') }}</h3>
    <div v-if="rights.avatar" class="photo-controls">
      <Avatar v-if="photo || (photo == null && room.avatarTag)" :ws="ws" :name="form.name" :room-id="room.id" :tag="room.avatarTag" :preview-source="photo" square/>
      <FilePicker ref="picker" accept="image/png,image/webp,image/jpeg,image/gif" @pick="choose"/>
      <ActionButton small :disabled="busy" @click="picker?.open()">{{ t('accounts.changeAvatar') }}</ActionButton>
      <ActionButton v-if="room.avatarTag || photo" small :disabled="busy" @click="photo = room.avatarTag ? '' : undefined">{{ t('accounts.resetAvatar') }}</ActionButton>
    </div>
    <TextField v-if="!direct" v-model="form.name" :label="t('rooms.channelName')" :disabled="room.abac" required/>
    <TextField v-model="form.topic" :label="t('rooms.roomTopic')" :disabled="room.abac"/>
    <template v-if="!direct">
      <TextField v-model="form.description" :label="t('rooms.description')" :disabled="room.abac"/>
      <TextField v-model="form.announcement" :label="t('rooms.announcement')" :disabled="room.abac"/>
      <CheckField v-model="privateRoom" :disabled="!typeAllowed">{{ t('rooms.privateChannel') }}</CheckField>
      <template v-if="listing && !room.parentId && !room.teamId">
        <CheckField v-model="listing.automatic">{{ t('admin.automatic') }}</CheckField>
        <CheckField v-model="listing.favorite" :disabled="!listing.automatic">{{ t('admin.favorite') }}</CheckField>
        <CheckField v-model="listing.featured">{{ t('admin.featured') }}</CheckField>
      </template>
      <template v-if="!administration && source.type === 'c' && !privateRoom">
        <CheckField v-model="replaceCode">{{ t(info.hasCode ? 'rooms.changeCode' : 'rooms.setCode') }}</CheckField>
        <template v-if="replaceCode">
          <CheckField v-if="info.hasCode" v-model="removeCode">{{ t('rooms.removeCode') }}</CheckField>
          <TextField v-if="!removeCode" v-model="code" :label="t('rooms.joinCode')" required type="password" autocomplete="new-password"/>
        </template>
      </template>
      <CheckField v-model="form.readOnly" :disabled="!rights.readOnly">{{ t('rooms.roomReadOnly') }}</CheckField>
      <CheckField v-if="form.readOnly" v-model="form.reactWhenReadOnly" :disabled="!rights.react">{{ t('rooms.allowReact') }}</CheckField>
      <Disclosure v-if="!administration" :label="t('rooms.hideEvents')">
        <p class="help">{{ t('rooms.hideEventsHint') }}</p>
        <div class="stack events">
          <CheckField v-for="[id, key] in configurableEvents" :key="id" :model-value="!!ws.server.hiddenEvents?.includes(id) || hidden.includes(id)"
            :disabled="ws.server.hiddenEvents?.includes(id)" @update:model-value="hidden = $event ? [...hidden, id] : hidden.filter(value => value !== id)">
            {{ t(key) }}
          </CheckField>
        </div>
      </Disclosure>
      <Disclosure v-if="rights.retention && ws.server.retention && retention" :label="t('rooms.retention')">
        <div class="stack">
          <CheckField v-model="retention.override">{{ t('rooms.overrideRetention') }}</CheckField>
          <CheckField v-if="retention.override" v-model="retention.enabled">{{ t('rooms.expire') }}</CheckField>
          <template v-if="retention.override && retention.enabled">
            <span>{{ t('rooms.keepDays') }}</span>
            <NumberField v-model="retention.maxAge" :label="t('rooms.keepDays')"/>
            <CheckField v-model="retention.keepPinned">{{ t('rooms.keepPinned') }}</CheckField>
            <CheckField v-model="retention.keepThreads">{{ t('rooms.keepThreads') }}</CheckField>
            <CheckField v-model="retention.filesOnly">{{ t('rooms.pruneFiles') }}</CheckField>
          </template>
        </div>
      </Disclosure>
    </template>
    <Notice v-if="caution" tone="warning">
      <p v-if="patch.type === 'c'">{{ t('rooms.openWarning') }}</p>
      <p v-if="patch.retention">{{ t('rooms.retentionWarning') }}</p>
      <p v-if="patch.code === ''">{{ t('rooms.codeWarning') }}</p>
      <CheckField v-model="confirmed">{{ t('rooms.consentChange') }}</CheckField>
    </Notice>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <FormActions :disabled="!!blocked || !changed || (caution && !confirmed)" :busy="busy" submit @cancel="emit('close')">
      {{ t('common.save') }}
    </FormActions>
  </form>
</template>

<style scoped>
.photo-controls { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-6); }
.events { margin-top: var(--space-12); }
</style>
