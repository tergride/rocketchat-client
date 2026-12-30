<script setup lang="ts">
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import WorkspaceSettings from '@/ui/shared/WorkspaceSettings.vue'

defineProps<{ ws: Workspace; api: Administration }>()
</script>

<template>
  <WorkspaceSettings :ws="ws" :configuration="api.configuration"/>
</template>
