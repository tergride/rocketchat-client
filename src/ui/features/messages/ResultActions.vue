<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { Ellipsis, Forward, Hash, Pin, Star } from '@lucide/vue'
import { t } from '@/i18n'
import type { Message } from '@/domain/model'
import type { Workspace } from '@/app/sessions/workspace'
import { Menu, MenuItem } from '@/ui/components'
import ThreadFollowButton from './ThreadFollowButton.vue'

const MessageTaskDialog = defineAsyncComponent(() => import('./MessageTaskDialog.vue'))
const { message, ws } = defineProps<{ message: Message; ws: Workspace }>()
const allowed = computed(() => ws.actions.allowed(message))
const forwarding = ref(false)
</script>

<template>
  <Menu :label="t('chat.actions')">
    <template #trigger><Ellipsis class="sm"/></template>
    <MenuItem @select="ws.jump(message, true)"><Hash/>{{ t('chat.openOriginal') }}</MenuItem>
    <ThreadFollowButton v-if="ws.server.threads && !message.thread" :ws="ws" :root="message"/>
    <MenuItem v-if="allowed.star" :disabled="!ws.online" @select="ws.run(() => ws.actions.flag(message, 'star'))">
      <Star/>{{ message.starred ? t('chat.unstar') : t('chat.star') }}
    </MenuItem>
    <MenuItem v-if="allowed.pin" :disabled="!ws.online" @select="ws.run(() => ws.actions.flag(message, 'pin'))">
      <Pin/>{{ message.pinned ? t('chat.unpin') : t('chat.pin') }}
    </MenuItem>
    <MenuItem v-if="allowed.forward" :disabled="!ws.online" @select="forwarding = true"><Forward/>{{ t('chat.forward') }}</MenuItem>
  </Menu>
  <MessageTaskDialog v-if="forwarding" task="forward" :ws="ws" :message="message" @close="forwarding = false"/>
</template>
