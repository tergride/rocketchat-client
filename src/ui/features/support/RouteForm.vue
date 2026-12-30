<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { t } from '@/i18n'
import type { Conversation, Destination, Routing, SupportApi } from '@/domain/support/service'
import type { Workspace } from '@/app/sessions/workspace'
import { ChoiceGroup, FormActions, SearchField, TextField } from '@/ui/components'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'

const { ws, api, room } = defineProps<{ ws: Workspace; api: SupportApi; room: Conversation; busy: boolean }>()
const emit = defineEmits<{ route: [target: Routing, comment: string]; cancel: [] }>()
const query = ref('')
const mode = ref<'agent' | 'department'>('agent')
const selected = shallowRef<Destination>()
const comment = ref('')
const department = computed(() => mode.value === 'department')
const { items, total, busy: pending, load, error } = usePagedResults(ws, () => [query.value, mode.value],
  offset => api.destinations(department.value, query.value, offset, !room.inquiry))
watch([mode, query], () => { selected.value = undefined })
function route() {
  const id = selected.value?.id
  if (id) emit('route', department.value ? { departmentId: id } : { userId: id }, comment.value.trim())
}
</script>

<template>
  <ChoiceGroup v-if="!room.inquiry" v-model="mode" :label="t('support.route')" :options="[
    { id: 'agent', label: t('support.agent') }, { id: 'department', label: t('support.department') },
  ]"/>
  <SearchField v-model="query" :label="t('common.search')" :placeholder="t('common.search')" :clear-label="t('common.clear')"/>
  <WorkspaceResults v-if="!selected" :count="items.length" :total="total" :busy="pending" :error="error" @load="load">
    <WorkspaceRow v-for="row in items" :key="row.id" :title="row.name" :subtitle="row.username"
      :detail="department ? '' : t(row.available ? 'support.receiving' : 'support.away')"
      :disabled="department ? row.id === room.department : row.id === room.agent || (!room.inquiry && !row.available)" @select="selected = row"/>
  </WorkspaceResults>
  <template v-else>
    <WorkspaceRow :title="selected.name" :subtitle="t('support.change')" @select="selected = undefined"/>
    <TextField v-if="!room.inquiry" v-model="comment" :label="t('support.comment')"/>
  </template>
  <FormActions :disabled="!selected || !ws.online" :busy="busy" @cancel="emit('cancel')" @confirm="route">{{ t(room.inquiry ? 'support.assignInquiry' : 'support.route') }}</FormActions>
</template>
