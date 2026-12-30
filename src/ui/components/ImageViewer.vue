<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from '@lucide/vue'
import { t } from '@/i18n'
import ActionButton from './ActionButton.vue'
import IconButton from './IconButton.vue'
import { activeModal } from './useOverlay'

const props = defineProps<{ src: string; label: string; previous?: boolean; next?: boolean; busy?: boolean }>()
const emit = defineEmits<{ close: []; previous: []; next: [] }>()
const viewport = ref<HTMLElement>()
const image = ref<HTMLImageElement>()
const zoom = ref(1)
const x = ref(0)
const y = ref(0)
const min = 0.5
const max = 8
const fingers = new Map<number, { x: number; y: number }>()
let observer: ResizeObserver | undefined
let backdropPress: { x: number; y: number } | undefined

let swipe: { id: number; x: number; y: number } | undefined

watch(() => props.src, () => {
  zoom.value = 1
  x.value = y.value = 0
  swipe = backdropPress = undefined
  fingers.clear()
})

function constrain() {
  const box = viewport.value
  const img = image.value
  if (!box || !img) return
  const clamp = (n: number, size: number) => Math.sign(n) * Math.min(Math.abs(n), Math.max(0, size / 2))
  x.value = clamp(x.value, img.offsetWidth * zoom.value - box.clientWidth)
  y.value = clamp(y.value, img.offsetHeight * zoom.value - box.clientHeight)
}

function scale(next: number, px = 0, py = 0) {
  const value = Math.max(min, Math.min(max, next))
  const ratio = value / zoom.value
  // Keep the image point under the cursor or the midpoint of the two fingers.
  x.value = px + (x.value - px) * ratio
  y.value = py + (y.value - py) * ratio
  zoom.value = value
  constrain()
}

function relative(event: MouseEvent) {
  const rect = viewport.value!.getBoundingClientRect()
  return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 }
}

function wheel(event: WheelEvent) {
  const point = relative(event)
  if (event.deltaY) scale(zoom.value * (event.deltaY < 0 ? 1.2 : 1 / 1.2), point.x, point.y)
}
function toggle(event: MouseEvent) {
  const point = relative(event)
  scale(zoom.value === 1 ? 2 : 1, point.x, point.y)
}
function down(event: PointerEvent) {
  if (event.button !== 0 || fingers.size >= 2) return
  const element = event.target as HTMLElement
  element.setPointerCapture(event.pointerId)
  const point = relative(event)
  backdropPress = !fingers.size && element === viewport.value ? point : undefined
  swipe = event.pointerType === 'touch' && !fingers.size && zoom.value <= 1
    ? { id: event.pointerId, ...point } : undefined
  fingers.set(event.pointerId, point)
}
function up(event: PointerEvent) {
  const start = swipe
  swipe = undefined
  if (!start || start.id !== event.pointerId || fingers.size !== 1 || zoom.value > 1 || props.busy) return
  const point = relative(event)
  const dx = point.x - start.x
  if (Math.abs(dx) < 52 || Math.abs(dx) < Math.abs(point.y - start.y) * 1.5) return
  backdropPress = undefined
  if (dx > 0 && props.previous) emit('previous')
  if (dx < 0 && props.next) emit('next')
}
function move(event: PointerEvent) {
  const last = fingers.get(event.pointerId)
  if (!last) return
  const point = relative(event)
  if (backdropPress && Math.hypot(point.x - backdropPress.x, point.y - backdropPress.y) > 5) backdropPress = undefined
  const other = Array.from(fingers.values()).find(p => p !== last)
  if (other) {
    const distance = Math.hypot(last.x - other.x, last.y - other.y)
    if (distance > 0) {
      const ratio = Math.hypot(point.x - other.x, point.y - other.y) / distance
      scale(zoom.value * ratio, (last.x + other.x) / 2, (last.y + other.y) / 2)
    }
  }
  x.value += (point.x - last.x) / fingers.size
  y.value += (point.y - last.y) / fingers.size
  constrain()
  fingers.set(event.pointerId, point)
}
function keys(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
  if (activeModal.value && !activeModal.value.contains(viewport.value ?? null)) return
  if (event.key === 'ArrowLeft' && props.previous && !props.busy) emit('previous')
  else if (event.key === 'ArrowRight' && props.next && !props.busy) emit('next')
  else if (event.key === '+' || event.key === '=') scale(zoom.value * 1.25)
  else if (event.key === '-') scale(zoom.value / 1.25)
  else if (event.key === '0') scale(1)
  else return
  event.preventDefault()
}

onMounted(() => {
  observer = new ResizeObserver(constrain)
  observer.observe(viewport.value!)
  window.addEventListener('keydown', keys)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('keydown', keys)
})
</script>

<template>
  <div class="viewer" @click.self="emit('close')">
    <div ref="viewport" class="viewport" @wheel.prevent="wheel" @click.self="backdropPress && emit('close')"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="swipe = undefined" @lostpointercapture="fingers.delete($event.pointerId)">
      <img ref="image" class="full-image" :src="src" :alt="label" draggable="false" :class="{ enlarged: zoom > 1 }"
        :style="{ transform: 'translate(' + x + 'px, ' + y + 'px) scale(' + zoom + ')' }" @dblclick="toggle" @load="constrain"/>
    </div>
    <div class="tools" :aria-busy="busy">
      <IconButton v-if="previous || next" :label="t('chat.previousImage')" :disabled="!previous || busy" @click="emit('previous')"><ChevronLeft/></IconButton>
      <IconButton :label="t('common.zoomOut')" :disabled="zoom <= min" @click="scale(zoom / 1.25)"><ZoomOut/></IconButton>
      <ActionButton variant="plain" :aria-label="t('common.resetZoom')" @click="scale(1)">{{ Math.round(zoom * 100) }}%</ActionButton>
      <IconButton :label="t('common.zoomIn')" :disabled="zoom >= max" @click="scale(zoom * 1.25)"><ZoomIn/></IconButton>
      <IconButton v-if="previous || next" :label="t('chat.nextImage')" :disabled="!next || busy" @click="emit('next')"><ChevronRight/></IconButton>
    </div>
  </div>
</template>

<style scoped>
.viewer { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; min-width: 0; }
.viewport { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); flex: 1; min-height: 0; overflow: hidden;
  place-items: center; touch-action: none; user-select: none; }
.full-image { max-width: 100%; max-height: 100%; cursor: zoom-in; }
.enlarged { cursor: grab; }
.enlarged:active { cursor: grabbing; }
.tools { display: flex; align-items: center; align-self: center; padding: var(--space-4); background: var(--canvas);
  color: var(--ink); margin: var(--space-12); border-radius: var(--radius-surface); }
.tools :deep(button:not(.icon)) { width: 72px; font-variant-numeric: tabular-nums; justify-content: center; }
</style>
