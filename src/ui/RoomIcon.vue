<script setup lang="ts">
import { Hash, LockKeyhole } from '@lucide/vue'
import type { Room, RelatedRoom } from '../domain/model'

defineProps<{ room?: Pick<Room, 'type' | 'encrypted'> | RelatedRoom }>()
</script>

<template>
  <LockKeyhole v-if="room && (room.encrypted || ('type' in room ? room.type === 'p' : room.privateRoom))"/>
  <Hash v-else/>
</template>
