<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@/i18n'
import { ActionButton, Notice } from '@/ui/components'
import { settingsPermissions } from '@/domain/admin/settings'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import WorkspaceSettings from '@/ui/shared/WorkspaceSettings.vue'

const pending = ref(false)
const saved = ref(false)
defineProps<{ ws: Workspace; api: Administration }>()
</script>

<template>
  <div class="stack">
    <template v-if="ws.management.allowed('add-oauth-service')">
      <ConfirmOperation v-if="pending" :ws="ws" :target="ws.server.name" :title="t('admin.refreshLogin')"
        :description="t('admin.refreshLoginHint')" :execute="proof => api.configuration.refreshLogin(proof)"
        @cancel="pending = false" @done="pending = false; saved = true"/>
      <ActionButton v-else :disabled="!ws.online" @click="pending = true; saved = false">{{ t('admin.refreshLogin') }}</ActionButton>
      <Notice v-if="saved" role="status">{{ t('admin.saved') }}</Notice>
    </template>
    <WorkspaceSettings v-if="settingsPermissions.some(key => ws.management.allowed(key))" :ws="ws" :configuration="api.configuration"/>
  </div>
</template>
