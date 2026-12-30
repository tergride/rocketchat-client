<script setup lang="ts">
import { Bell, BellOff, CheckCheck, CircleDot, EyeOff, Headset, Star } from '@lucide/vue'
import { t } from '@/i18n'
import { canMarkRead, hasUnread } from '@/domain/room-list'
import type { Room } from '@/domain/model'
import type { Workspace } from '@/app/sessions/workspace'
import { MenuItem, MenuSeparator } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

defineProps<{ room: Room; ws: Workspace }>()
const app = useClient()
</script>

<template>
  <MenuItem :disabled="!ws.online" @select="ws.run(() => ws.rooms.toggle(room, 'favorite'))">
    <Star/>{{ room.favorite ? t('rooms.unfavorite') : t('rooms.favorite') }}
  </MenuItem>
  <MenuItem :disabled="!ws.online" @select="ws.run(() => ws.rooms.toggle(room, 'muted'))">
    <Bell v-if="room.muted"/><BellOff v-else/>{{ room.muted ? t('rooms.unmute') : t('rooms.mute') }}
  </MenuItem>
  <MenuItem :disabled="!ws.online || ws.rooms.activeReads.has(room.id) || !canMarkRead(room)"
    @select="room.threadUnread.length ? app.confirmRead([room]) : ws.rooms.read(room, hasUnread(room))">
    <CheckCheck v-if="hasUnread(room)"/><CircleDot v-else/>{{ hasUnread(room) ? t('rooms.markRead') : t('rooms.markUnread') }}
  </MenuItem>
  <MenuSeparator/>
  <MenuItem v-if="room.type === 'l'" :disabled="!ws.online" @select="app.support(room.id)"><Headset/>{{ t('support.details') }}</MenuItem>
  <MenuItem v-else :disabled="!ws.online" @select="app.hideRoom(room)"><EyeOff/>{{ t('rooms.hideFromList') }}</MenuItem>
</template>
