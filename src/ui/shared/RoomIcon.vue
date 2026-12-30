<script setup lang="ts">
import { Globe, Hash, Headset, LockKeyhole, Shield } from '@lucide/vue'
import type { Room, RelatedRoom } from '@/domain/model'

defineProps<{ room?: Pick<Room, 'type' | 'encrypted' | 'abac' | 'federation'> | RelatedRoom }>()
</script>

<template>
  <Headset v-if="room && 'type' in room && room.type === 'l'"/>
  <Shield v-else-if="room && 'abac' in room && room.abac"/>
  <Globe v-else-if="room && 'federation' in room && room.federation && !room.encrypted"/>
  <LockKeyhole v-else-if="room && (room.encrypted || ('type' in room ? room.type === 'p' : room.privateRoom))"/>
  <Hash v-else/>
</template>
