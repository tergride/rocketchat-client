<script setup lang="ts">
defineProps<{ disabled?: boolean; required?: boolean }>()
const value = defineModel<boolean>({ required: true })
</script>

<template>
  <label class="check">
    <input v-model="value" type="checkbox" :disabled="disabled" :required="required"/>
    <span><slot/></span>
  </label>
</template>

<style scoped>
.check { display: flex; align-items: flex-start; gap: var(--space-10); cursor: pointer; color: var(--text); }
input { margin-top: var(--space-2); }
</style>
