<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { language, t } from '@/i18n'
import { problem } from '@/domain/errors'
import type { Room } from '@/domain/model'
import type { Workspace } from '@/app/sessions/workspace'
import { CheckField, DialogFrame, FormActions, Notice, SelectField, Spinner } from '@/ui/components'

const { room, ws } = defineProps<{ room: Room; ws: Workspace }>()
const emit = defineEmits<{ close: [] }>()
const enabled = ref(!!room.translate)
const target = ref(room.translationLanguage || language.value)
const languages = ref<{ label: string; value: string }[]>([])
const error = ref('')
const loading = ref(true)
const busy = ref(false)
onMounted(async () => {
  try {
    languages.value = await ws.client.messageTools!.languages(language.value)
    if (!languages.value.some(row => row.value === target.value)) target.value = languages.value[0]?.value || ''
  } catch (e) { error.value = t(problem(e).key) }
  finally { loading.value = false }
})

async function save() {
  if (busy.value || !ws.online || !ws.client.messageTools || ws.room?.id !== room.id || ws.room.encrypted || ws.room.abac || ws.room.federated ||
    !ws.management.allowed('auto-translate', ws.room) || enabled.value && !target.value) return
  busy.value = true
  try {
    await ws.client.messageTools.autoTranslate(room.id, enabled.value, target.value || language.value)
    emit('close')
  } catch (e) { error.value = t(problem(e).key) }
  finally {
    if (!ws.closedSession) await ws.run(() => ws.refreshRooms())
    busy.value = false
  }
}
</script>

<template>
  <DialogFrame :title="t('rooms.translation')" @close="!busy && emit('close')">
    <form class="stack" @submit.prevent="save">
      <Notice>{{ t('rooms.translationHint') }}</Notice>
      <CheckField v-model="enabled" :disabled="busy">{{ t('rooms.translateRoom') }}</CheckField>
      <Spinner v-if="loading" :label="t('common.loading')"/>
      <SelectField v-else-if="enabled && languages.length" v-model="target" :label="t('rooms.targetLanguage')" :options="languages" :disabled="busy"/>
      <Notice v-else-if="enabled && !error" tone="warning">{{ t('rooms.noLanguages') }}</Notice>
      <Notice v-if="error" tone="error">{{ error }}</Notice>
      <FormActions submit :busy="busy" :disabled="!ws.online || (enabled && (!languages.length || !target))" @cancel="emit('close')">{{ t('common.save') }}</FormActions>
    </form>
  </DialogFrame>
</template>
