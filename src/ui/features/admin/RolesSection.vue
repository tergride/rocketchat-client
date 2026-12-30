<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { Check, Minus } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import { ClientError } from '@/domain/errors'
import type { Permission } from '@/domain/permissions'
import { visiblePermission, type Role } from '@/domain/admin/roles'
import { ActionButton, ChoiceGroup, Notice, SearchField, SelectField, Spinner } from '@/ui/components'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import RoleMembers from './RoleMembers.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const { busy, error, run, current } = useWorkspaceTask(ws)
const access = computed(() => ws.management.allowed('access-permissions'))
const tabs = computed(() => {
  const values: ('rights' | 'configuration' | 'members')[] = []
  if (access.value) values.push('rights')
  if (ws.management.allowed('access-setting-permissions')) values.push('configuration')
  if (access.value) values.push('members')
  return values.map(id => ({ id, label: t(`admin.${id}`) }))
})
const tab = ref<'rights' | 'configuration' | 'members'>(access.value ? 'rights' : 'configuration')
const query = ref('')
const selected = ref('')
const roles = shallowRef<Role[]>([])
const rights = computed(() => ws.management.permissions)
const role = computed(() => roles.value.find(item => item.id === selected.value))
const pending = shallowRef<Permission>()
const deleting = ref(false)
const granted = (permission: Permission) => permission.roles.includes(selected.value)
const filtered = computed(() => rights.value.filter(item => item.setting === (tab.value === 'configuration') &&
  item.id.toLowerCase().includes(query.value.trim().toLowerCase()) && visiblePermission(item.id)))
const limit = ref(40)
watch([query, selected, tab], () => { limit.value = 40; pending.value = undefined; deleting.value = false })

function load(refresh = false) {
  void run(async () => {
    const [names] = await Promise.all([api.roles.list(), ws.management.loadPermissions(refresh || !rights.value.length)])
    if (!current()) return
    roles.value = names
    if (!role.value) selected.value = names.find(item => item.id === 'user')?.id ?? names[0]?.id ?? ''
  })
}

async function change() {
  const target = role.value
  if (!target || !access.value) return
  const permission = pending.value
  if (permission) {
    const current = rights.value.find(item => item.id === permission.id)
    if (!current || granted(current) !== granted(permission)) throw new ClientError('conflict', 'admin.permissionChanged')
    const grant = !granted(permission)
    await api.roles.permission(target, permission.id, grant)
    ws.management.permissionSaved(permission, target.id, grant)
  } else if (deleting.value) await api.roles.delete(target)
}
function done() {
  pending.value = undefined
  if (deleting.value) {
    deleting.value = false
    load(true)
  }
}
onMounted(() => load())
</script>

<template>
  <div class="stack">
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <ActionButton v-if="error" @click="load(true)">{{ t('common.retry') }}</ActionButton>
    <Spinner v-if="busy"/>
    <template v-else-if="role">
      <ConfirmOperation v-if="pending || deleting" :ws="ws" :target="role.name" :execute="change"
        :title="t(!pending ? 'admin.deleteRole' : granted(pending) ? 'admin.deny' : 'admin.grant')"
        :destructive="!pending || granted(pending)" :type-name="deleting || pending?.id === 'access-permissions'"
        :description="pending && pending.id + (pending.roles.length === 1 && granted(pending) ? ' · ' + t('admin.lastRole') : '')"
        @done="done" @cancel="pending = undefined; deleting = false"/>
      <template v-else>
        <SelectField v-model="selected" :label="t('admin.role')" :options="roles.map(item => ({ value: item.id, label: item.name }))"/>
        <div class="help">
          <p>{{ role.description || role.name }} · {{ t(role.room ? 'admin.roomScope' : 'admin.userScope') }}</p>
          <p v-if="role.mandatory2fa">{{ t('admin.mandatory') }}</p>
        </div>
        <ChoiceGroup v-if="tabs.length > 1" v-model="tab" :options="tabs" :label="t('admin.roles')"/>
        <template v-if="tab === 'members' && access">
          <RoleMembers :key="role.id" :ws="ws" :api="api.roles" :role="role"/>
          <ActionButton v-if="!role.protected && ws.online" variant="danger" @click="deleting = true">{{ t('admin.deleteRole') }}</ActionButton>
        </template>
        <template v-else>
          <SearchField v-model="query" :label="t('admin.findPermission')" :clear-label="t('common.clear')" :placeholder="t('admin.findPermission')"/>
          <p v-if="!filtered.length" class="help">{{ t('admin.noResults') }}</p>
          <div v-else>
            <WorkspaceRow v-for="item in filtered.slice(0, limit)" :key="item.id" :title="item.id"
              :disabled="!access || !ws.online" :detail="t(granted(item) ? 'admin.granted' : 'admin.denied')" @select="pending = item">
              <template #icon><Check v-if="granted(item)" class="granted sm"/><Minus v-else class="sm"/></template>
            </WorkspaceRow>
          </div>
          <ActionButton v-if="filtered.length > limit" @click="limit += 40">{{ t('admin.showMore') }}</ActionButton>
        </template>
      </template>
    </template>
  </div>
</template>

<style scoped>
.granted { color: var(--accent-text); }
</style>
