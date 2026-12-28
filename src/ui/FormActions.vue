<script setup lang="ts">
import ActionButton from './ActionButton.vue'

defineProps<{ submit?: boolean; destructive?: boolean; small?: boolean; disabled?: boolean; busy?: boolean }>()
const emit = defineEmits<{ cancel: []; confirm: [] }>()
</script>

<template>
  <div class="actions">
    <ActionButton :small="small" :disabled="busy" @click="emit('cancel')">Отмена</ActionButton>
    <ActionButton :type="submit ? 'submit' : 'button'" :small="small" :variant="destructive ? 'negative' : 'primary'"
      :disabled="disabled || busy" @click="emit('confirm')"><slot/></ActionButton>
  </div>
</template>
