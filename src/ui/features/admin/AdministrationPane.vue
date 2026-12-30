<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, shallowRef, watch } from 'vue'
import { ChartNoAxesColumn, WandSparkles, FileInput, Eye, Webhook, KeyRound, MailPlus, Inbox, SmilePlus, Music2, SlidersHorizontal, ChartNoAxesCombined, ShieldAlert, Smile, MessagesSquare, Ticket, ShieldCheck, Users } from '@lucide/vue'
import { sections, type AdminSection } from '@/domain/admin/access'
import type { Administration } from '@/domain/admin/console'
import type { Workspace } from '@/app/sessions/workspace'
import { t } from '@/i18n'
import { ActionButton, Notice, Spinner } from '@/ui/components'
import WorkspaceSections from '@/ui/shared/WorkspaceSections.vue'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const icons = { setup: WandSparkles, imports: FileInput, presence: Eye, hooks: Webhook, oauth: KeyRound, mailer: MailPlus, inboxes: Inbox, emoji: SmilePlus, sounds: Music2, settings: SlidersHorizontal, analytics: ChartNoAxesCombined, moderation: ShieldAlert, statuses: Smile, rooms: MessagesSquare, invites: Ticket, roles: ShieldCheck, overview: ChartNoAxesColumn, users: Users }
const panels = {
  overview: defineAsyncComponent(() => import('./OverviewSection.vue')),
  setup: defineAsyncComponent(() => import('./SetupSection.vue')),
  users: defineAsyncComponent(() => import('./UsersSection.vue')),
  roles: defineAsyncComponent(() => import('./RolesSection.vue')),
  invites: defineAsyncComponent(() => import('./InvitesSection.vue')),
  rooms: defineAsyncComponent(() => import('./RoomsSection.vue')),
  moderation: defineAsyncComponent(() => import('./ModerationSection.vue')),
  statuses: defineAsyncComponent(() => import('./StatusesSection.vue')),
  presence: defineAsyncComponent(() => import('./PresenceSection.vue')),
  emoji: defineAsyncComponent(() => import('./MediaSection.vue')),
  sounds: defineAsyncComponent(() => import('./MediaSection.vue')),
  inboxes: defineAsyncComponent(() => import('./InboxesSection.vue')),
  mailer: defineAsyncComponent(() => import('./MailerSection.vue')),
  hooks: defineAsyncComponent(() => import('./IntegrationsSection.vue')),
  oauth: defineAsyncComponent(() => import('./OAuthSection.vue')),
  imports: defineAsyncComponent(() => import('./ImportsSection.vue')),
  settings: defineAsyncComponent(() => import('./SettingsSection.vue')),
  analytics: defineAsyncComponent(() => import('./AnalyticsSection.vue')),
}
const { ws } = defineProps<{ ws: Workspace }>()
const { error, busy, current, run } = useWorkspaceTask(ws)
const api = shallowRef<Administration>()
const options = computed(() => sections(permission => ws.management.allowed(permission), ws.server.managePresence)
  .filter(id => id !== 'setup' || ws.server.setup === 'in_progress' && ws.user.roles?.includes('admin'))
  .map(id => ({ id, label: t(`admin.${id}`), icon: icons[id] })))
const selected = ref<AdminSection>(options.value.find(option => option.id === 'setup')?.id ?? options.value[0]?.id ?? 'overview')
watch(options, value => {
  if (value[0] && !value.some(item => item.id === selected.value)) selected.value = value[0].id
})

function load() {
  void run(async () => {
    const client = await ws.client.administration?.()
    if (current()) api.value = client
  })
}
onMounted(load)
</script>

<template>
  <div v-if="busy || error || !options.length || !api" class="loading stack">
    <Spinner v-if="busy"/>
    <template v-else-if="error">
      <Notice tone="error">{{ error }}</Notice>
      <ActionButton @click="load">{{ t('common.retry') }}</ActionButton>
    </template>
    <Notice v-else>{{ t('admin.noAccess') }}</Notice>
  </div>
  <WorkspaceSections v-else v-model="selected" :title="t('admin.sections')" :sections="options" :server="ws.server.url" :read-only="selected !== 'setup' && ws.server.readOnly">
    <component :is="panels[selected]" :key="selected" :ws="ws" :api="api"
      v-bind="selected === 'emoji' ? { kind: 'emoji' } : selected === 'sounds' ? { kind: 'sound' } : {}"/>
  </WorkspaceSections>
</template>

<style scoped>
.loading { padding: var(--dialog-gutter); }
</style>
