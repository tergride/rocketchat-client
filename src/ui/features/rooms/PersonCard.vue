<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Ellipsis, MessageSquare } from '@lucide/vue'
import { t } from '@/i18n'
import type { Room, User } from '@/domain/model'
import type { Workspace } from '@/app/sessions/workspace'
import { mutedInRoom, type MemberAction, type UserDetails } from '@/domain/members'
import { problem } from '@/domain/errors'
import type { TeamMemberChannel } from '@/domain/room-settings'
import TeamChannelSelection from './TeamChannelSelection.vue'
import { useClient } from '@/ui/composables/useClient'
import { ActionButton, FormActions, Menu, MenuItem, Notice, Spinner, TextArea } from '@/ui/components'
import Avatar from '@/ui/shared/Avatar.vue'
import { fullTime, localClock, offsetLabel, presenceLabel, roleLabel } from '@/ui/shared/format'

const { ws, person, room, banned } = defineProps<{ ws: Workspace; person: User; room: Room; banned: boolean }>()
const app = useClient()
const details = ref<UserDetails>(person)
const now = ref(Date.now())
let timer: ReturnType<typeof setTimeout>
function tick() {
  now.value = Date.now()
  timer = setTimeout(tick, 60000 - now.value % 60000)
}
onMounted(tick)
onBeforeUnmount(() => clearTimeout(timer))
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const reason = ref('')
const action = ref<MemberAction>()
const selected = ref(false)
const channels = ref<TeamMemberChannel[]>([])
const removeChannels = computed(() => action.value === 'remove' && room.teamMain && ws.management.allowed('view-all-team-channels', room))
const rejected = ref(false)
const membership = ref<boolean>()
const needsCheck = computed(() => !banned && room.type !== 'd' && room.type !== 'l' && !room.federated && !room.abac && details.value.id !== ws.user.id)
const roles = computed(() => needsCheck.value && !membership.value ? [] : ws.management.rolesFor(room.id, details.value.id))
const actions = computed(() => ws.management.actionsFor(room, details.value, banned)
  .filter(code => !needsCheck.value || membership.value || code === 'report' || code === 'ignore'))
const invite = computed(() => needsCheck.value && membership.value === false && ws.management.canInvite(room))
const presence = computed(() => ws.state.profiles.get(details.value.username)?.status ?? details.value.status)
const current = app.ui.person
const active = () => app.active === ws && app.ui.person === current && app.ui.dialog === 'person' && !ws.closedSession
const privateChat = computed(() => ws.state.rooms.find(r => !r.directMembers && r.peerId === details.value.id))
const canMessage = computed(() => ws.online && privateChat.value?.id !== room.id &&
  (details.value.id !== ws.user.id || ws.server.selfDM !== false) && (privateChat.value || ws.management.allowed('create-d', undefined, true)))
const enabled = (code: MemberAction) => {
  if (code === 'ignore') return !!room.ignored?.includes(details.value.id)
  if (code === 'block') return !!room.blocker
  if (code === 'mute') return mutedInRoom(room, details.value.username)
  return roles.value.includes(code)
}
function label(code: MemberAction, enable = !enabled(code)) {
  switch (code) {
    case 'ignore': return enable ? t('rooms.ignoreUser') : t('rooms.unignoreUser')
    case 'block': return enable ? t('rooms.blockUser') : t('rooms.unblockUser')
    case 'report': return t('chat.report')
    case 'mute': return enable ? t('rooms.muteMember') : t('rooms.unmuteMember')
    case 'remove': return room.teamMain ? t('rooms.removeFromTeam') : t('rooms.removeMember')
    case 'ban': return t('rooms.banUser')
    case 'unban': return t('rooms.unbanUser')
    default: return t(enable ? 'rooms.grantRole' : 'rooms.revokeRole', { role: roleLabel(code) })
  }
}
function select(code: MemberAction) {
  channels.value = []
  action.value = code
  selected.value = !enabled(code)
  error.value = reason.value = ''
}
const dangerous = (code: MemberAction, add = !enabled(code)) => ['ban', 'remove'].includes(code) || (code === 'block' && add)
const stale = computed(() => action.value && (rejected.value || !actions.value.includes(action.value) ||
  (action.value === 'owner' || action.value === 'moderator') && enabled(action.value) === selected.value))
const blocked = computed(() => !ws.online || stale.value || channels.value.length && !removeChannels.value || action.value === 'report' && !reason.value.trim())
onMounted(async () => {
  if (!ws.online || !ws.client.people) return
  loading.value = true
  try {
    const data = await ws.client.people.details(person)
    if (!active()) return
    details.value = data
    if (needsCheck.value) {
      const member = await ws.client.people.isMember(room.id, data.id)
      if (!active()) return
      membership.value = member
    }
    ws.state.profiles.set(data.username, { id: data.id, username: data.username, name: data.name,
      status: data.status, statusText: data.statusText })
  } catch (e) { error.value = t(problem(e).key) }
  finally { loading.value = false }
})
async function addMember() {
  if (!invite.value || busy.value || !active() || ws.room?.id !== room.id) return
  busy.value = true
  try {
    await ws.rooms.invite(room, details.value.id)
    if (active()) app.dialog('')
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}

async function submit(code?: MemberAction) {
  if (!active() || busy.value || !ws.online || !details.value.id || ws.room?.id !== room.id) return
  busy.value = true
  error.value = ''
  try {
    if (code) {
      if (blocked.value) return
      await ws.management.changeMember(room.id, details.value, code, selected.value, reason.value, {
        active,
        channels: removeChannels.value ? [...channels.value] : undefined,
      })
      if (!active()) return
      app.notice(code === 'report' ? 'chat.reported' : 'rooms.memberUpdated')
    } else {
      if (!canMessage.value) return
      if (privateChat.value) await ws.navigate(privateChat.value.id)
      else await ws.rooms.enter({ username: details.value.username }, active)
      if (!active()) return
      app.ui.mobileRoom = true
    }
    app.dialog('')
  } catch (e) {
    const { key } = problem(e)
    if (key === 'errors.memberChanged') rejected.value = true
    else error.value = t(key)
  } finally { busy.value = false }
}
</script>

<template>
  <div class="stack person-card">
    <div class="identity flex">
      <Avatar :ws="ws" :name="details.name" :username="details.username" preview presence size="large"/>
      <div class="grow">
        <h3>{{ details.name }}</h3>
        <div class="help">@{{ details.username }} <span v-if="presence"> · {{ presenceLabel[presence] }}</span></div>
        <p v-if="details.statusText">{{ details.statusText }}</p>
      </div>
      <Spinner v-if="loading" :label="t('common.loading')"/>
      <Menu v-if="!action && !rejected && actions.length && details.id" :label="t('rooms.memberActions')">
        <template #trigger><Ellipsis/></template>
        <MenuItem v-for="item in actions" :key="item" :disabled="busy" :danger="dangerous(item)"
          @select="select(item)">{{ label(item) }}</MenuItem>
      </Menu>
    </div>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <form v-if="action" class="stack" @submit.prevent="submit(action)">
      <Notice :tone="dangerous(action, selected) ? 'warning' : undefined">{{ label(action, selected) }} · {{ room.title }}
        <p v-if="action === 'ban'">{{ t('rooms.banHint') }}</p>
        <p v-else-if="action === 'block' && selected">{{ t('rooms.blockHint') }}</p>
        <p v-else-if="action === 'report'">{{ t('rooms.reportPersonHint') }}</p>
      </Notice>
      <Notice v-if="stale" tone="warning">{{ t('errors.memberChanged') }}</Notice>
      <TeamChannelSelection v-if="removeChannels" v-model="channels" :ws="ws" :room="room" :user-id="details.id" purpose="remove" :disabled="busy"/>
      <TextArea v-if="action === 'report'" v-model="reason" :rows="3" maxlength="1000" :label="t('chat.reportReason')" :placeholder="t('chat.reportReason')" required/>
      <FormActions :disabled="!!blocked"
        submit :busy="busy" :destructive="dangerous(action, selected)" @cancel="action = undefined">{{ label(action, selected) }}</FormActions>
    </form>
    <template v-else>
      <div v-if="roles.length || details.roles?.length" class="help">{{ [...new Set([...roles, ...details.roles ?? []])].map(roleLabel).join(' · ') }}</div>
      <p v-if="details.bio" class="bio">{{ details.bio }}</p>
      <dl>
        <template v-if="details.nickname"><dt>{{ t('accounts.nickname') }}</dt><dd>{{ details.nickname }}</dd></template>
        <template v-if="details.email"><dt>{{ t('accounts.email') }}</dt><dd>{{ details.email }}</dd></template>
        <template v-if="details.utcOffset != null"><dt>{{ t('rooms.zone') }}</dt><dd>{{ localClock(now, details.utcOffset) }} · {{ offsetLabel(details.utcOffset) }}</dd></template>
        <template v-if="details.created"><dt>{{ t('rooms.registered') }}</dt><dd>{{ fullTime(details.created) }}</dd></template>
        <template v-for="item in details.fields" :key="item.name"><dt>{{ item.name }}</dt><dd>{{ item.value }}</dd></template>
      </dl>
      <ActionButton v-if="invite" :disabled="busy" @click="addMember">{{ t('rooms.invite') }}</ActionButton>
      <ActionButton v-if="canMessage && details.id" variant="primary" :disabled="busy" @click="submit()"><MessageSquare/>{{ t('rooms.sendDM') }}</ActionButton>
      <ActionButton v-if="details.id === ws.user.id" @click="app.dialog('profile')">{{ t('accounts.myProfile') }}</ActionButton>
    </template>
  </div>
</template>

<style scoped>
.person-card { overflow-wrap: anywhere; }
.identity { gap: var(--space-12); }
.bio { white-space: pre-wrap; }
dl { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: var(--space-8); font-size: var(--text-small); }
dl:empty { display: none; }
dt { color: var(--secondary); }
dd { margin: 0; }
</style>
