<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { ArrowLeft, UserPlus } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { AdminUser, Administration, UserAction, UserFilter } from '@/domain/admin/console'
import { t } from '@/i18n'
import { ActionButton, FilePicker, Notice, SearchField, SelectField, Spinner } from '@/ui/components'
import { fullTime, roleLabel } from '@/ui/shared/format'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import UserEditor from './UserEditor.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const query = ref('')
const role = ref('all')
const roles = shallowRef<{ value: string; label: string }[]>([])
onMounted(async () => {
  const values = await api.roles.list().catch(() => [])
  if (!ws.closedSession) roles.value = values.filter(item => !item.room).map(item => ({ value: item.id, label: item.name }))
})
const filter = ref<UserFilter>('all')
const filterOptions = computed(() => (['all', 'active', 'pending', 'deactivated'] as const).map(value => ({ value, label: t(`admin.${value}`) })))
const selected = shallowRef<AdminUser>()
const editing = ref(false)
const picker = ref<InstanceType<typeof FilePicker>>()
const photo = shallowRef<File>()
const action = ref<UserAction>()
const canSetPhoto = computed(() => writable.value && !!selected.value && !selected.value.federated && allowed('edit-other-user-avatar'))
async function uploadPhoto() {
  const user = selected.value
  if (!user || !canSetPhoto.value || !photo.value) return
  await api.setAvatar(user.id, photo.value)
  ws.account.refreshAvatar(user.username, '')
}
const saved = ref(false)
const task = useWorkspaceTask(ws)
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => [query.value, filter.value, role.value],
  offset => api.users(query.value, filter.value, role.value === 'all' ? '' : role.value, offset))

const allowed = (key: string) => ws.management.allowed(key)
const mail = ref<'ready' | 'off' | 'unknown'>()
watch(() => ws.online && allowed('send-mail'), async (allowed, _, onCleanup) => {
  mail.value = undefined
  if (!allowed) return
  let current = true
  onCleanup(() => { current = false })
  try {
    const ready = await api.smtpConfigured()
    if (current) mail.value = ready ? 'ready' : 'off'
  } catch {
    if (current) mail.value = 'unknown'
  }
}, { immediate: true })
const writable = computed(() => ws.online && selected.value?.id !== ws.user.id && selected.value?.type !== 'app')
const actions = computed(() => {
  const result: UserAction[] = []
  const target = selected.value
  if (!writable.value || !target) return result
  if (target.federated) return allowed('delete-user') ? ['delete' as const] : []
  if (allowed('edit-other-user-active-status')) result.push(target.active ? 'deactivate' : 'activate')
  if (mail.value === 'ready' && allowed('send-mail') && target.email) result.push('welcome')
  if (allowed('logout-other-user')) result.push('logout')
  if (allowed('edit-other-user-avatar')) result.push('resetAvatar')
  if (target.active && allowed('edit-other-user-totp') && ws.server.accountRules?.totp) result.push('resetTOTP')
  if (target.active && allowed('edit-other-user-e2ee') && ws.server.encryption) result.push('resetE2EKey')
  if (allowed('delete-user')) result.push('delete')
  return result
})
watch(actions, available => {
  if (action.value && !available.includes(action.value)) action.value = undefined
})
const description = computed(() => {
  if (action.value === 'resetE2EKey') return t('admin.resetKeyHint')
  if (action.value === 'delete') return t('admin.deleteHint')
  if (action.value === 'deactivate') return t('admin.disableHint')
  if (action.value === 'welcome') return selected.value?.email
  if (action.value === 'resetTOTP') return t('admin.resetCodeHint')
  return undefined
})

async function open(user: AdminUser) {
  saved.value = false
  await task.run(async () => {
    const data = await api.account(user.id)
    if (task.current()) selected.value = { ...data, federated: user.federated || data.federated }
  })
}

function done() {
  selected.value = action.value = undefined
  editing.value = false
  photo.value = undefined
  saved.value = true
  reset()
}
</script>

<template>
  <UserEditor v-if="editing" :ws="ws" :api="api" :user="selected" :mail="mail" @cancel="editing = false" @saved="done"/>
  <ConfirmOperation v-else-if="selected && photo && canSetPhoto" :ws="ws" :title="t('accounts.changeAvatar')"
    :target="selected.username" :description="photo.name" :execute="uploadPhoto" @cancel="photo = undefined" @done="done"/>
  <ConfirmOperation v-else-if="selected && action" :ws="ws" :title="t(`admin.${action}`)" :target="selected.username || selected.id"
    :destructive="!['activate', 'welcome'].includes(action)" :type-name="['delete', 'resetE2EKey', 'resetTOTP'].includes(action)"
    :description="description" :execute="proof => api.act(selected!, action!, proof)" @cancel="action = undefined" @done="done"/>
  <div v-else-if="selected" class="stack">
    <ActionButton variant="link" class="back" @click="selected = undefined"><ArrowLeft class="sm"/>{{ t('admin.back') }}</ActionButton>
    <div>
      <h4>{{ selected.name }} · @{{ selected.username }}</h4>
      <p v-if="selected.email">{{ selected.email }}</p>
      <p class="help">{{ selected.roles.map(roleLabel).join(' · ') }}</p>
      <p v-if="selected.lastLogin" class="help">{{ t('admin.lastLogin', { time: fullTime(selected.lastLogin) }) }}</p>
      <p v-if="selected.reason">{{ selected.reason }}</p>
    </div>
    <Notice v-if="selected.federated">{{ t('admin.federatedUser') }}</Notice>
    <div v-if="writable" class="split separator">
      <ActionButton v-if="allowed('edit-other-user-info') || allowed('edit-other-user-password')" :disabled="selected.federated" variant="primary" @click="editing = true">{{ t('admin.edit') }}</ActionButton>
      <template v-if="canSetPhoto">
        <FilePicker ref="picker" accept="image/png,image/jpeg,image/gif,image/webp" @pick="photo = $event[0]"/>
        <ActionButton @click="picker?.open()">{{ t('accounts.changeAvatar') }}</ActionButton>
      </template>
      <ActionButton v-for="id in actions" :key="id" :variant="id === 'delete' ? 'danger' : undefined" @click="action = id">{{ t(`admin.${id}`) }}</ActionButton>
    </div>
    <Notice v-else-if="selected.id === ws.user.id">{{ t('admin.self') }}</Notice>
  </div>
  <div v-else class="stack">
    <div class="toolbar">
      <SearchField v-model="query" :label="t('admin.findUser')" :clear-label="t('common.clear')" :placeholder="t('admin.findUser')"/>
      <ActionButton v-if="allowed('create-user')" :disabled="!writable || task.busy.value" @click="editing = true"><UserPlus class="sm"/>{{ t('admin.add') }}</ActionButton>
    </div>
    <div class="split">
      <div v-if="roles.length" class="field"><span>{{ t('admin.role') }}</span>
        <SelectField v-model="role" :label="t('admin.role')" :options="[{ value: 'all', label: t('admin.all') }, ...roles]"/>
      </div>
      <div class="field"><span>{{ t('admin.filter') }}</span><SelectField v-model="filter" :options="filterOptions" :label="t('admin.filter')"/></div>
    </div>
    <Notice v-if="saved" role="status">{{ t('admin.saved') }}</Notice>
    <Notice v-if="task.error.value" tone="error">{{ task.error.value }}</Notice>
    <Spinner v-if="task.busy.value"/>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="user in items" :key="user.id" :title="user.name || user.username || user.id" :disabled="task.busy.value"
        :subtitle="[user.username && '@' + user.username, user.email].filter(Boolean).join(' · ')"
        :detail="user.active ? user.roles.map(roleLabel).join(', ') : t('admin.inactive')" @select="open(user)"/>
    </WorkspaceResults>
  </div>
</template>
