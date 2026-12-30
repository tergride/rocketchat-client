<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { language } from '@/i18n'
import type { MessageTimestamp } from '@/domain/timestamp'
import { clockFormat, fullTime } from '@/ui/shared/format'
import { Hint } from '@/ui/components'

const props = defineProps<{ timestamp: MessageTimestamp }>()
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
watch(() => props.timestamp.format, format => {
  clearInterval(timer)
  now.value = Date.now()
  if (format === 'R') timer = setInterval(() => { now.value = Date.now() }, 30000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(timer))

const text = computed(() => {
  const { time, format } = props.timestamp
  const hourCycle = clockFormat.value === 'auto' ? undefined : clockFormat.value
  if (format === 'R') {
    const diff = (time - now.value) / 1000
    const magnitude = Math.abs(diff)
    const [unit, scale] = magnitude < 60 ? ['second', 1] as const : magnitude < 3600 ? ['minute', 60] as const :
      magnitude < 86400 ? ['hour', 3600] as const : magnitude < 30 * 86400 ? ['day', 86400] as const :
        magnitude < 365 * 86400 ? ['month', 30 * 86400] as const : ['year', 365 * 86400] as const
    return new Intl.RelativeTimeFormat(language.value, { numeric: 'auto' }).format(Math.round(diff / scale), unit)
  }
  return new Intl.DateTimeFormat(language.value, {
    hourCycle, timeStyle: format === 'T' ? 'medium' : format === 'd' || format === 'D' ? undefined : 'short',
    dateStyle: format === 'd' ? 'short' : format === 'D' || format === 'f' ? 'long' : format === 'F' ? 'full' : undefined,
  }).format(time)
})
</script>

<template>
  <Hint :text="fullTime(timestamp.time)"><time :datetime="new Date(timestamp.time).toISOString()">{{ text }}</time></Hint>
</template>

<style scoped>
time { background: var(--hover); border-radius: var(--radius-inline); padding-inline: var(--space-4); font-variant-numeric: tabular-nums; }
</style>
