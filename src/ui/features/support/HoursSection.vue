<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { validSchedule, type Schedule } from '@/domain/support/operations'
import type { SupportApi } from '@/domain/support/service'
import { ActionButton, CheckField, Notice, Spinner, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const { busy, current, error, run } = useWorkspaceTask(ws)
const rule = ref<Schedule>()
const confirm = ref(false)
const saved = ref(false)
function load(changed = false) {
  confirm.value = false
  saved.value = changed
  if (ws.server.businessHours) void run(async () => {
    const data = await api.operations.hours()
    if (current()) rule.value = data
  })
}
onMounted(() => load())
</script>

<template>
  <Notice v-if="!ws.server.businessHours">{{ t('support.hoursOff') }}</Notice>
  <Spinner v-else-if="busy"/>
  <div v-else-if="error" class="stack">
    <Notice tone="error">{{ error }}</Notice>
    <ActionButton @click="load()">{{ t('common.retry') }}</ActionButton>
  </div>
  <ConfirmOperation v-else-if="rule && confirm" :ws="ws" :title="t('support.hours')" :target="rule.name || rule.timezone"
    :description="t('support.hoursHint')" :execute="() => api.operations.saveHours(rule!)" @cancel="confirm = false" @done="load(true)"/>
  <form v-else-if="rule" class="stack" @input="saved = false" @submit.prevent="confirm = true">
    <Notice v-if="saved" role="status">{{ t('admin.saved') }}</Notice>
    <TextField v-model="rule.timezone" :label="t('support.zone')" placeholder="UTC" required/>
    <CheckField v-model="rule.active">{{ t('support.applyHours') }}</CheckField>
    <div v-for="shift in rule.work" :key="shift.day" class="shift">
      <CheckField v-model="shift.open">{{ t(`support.${shift.day}`) }}</CheckField>
      <div v-if="shift.open" class="times">
        <TextField v-model="shift.start" type="time" :label="t('support.start')" required/>
        <TextField v-model="shift.finish" type="time" :label="t('support.end')" required/>
      </div>
    </div>
    <Notice v-if="!validSchedule(rule)" tone="warning">{{ t('support.hoursInvalid') }}</Notice>
    <ActionButton type="submit" variant="primary" :disabled="!ws.online || !validSchedule(rule)">{{ t('common.save') }}</ActionButton>
  </form>
</template>

<style scoped>
.shift { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-12); border-top: var(--border-line); padding-top: var(--space-8); }
.shift > :first-child { flex: 1 1 128px; }
.times { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); flex: 2 1 234px; gap: var(--space-8); }
</style>
