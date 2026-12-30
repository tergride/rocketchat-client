<script setup lang="ts">
import type { CustomField } from '@/domain/profile'
import { TextField, SelectField } from '@/ui/components'
defineProps<{ fields: CustomField[] }>()
</script>

<template>
  <template v-for="field in fields" :key="field.name">
    <label v-if="field.options?.length" class="field">{{ field.label }}
      <SelectField v-model="field.value" :label="field.label" :disabled="field.disabled" :required="field.required"
        :options="field.options.map(value => ({ value, label: value }))"/>
    </label>
    <TextField v-else v-model="field.value" :label="field.label" :required="field.required"
      :minlength="field.minLength" :maxlength="field.maxLength" :disabled="field.disabled"/>
  </template>
</template>
