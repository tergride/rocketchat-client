<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ multiple?: boolean; accept?: string }>()
const emit = defineEmits<{ pick: [files: File[]] }>()
const input = ref<HTMLInputElement>()

function pick() {
  const field = input.value
  if (!field?.files?.length) return
  const files = Array.from(field.files)
  field.value = ''
  emit('pick', files)
}

defineExpose({ open: () => input.value?.click() })
</script>

<template>
  <input ref="input" type="file" hidden :accept="accept" :multiple="multiple" @change="pick"/>
</template>
