<script setup lang="ts">
const value = defineModel<number>({ required: true })

function commit(event: Event) {
  const field = event.target as HTMLInputElement
  const next = field.valueAsNumber
  // Zero disables a limit. Require an explicit zero instead of interpreting invalid input as unlimited.
  if (Number.isSafeInteger(next) && next >= 0) value.value = next
  else field.value = String(value.value)
}
</script>

<template>
  <input class="input" type="number" min="0" step="1" :value="value" @change="commit"/>
</template>
