<script setup lang="ts">
import { t } from '@/i18n'
import type { Directory, RelatedRoom } from '@/domain/model'
import RoomIcon from '@/ui/shared/RoomIcon.vue'

defineProps<{ room: Directory['rooms'][number] | RelatedRoom; joined: boolean }>()
</script>

<template>
  <button type="button" class="list-entry">
    <RoomIcon :room="'privateRoom' in room ? room : undefined"/>
    <span class="grow clip">{{ room.title }}</span>
    <span class="help">{{ joined ? t('common.open') : t('common.join') }}</span>
  </button>
</template>
