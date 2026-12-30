<script setup lang="ts">
import type { CustomField } from '@/domain/support/contacts'
import { TextField } from '@/ui/components'

defineProps<{ definitions: CustomField[] }>()
const values = defineModel<Record<string, string>>({ required: true })
</script>

<template>
  <TextField v-for="field in definitions" :key="field.id" :label="field.label" :required="field.required" :hint="field.regexp || undefined"
    :model-value="values[field.id] ?? ''" @update:model-value="values = { ...values, [field.id]: $event }"/>
</template>
