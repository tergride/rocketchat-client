<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import type { Administration } from '@/domain/admin/console'
import type { Invitation } from '@/domain/admin/rooms'
import type { Workspace } from '@/app/sessions/workspace'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { ActionButton, Notice, SearchField, Spinner } from '@/ui/components'
import EmailInvitations from './EmailInvitations.vue'
import { fullTime } from '@/ui/shared/format'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const { busy, error, current, run } = useWorkspaceTask(ws)
const items = shallowRef<Invitation[]>([])
const query = ref('')
const copied = ref('')
const pending = shallowRef<Invitation>()
const room = (id: string) => ws.findRoom(id)?.title || id
const visible = computed(() => items.value.filter(item => room(item.room).toLowerCase().includes(query.value.toLowerCase().trim())))
const limit = ref(30)
function load() {
  pending.value = undefined
  void run(async () => {
    const list = await api.rooms.invitations()
    if (current()) items.value = list
  })
}
async function copy(item: Invitation) {
  try {
    await navigator.clipboard.writeText(ws.server.url + '/invite/' + item.id)
    copied.value = item.id
  } catch { error.value = t('chat.clipboard') }
}
const links = computed(() => ws.management.allowed('create-invite-links'))
onMounted(() => { if (links.value) load() })
</script>

<template>
  <EmailInvitations v-if="ws.management.allowed('bulk-register-user')" :ws="ws" :api="api"/>
  <ConfirmOperation v-if="links && pending" :target="room(pending.room)" :ws="ws" :title="t('admin.revoke')"
    :description="t('admin.revokeHint')" destructive :execute="() => api.rooms.revoke(pending!.id)" @cancel="pending = undefined" @done="load"/>
  <div v-else-if="links" class="stack">
    <SearchField v-model="query" :label="t('admin.findRoom')" :placeholder="t('admin.findRoom')" :clear-label="t('common.clear')"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <Spinner v-if="busy"/>
    <p v-else-if="!visible.length" class="help">{{ t('admin.noResults') }}</p>
    <div v-for="item in visible.slice(0, limit)" :key="item.id" class="separator">
      <strong>{{ room(item.room) }}</strong>
      <p class="help">{{ fullTime(item.created) }} · {{ t('admin.used', { count: item.used, max: item.limit || t('rooms.noLimit') }) }}</p>
      <p v-if="item.expires" class="help">{{ t('admin.expires', { time: fullTime(item.expires) }) }}</p>
      <div class="links">
        <ActionButton small @click="copy(item)">{{ t(copied === item.id ? 'chat.copiedLink' : 'chat.copyLink') }}</ActionButton>
        <ActionButton variant="danger" small :disabled="!ws.online" @click="pending = item">{{ t('admin.revoke') }}</ActionButton>
      </div>
    </div>
    <ActionButton v-if="visible.length > limit" @click="limit += 30">{{ t('admin.showMore') }}</ActionButton>
  </div>
</template>

<style scoped>
.links { display: flex; flex-wrap: wrap; gap: var(--space-8); margin-top: var(--space-8); }
</style>
