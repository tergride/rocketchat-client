<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { Maximize, Minimize, Pause, Play, Settings2, Volume2, VolumeX } from '@lucide/vue'
import { t } from '@/i18n'
import { useAndroidBack } from '../../platform/androidBack'
import { videoFullscreen } from '../../platform/device'
import ChoiceGroup from './ChoiceGroup.vue'
import IconButton from './IconButton.vue'
import Popover from './Popover.vue'
import SliderField from './SliderField.vue'

const props = defineProps<{ src: string; label: string; video?: boolean; poster?: string }>()
const container = ref<HTMLElement>()
const media = ref<HTMLMediaElement>()
const playing = ref(false)
const visible = ref(false)
const keyboard = ref(false)
let hideTimer: ReturnType<typeof setTimeout> | undefined
let clickTimer: ReturnType<typeof setTimeout> | undefined
let expandTimer: ReturnType<typeof setTimeout> | undefined
const expandFailed = ref(false)
let switching = false
let touch = false

function reveal() {
  if (!props.video) return
  clearTimeout(hideTimer)
  visible.value = true
  hideTimer = setTimeout(() => {
    if (!touch && !fullscreen.value && !playing.value && container.value?.matches(':hover')) return
    visible.value = false
  }, 2400)
}

function move(event: PointerEvent) {
  touch = event.pointerType === 'touch'
  if (touch) return
  keyboard.value = false
  reveal()
}

function focusControl(event: FocusEvent) {
  keyboard.value = event.target instanceof HTMLElement && event.target.matches(':focus-visible')
  reveal()
}

function leave(event: PointerEvent) {
  if (event.pointerType !== 'touch' && !fullscreen.value) visible.value = false
}

function activate(event: MouseEvent) {
  if (!props.video || failed.value) return
  const wasHidden = !visible.value
  reveal()
  if (touch) {
    if (!playing.value) void toggle()
    else if (!wasHidden) visible.value = false
    return
  }
  clearTimeout(clickTimer)
  if (event.detail <= 1) clickTimer = setTimeout(() => { void toggle() }, 210)
}

function keys(event: KeyboardEvent) {
  if (!props.video) return
  keyboard.value = true
  reveal()
  if (event.target !== container.value || event.altKey || event.ctrlKey || event.metaKey || failed.value) return
  switch (event.code) {
    case 'Space': case 'KeyK': void toggle(); break
    case 'KeyF': if (canExpand) void expand(); break
    case 'KeyM': toggleMute(); break
    case 'ArrowLeft': seek(position.value - 5); break
    case 'ArrowRight': seek(position.value + 5); break
    case 'ArrowUp': changeVolume(Math.min(100, (muted.value ? 0 : volume.value) + 5)); break
    case 'ArrowDown': changeVolume(Math.max(0, (muted.value ? 0 : volume.value) - 5)); break
    case 'Home': seek(0); break
    case 'End': seek(duration.value); break
    default: return
  }
  event.preventDefault()
}

function restoreBars() {
  window.removeEventListener('pagehide', restoreBars)
  videoFullscreen(false)
}

function clearExpandError() {
  clearTimeout(expandTimer)
  expandFailed.value = false
}

function fullscreenChanged() {
  clearExpandError()
  fullscreen.value = document.fullscreenElement === container.value
  if (fullscreen.value) {
    window.addEventListener('pagehide', restoreBars, { once: true })
    videoFullscreen(true)
  } else restoreBars()
  keyboard.value = false
  reveal()
}
const failed = ref(false)
const fullscreen = ref(false)
const canExpand = document.fullscreenEnabled
const position = ref(0)
const duration = ref(0)
const muted = ref(false)
const volume = ref(100)
const speed = ref('1')
const speeds = ['0.5', '1', '1.5', '2'].map(id => ({ id, label: id + '×' }))

function clock(value: number) {
  return Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0')
}

function syncTime() {
  const el = media.value
  if (!el) return
  position.value = el.currentTime
  duration.value = Number.isFinite(el.duration) ? el.duration : el.buffered.length ? el.buffered.end(el.buffered.length - 1) : 0
}

const elapsed = computed(() => clock(position.value) + (duration.value ? ' / ' + clock(duration.value) : ''))

async function toggle() {
  const el = media.value
  if (!el) return
  if (!el.paused) { el.pause(); return }
  failed.value = false
  try { await el.play() }
  catch { if (el === media.value && el.error && !el.ended) failed.value = true }
}

function seek(seconds: number) {
  if (media.value && duration.value) media.value.currentTime = Math.max(0, Math.min(duration.value, seconds))
  syncTime()
}

function changeVolume(level: number) {
  if (!media.value) return
  media.value.volume = level / 100
  media.value.muted = level === 0
}

function syncVolume() {
  const el = media.value
  if (!el) return
  muted.value = el.muted || !el.volume
  volume.value = Math.round(el.volume * 100)
}

function toggleMute() {
  const el = media.value
  if (!el) return
  if (!el.volume) changeVolume(100)
  else el.muted = !el.muted
}

function changeSpeed(value: string) {
  if (media.value) media.value.playbackRate = Number(value)
}

async function expand() {
  const element = container.value
  if (!element || switching) return
  const wasFullscreen = document.fullscreenElement === element
  switching = true
  clearExpandError()
  try {
    if (wasFullscreen) await document.exitFullscreen()
    else await element.requestFullscreen()
  } catch {
    if (container.value !== element) return
    fullscreen.value = document.fullscreenElement === element
    if (fullscreen.value !== wasFullscreen) return
    reveal()
    expandFailed.value = true
    expandTimer = setTimeout(clearExpandError, 4000)
  } finally { switching = false }
}
useAndroidBack(() => fullscreen.value, 6, () => { void expand() })
onBeforeUnmount(() => {
  clearTimeout(hideTimer)
  clearTimeout(clickTimer)
  clearTimeout(expandTimer)
  if (fullscreen.value) restoreBars()
  media.value?.pause()
})
</script>

<template>
  <div ref="container" class="player" role="group" :aria-label="label"
    :class="{ video, failed, visible: visible || keyboard || failed, idle: !visible && !keyboard && !failed }" :tabindex="video ? 0 : undefined"
    @fullscreenchange="fullscreenChanged" @pointermove="move" @pointerenter="move" @pointerdown="move" @pointerleave="leave"
    @focusin="focusControl" @focusout="keyboard = false" @keydown="keys">
    <component :is="video ? 'video' : 'audio'" ref="media" :src="src" playsinline :poster="video && poster || undefined" :preload="video ? 'auto' : 'metadata'"
      @click="activate" @dblclick.prevent="video && canExpand && !touch && expand()" @play="playing = true; reveal()" @pause="playing = false" @ended="playing = false"
      @progress="syncTime" @timeupdate="syncTime" @durationchange="syncTime" @loadedmetadata="syncTime"
      @volumechange="syncVolume" @error="failed = true"/>
    <div v-if="video && !playing && !failed" class="play-cue"><Play fill="currentColor"/></div>
    <span v-if="expandFailed" class="expand-error" role="status">{{ t('common.fullscreenFailed') }}</span>
    <div v-if="video && failed" class="playback-error flex" role="status">
      <span class="grow">{{ t('common.playbackFailed') }}</span>
      <slot name="actions"/>
      <IconButton v-if="fullscreen" :label="t('common.shrink')" @click="expand"><Minimize/></IconButton>
    </div>
    <div v-else class="transport">
      <IconButton :label="playing ? t('common.pause') : t('common.play')" @click="toggle">
        <Pause v-if="playing"/><Play v-else/>
      </IconButton>
      <span v-if="video" class="time">{{ elapsed }}</span>
      <SliderField class="seek" :model-value="duration ? position : 0" :label="t('common.seek')" :value-text="elapsed"
        :disabled="!duration" :max="duration || 1" :step="0.1" @update:model-value="seek"/>
      <IconButton :label="muted ? t('common.unmute') : t('common.mute')" @click="toggleMute">
        <VolumeX v-if="muted"/><Volume2 v-else/>
      </IconButton>
      <slot v-if="video" name="actions"/>
      <Popover :label="t('common.playback')" above>
        <template #trigger><Settings2/></template>
        <div class="adjustments">
          <div class="flex">{{ t('common.volume') }}
            <SliderField :model-value="volume" :label="t('common.volume')" :max="100" :value-text="volume + '%'"
              @update:model-value="changeVolume"/>
          </div>
          {{ t('common.speed') }}
          <ChoiceGroup v-model="speed" :options="speeds" :label="t('common.speed')" @update:model-value="changeSpeed"/>
        </div>
      </Popover>
      <IconButton v-if="video && canExpand" :label="fullscreen ? t('common.shrink') : t('common.expand')" @click="expand">
        <Minimize v-if="fullscreen"/><Maximize v-else/>
      </IconButton>
    </div>
    <div v-if="!video" class="time">{{ elapsed }}</div>
    <div v-if="!video && failed" class="help" role="status">{{ t('common.playbackFailed') }}</div>
  </div>
</template>

<style scoped>
.player { container-type: inline-size; flex: 1; min-width: 0; color: var(--ink); }
.player.video { position: relative; border-radius: var(--radius-surface); background: var(--video-canvas); overflow: hidden; }
video { cursor: pointer; display: block; width: 100%; max-height: 310px; object-fit: contain; aspect-ratio: auto 16 / 9; }
.transport { display: flex; align-items: center; gap: var(--space-4); }
.time { color: var(--secondary); font-size: var(--text-caption); font-variant-numeric: tabular-nums;
  padding-inline: var(--space-8); }
.video .transport { position: absolute; inset: auto 0 0; flex-wrap: wrap; row-gap: 0; padding: 0 var(--space-6) var(--space-4);
  background: var(--video-controls); color: var(--on-solid); opacity: 0; pointer-events: none;
  transition: opacity var(--duration-appear) var(--ease-out); }
.video .time { color: inherit; margin-right: auto; padding: 0; }
.video .seek { order: -1; flex: 1 0 100%; height: var(--control-mini); padding-inline: var(--space-6);
  --control-edge: var(--video-track); --accent-text: var(--on-solid); --canvas: var(--on-solid); }
.video .transport :deep(.icon) { color: inherit; --hover: var(--overlay-control); --ink: var(--on-solid); }
.video.visible .transport, .video .transport:has([aria-expanded=true], :active) {
  opacity: 1; pointer-events: auto; }
.play-cue { position: absolute; inset: 0; margin: auto; display: grid; place-items: center; width: var(--control-lg);
  height: var(--control-lg); color: var(--on-solid); background: var(--image-control); pointer-events: none;
  border-radius: var(--radius-circle); transition: opacity var(--duration-appear) var(--ease-out); }
.visible .play-cue, .video:has([aria-expanded=true]) .play-cue { opacity: 0; }
.expand-error { position: absolute; inset: var(--space-6) var(--space-6) auto; padding: var(--space-6) var(--space-8);
  background: var(--image-control); color: var(--on-solid); font-size: var(--text-caption);
  border-radius: var(--radius-surface); pointer-events: none; }
.video.failed { display: grid; align-content: center; }
.video.failed video { display: none; }
.playback-error { gap: var(--space-8); padding: var(--space-12); color: var(--on-solid); font-size: var(--text-small); }
.playback-error :deep(.icon) { color: inherit; --hover: var(--overlay-control); }
.adjustments { display: grid; width: min(230px, 75vw); padding: var(--space-8);
  gap: var(--space-6); font-size: var(--text-small); }
.adjustments .flex { gap: var(--space-12); }
@container (max-width: 300px) {
  .transport { flex-wrap: wrap; row-gap: 0; justify-content: space-between; }
  .transport .seek { flex: 1 0 100%; order: -1; height: var(--control-mini); }
  .video .transport { column-gap: 0; }
  .video .time { font-size: var(--text-micro); }
}
@container (max-width: 244px) {
  .video .transport :deep(.icon) { width: var(--control-sm); }
  .video .time { order: -2; width: 100%; text-align: center; }
}
.player.video:fullscreen { width: 100vw; height: 100dvh; padding: 0; border-radius: 0; }
.player.video:fullscreen video { width: 100%; height: 100%; max-height: none; }
.player.video:fullscreen.idle video { cursor: none; }
.player.video:fullscreen .play-cue { opacity: 0; }
.player.video:fullscreen .transport { padding: var(--space-8) max(var(--gutter), var(--safe-right))
  max(var(--space-12), var(--safe-bottom)) max(var(--gutter), var(--safe-left)); }
</style>
