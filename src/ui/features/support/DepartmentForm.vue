<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { SupportApi } from '@/domain/support/service'
import { splitList, type Department } from '@/domain/support/staff'
import { t } from '@/i18n'
import { CheckField, FormActions, Notice, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import MemberSelector from './MemberSelector.vue'

const { ws, api, department } = defineProps<{ ws: Workspace; api: SupportApi; department: Department }>()
const service = api.staff
const emit = defineEmits<{ done: []; cancel: [] }>()
const data = ref({ ...department })
const tags = ref(data.value.chatClosingTags.join(', '))
const namedSelection = (ids: string[]) => ids.filter(Boolean).map(id => ({ id, name: id }))
const allowed = shallowRef(namedSelection(department.departmentsAllowedToForward))
const fallback = shallowRef(namedSelection([department.fallbackForwardDepartment]))
const { busy, current, error, run } = useWorkspaceTask(ws)
onMounted(() => {
  if (allowed.value.length || fallback.value.length) {
    void service.choices('', 0, department.id).then(({ items }) => {
      if (!current()) return
      for (const selection of [allowed, fallback]) {
        selection.value = selection.value.map(row => items.find(item => item.id === row.id) ?? row)
      }
    }).catch(() => undefined)
  }
})
const valid = computed(() => !!data.value.name.trim() && !!data.value.email.trim() &&
  (!data.value.requestTagBeforeClosingChat || !!splitList(tags.value).length))
async function save() {
  if (!valid.value || !ws.online || !ws.management.allowed('manage-livechat-departments')) return
  if (await run(() => service.save({
    ...data.value, chatClosingTags: splitList(tags.value), departmentsAllowedToForward: allowed.value.map(row => row.id),
    fallbackForwardDepartment: fallback.value[0]?.id ?? '',
  }))) emit('done')
}
</script>

<template>
  <form class="stack" @submit.prevent="save">
    <div class="split">
      <TextField v-model="data.name" :label="t('admin.resourceName')" required/>
      <TextField v-model="data.email" type="email" :label="t('support.email')" required/>
    </div>
    <TextField v-model="data.description" :label="t('support.description')"/>
    <CheckField v-model="data.enabled">{{ t('support.active') }}</CheckField>
    <CheckField v-model="data.showOnRegistration">{{ t('support.inRegistration') }}</CheckField>
    <CheckField v-model="data.showOnOfflineForm">{{ t('support.inOffline') }}</CheckField>
    <CheckField v-model="data.requestTagBeforeClosingChat">{{ t('support.requireTag') }}</CheckField>
    <TextField v-model="tags" :label="t('support.tags')" :required="data.requestTagBeforeClosingChat"/>
    <CheckField v-model="data.allowReceiveForwardOffline">{{ t('support.transferOffline') }}</CheckField>
    <TextField v-model="data.waitingQueueMessage" :label="t('support.waitingText')"/>
    <TextField v-model="data.abandonedRoomsCloseCustomMessage" :label="t('support.abandonedText')"/>
    <TextField v-model="data.offlineMessageChannelName" :label="t('support.offlineChannel')"/>
    <MemberSelector v-model="fallback" single :exclude="department.id" :ws="ws" :label="t('support.fallback')"
      :read="(text, offset) => service.choices(text, offset, department.id, true)"/>
    <MemberSelector v-model="allowed" :exclude="department.id" :ws="ws" :label="t('support.allowed')"
      :read="(text, offset) => service.choices(text, offset, department.id)"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <FormActions submit :busy="busy" :disabled="!valid || !ws.online" @cancel="emit('cancel')">{{ t('common.save') }}</FormActions>
  </form>
</template>
