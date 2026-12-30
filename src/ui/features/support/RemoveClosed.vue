<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { X } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { CleanupScope, SupportApi } from '@/domain/support/service'
import type { Department } from '@/domain/support/staff'
import { ChoiceGroup, FormActions, IconButton, Notice } from '@/ui/components'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import DepartmentSearch from './DepartmentSearch.vue'

const { ws, api, initial } = defineProps<{ ws: Workspace; api: SupportApi; initial?: Department }>()
const emit = defineEmits<{ cancel: []; removed: [count: number] }>()
const mode = ref<'departments' | 'all'>('departments')
const selected = shallowRef<Department[]>(initial ? [initial] : [])
const target = computed(() => mode.value === 'all' ? t('support.allDepartments') : selected.value.map(d => d.name.trim() || d.id).join(', '))
const description = computed(() => t(mode.value === 'all' ? 'support.clearClosedAll' : 'support.clearClosedHint'))
const pending = shallowRef<CleanupScope>()
let count = 0

function confirm() {
  if (mode.value === 'all') pending.value = { kind: 'all' }
  else if (selected.value.length) pending.value = { kind: 'departments', ids: selected.value.map(row => row.id) }
}
async function remove() {
  if (pending.value) count = await api.clearClosed(pending.value)
}
</script>

<template>
  <ConfirmOperation v-if="pending" :target="target" :ws="ws" :title="t('support.clearClosed')" :description="description"
    destructive type-name :execute="remove" @cancel="pending = undefined" @done="emit('removed', count)"/>
  <div v-else class="stack">
    <h3>{{ t('support.clearClosed') }}</h3>
    <ChoiceGroup v-model="mode" :label="t('support.archiveScope')" :options="[
      { id: 'departments', label: t('support.chooseDepartments') }, { id: 'all', label: t('support.allDepartments') },
    ]"/>
    <Notice tone="warning">{{ description }}</Notice>
    <template v-if="mode === 'departments'">
      <div v-for="item in selected" :key="item.id" class="toolbar">
        <bdi>{{ item.name }}</bdi>
        <IconButton :label="t('common.clear') + ' ' + item.name" @click="selected = selected.filter(row => row.id !== item.id)"><X/></IconButton>
      </div>
      <DepartmentSearch :api="api" :ws="ws" :chosen="selected" @select="selected = [...selected, $event]"/>
    </template>
    <FormActions :disabled="!target || !ws.online" destructive @confirm="confirm" @cancel="emit('cancel')">{{ t('support.clearClosed') }}</FormActions>
  </div>
</template>
