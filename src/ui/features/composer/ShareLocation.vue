<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { LocateFixed } from '@lucide/vue'
import { t } from '@/i18n'
import { point } from '@/domain/location'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import { ActionButton, DialogFrame, FormActions, Notice, TextField } from '@/ui/components'

const { ws, thread } = defineProps<{ ws: Workspace; thread?: string }>()
const emit = defineEmits<{ close: []; sent: [] }>()
const rid = ws.state.current
const latitude = ref('')
const longitude = ref('')
const busy = ref(false)
const locating = ref(false)
const error = ref('')
const canLocate = !!navigator.geolocation
const coordinates = computed(() => {
  const convert = (s: string) => /^[+-]?\d{1,3}([.,]\d{1,12})?$/.test(s.trim()) ? Number(s.trim().replace(',', '.')) : undefined
  return point(convert(longitude.value), convert(latitude.value))
})
let closed = false
onBeforeUnmount(() => { closed = true })

function locate() {
  error.value = ''
  locating.value = true
  const failed = () => {
    locating.value = false
    if (!closed) error.value = t('chat.noLocation')
  }
  try {
    navigator.geolocation.getCurrentPosition(data => {
      if (closed) return
      latitude.value = data.coords.latitude.toFixed(6)
      longitude.value = data.coords.longitude.toFixed(6)
      locating.value = false
    }, failed, { timeout: 10000, maximumAge: 0 })
  } catch { failed() }
}
async function send() {
  if (closed || busy.value || locating.value || !coordinates.value) return
  error.value = ''
  busy.value = true
  try {
    await ws.composition.sharePoint(rid, coordinates.value, thread)
    if (!closed) emit('sent')
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
</script>

<template>
  <DialogFrame :title="t('chat.location')" @close="!busy && emit('close')">
    <form class="stack" @submit.prevent="send">
      <Notice>{{ t('chat.locationHint', { name: ws.room?.title || '' }) }}</Notice>
      <ActionButton v-if="canLocate" :disabled="busy || locating" @click="locate">
        <LocateFixed/>{{ locating ? t('common.loading') : t('chat.useLocation') }}
      </ActionButton>
      <TextField v-model="latitude" :label="t('chat.latitude')" data-focus :disabled="busy || locating" maxlength="17"/>
      <TextField v-model="longitude" :label="t('chat.longitude')" :disabled="busy || locating" maxlength="17"/>
      <Notice v-if="latitude && longitude && !coordinates" tone="warning">{{ t('chat.invalidLocation') }}</Notice>
      <Notice v-if="error" tone="warning">{{ error }}</Notice>
      <FormActions :disabled="!coordinates || locating || !ws.online" submit :busy="busy" @cancel="emit('close')">{{ t('chat.sendPoint') }}</FormActions>
    </form>
  </DialogFrame>
</template>
