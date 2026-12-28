<script setup lang="ts">
import { computed } from 'vue'
import { Bell, BellOff } from '@lucide/vue'
import type { Workspace } from '../app/workspace'
import type { Message } from '../domain/model'
import IconButton from './IconButton.vue'

const props = defineProps<{ ws: Workspace; root: Message; iconOnly?: boolean }>()
const label = computed(() => props.root.following ? 'Не следить за тредом' : 'Следить за тредом')
function toggle() {
  const { ws, root } = props
  void ws.run(() => ws.flag(root, 'follow'))
}
</script>

<template>
  <component :is="iconOnly ? IconButton : 'button'" :label="iconOnly ? label : undefined"
    :disabled="!ws.canChangeFollow(root)" @click="toggle">
    <BellOff v-if="root.following"/><Bell v-else/>
    <template v-if="!iconOnly">{{ label }}</template>
  </component>
</template>
