<script setup lang="ts">
import { t } from '@/i18n'
import ActionButton from './ActionButton.vue'

defineProps<{ submit?: boolean; destructive?: boolean; small?: boolean; disabled?: boolean; busy?: boolean }>()
const emit = defineEmits<{ cancel: []; confirm: [] }>()
</script>

<template>
  <div class="actions" :aria-busy="busy">
    <ActionButton :small="small" :disabled="busy" @click="emit('cancel')">{{ t('common.cancel') }}</ActionButton>
    <ActionButton :type="submit ? 'submit' : 'button'" :small="small" :variant="destructive ? 'negative' : 'primary'"
      :disabled="disabled || busy" @click="!submit && emit('confirm')"><slot/></ActionButton>
  </div>
</template>
