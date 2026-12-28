<script setup lang="ts">
import { t } from '@/i18n'
import { IconButton, MenuItem } from '@/ui/components'
import { computed } from 'vue'
import { Bell, BellOff } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { Message } from '@/domain/model'

const props = defineProps<{ ws: Workspace; root: Message; iconOnly?: boolean }>()
const label = computed(() => props.root.following ? t('chat.unfollow') : t('chat.follow'))
function toggle() {
  const { ws, root } = props
  void ws.run(() => ws.actions.flag(root, 'follow'))
}
</script>

<template>
  <component :is="iconOnly ? IconButton : MenuItem" :label="iconOnly ? label : undefined"
    :disabled="!ws.actions.canChangeFollow(root)" v-on="iconOnly ? { click: toggle } : { select: toggle }">
    <BellOff v-if="root.following"/><Bell v-else/>
    <template v-if="!iconOnly">{{ label }}</template>
  </component>
</template>
