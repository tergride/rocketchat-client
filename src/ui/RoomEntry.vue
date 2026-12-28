<script setup lang="ts">
import type { Directory, RelatedRoom } from '../domain/model'
import RoomIcon from './RoomIcon.vue'

defineProps<{ room: Directory['rooms'][number] | RelatedRoom; joined: boolean }>()
</script>

<template>
  <button type="button" class="list-entry">
    <RoomIcon :room="'privateRoom' in room ? room : undefined"/>
    <span class="grow clip">{{ room.title }}</span>
    <span class="help">{{ joined ? 'Открыть' : 'Вступить' }}</span>
  </button>
</template>
