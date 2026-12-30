<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Workspace } from '@/app/sessions/workspace'
import { asEmoji, customCode } from '@/domain/markup'

const props = defineProps<{ code: string; ws: Workspace }>()
const src = ref('')
watch([() => props.code, () => props.ws, () => props.ws.online, () => props.ws.emojis.version(props.code)], async ([code, ws, online], _, cleanup) => {
  src.value = ''
  if (!online || !customCode(code)) return
  let active = true
  let href = ''
  cleanup(() => {
    active = false
    if (href) URL.revokeObjectURL(href)
  })
  const image = await ws.emojis.image(code)
  if (active && image) {
    href = URL.createObjectURL(image)
    src.value = href
  }
}, { immediate: true })
</script>

<template>
  <img v-if="src" class="custom-emoji" :alt="code" :title="code" :src="src" @error="src = ''"/>
  <span v-else-if="customCode(code)" class="emoji-fallback">{{ code }}</span>
  <template v-else>{{ asEmoji(code) }}</template>
</template>

<style scoped>
.custom-emoji { display: inline-block; vertical-align: middle; object-fit: contain; width: 1.4em; height: 1.4em; }
</style>
