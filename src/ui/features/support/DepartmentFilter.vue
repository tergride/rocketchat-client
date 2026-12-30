<script setup lang="ts">
import { ref } from 'vue'
import { Filter, X } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { SupportApi } from '@/domain/support/service'
import type { Department } from '@/domain/support/staff'
import { ActionButton, IconButton } from '@/ui/components'
import DepartmentSearch from './DepartmentSearch.vue'

defineProps<{ ws: Workspace; api: SupportApi; disabled?: boolean }>()
const value = defineModel<Department>()
const choosing = ref(false)
</script>

<template>
  <div class="stack">
    <div class="flex">
      <ActionButton variant="link" :aria-expanded="choosing" :disabled="disabled" @click="choosing = !choosing">
        <Filter class="sm"/>{{ value?.name || t('support.limitDepartment') }}
      </ActionButton>
      <IconButton v-if="value" :label="t('common.clear')" :disabled="disabled" @click="value = undefined; choosing = false"><X/></IconButton>
    </div>
    <DepartmentSearch v-if="choosing && !disabled" :ws="ws" :api="api" @select="value = $event; choosing = false"/>
  </div>
</template>
