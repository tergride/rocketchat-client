<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Role, RoleApi } from '@/domain/admin/roles'
import { ActionButton, Notice, SelectField, TextField } from '@/ui/components'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import { usePagedResults } from '@/ui/composables/usePagedResults'

const { api, ws, role } = defineProps<{ api: RoleApi; ws: Workspace; role: Role }>()
const room = ref('')
const rooms = computed(() => [{ value: '', label: t('admin.selectRoom') }, ...ws.state.rooms
  .filter(row => row.type !== 'd').map(row => ({ value: row.id, label: row.title || row.name }))])
const scoped = computed(() => !role.room || !!room.value)
const name = ref('')
const canAdd = computed(() => ws.online && (role.id !== 'admin' || ws.management.allowed('assign-admin-role')))
const change = shallowRef<{ name: string; add: boolean }>()
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => room.value, async offset =>
  scoped.value ? api.members(role, room.value, offset) : { items: [], total: 0 })
function done() {
  change.value = undefined
  name.value = ''
  reset()
}
</script>

<template>
  <ConfirmOperation v-if="change" :ws="ws" :title="t(change.add ? 'admin.assign' : 'admin.unassign')"
    :destructive="!change.add" :target="change.name" :type-name="role.id === 'admin'" :description="role.name"
    :execute="() => api.membership(role, room, change!.name, change!.add)" @done="done" @cancel="change = undefined"/>
  <template v-else>
    <template v-if="role.room">
      <SelectField v-model="room" :options="rooms" :label="t('admin.selectRoom')"/>
      <Notice v-if="!room">{{ t('admin.selectRoom') }}</Notice>
    </template>
    <template v-if="scoped">
      <form v-if="canAdd" class="stack" @submit.prevent="change = { add: true, name: name.trim() }">
        <TextField v-model="name" :label="t('admin.username')" autocomplete="off" required/>
        <ActionButton type="submit" :disabled="!name.trim() || name.trim().toLowerCase() === ws.user.username.toLowerCase()">{{ t('admin.assign') }}</ActionButton>
      </form>
      <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
        <WorkspaceRow v-for="member in items" :key="member.id" :title="member.name || member.username" :subtitle="'@' + member.username"
          :detail="t('admin.unassign')" :disabled="!ws.online || member.id === ws.user.id || !member.username || role.id === 'admin' && !canAdd"
          @select="change = { add: false, name: member.username }"/>
      </WorkspaceResults>
    </template>
  </template>
</template>
