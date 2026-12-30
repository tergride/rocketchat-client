<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { activeModal } from './useOverlay'

const fullscreen = shallowRef<Element | null>(document.fullscreenElement)
const host = computed(() => {
  if (fullscreen.value && !fullscreen.value.contains(activeModal.value ?? null)) return fullscreen.value
  return activeModal.value ?? 'body'
})
function updateHost() { fullscreen.value = document.fullscreenElement }
onMounted(() => document.addEventListener('fullscreenchange', updateHost))
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', updateHost))
</script>

<template>
  <Teleport :to="host"><slot/></Teleport>
</template>
