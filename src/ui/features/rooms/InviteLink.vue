<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { inviteDurations, inviteLimits } from '@/domain/members'
import { problem } from '@/domain/errors'
import type { Room } from '@/domain/model'
import { ActionButton, Notice, SelectField, TextField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

const { ws, room } = defineProps<{ ws: Workspace; room: Room; back: boolean }>()
defineEmits<{ back: [] }>()
const app = useClient()
const days = ref(1)
const uses = ref(1)
const url = ref('')
const error = ref('')
const copied = ref(false)
const busy = ref(false)
const durations = computed(() => inviteDurations.map(value => ({
  value, label: value ? t('rooms.daysValue', { count: value }) : t('rooms.noLimit'),
})))
const limits = computed(() => inviteLimits.map(value => ({ value, label: value ? String(value) : t('rooms.noLimit') })))
watch([days, uses], () => { url.value = error.value = ''; copied.value = false })
async function create() {
  if (!ws.client.people || busy.value || ws.room?.id !== room.id || !ws.management.canInviteLink(room)) return
  busy.value = true
  error.value = ''
  try { url.value = await ws.client.people.inviteLink(room.id, days.value, uses.value) }
  catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
async function copy() {
  try { await navigator.clipboard.writeText(url.value); copied.value = true }
  catch { app.notice('chat.clipboard'); error.value = t('chat.clipboard') }
}
</script>

<template>
  <div class="stack">
    <ActionButton variant="link" v-if="back" @click="$emit('back')">{{ t('common.back') }}</ActionButton>
    <h3>{{ room.title }}</h3>
    <Notice tone="warning">{{ t('rooms.linkWarning') }}</Notice>
    <SelectField v-model="days" :options="durations" :label="t('rooms.linkDays')" :disabled="busy"/>
    <SelectField v-model="uses" :options="limits" :label="t('rooms.linkUses')" :disabled="busy"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <template v-if="url">
      <TextField v-model="url" :label="t('rooms.inviteLink')" readonly/>
      <ActionButton @click="copy">{{ copied ? t('chat.copiedLink') : t('chat.copyLink') }}</ActionButton>
    </template>
    <ActionButton v-else variant="primary" :disabled="busy || !ws.online" @click="create">{{ t('rooms.createLink') }}</ActionButton>
  </div>
</template>
