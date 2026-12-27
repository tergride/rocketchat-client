<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { useAndroidBack } from './androidBack'
const props = defineProps<{ label: string; align?: 'left' | 'right'; above?: boolean; triggerClass?: string }>()
const expanded = ref(false)
useAndroidBack(() => expanded.value, 7, hide)
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLDivElement>()
const location = ref({ left: '0px', top: '0px' })

function hide() {
  expanded.value = false
  document.removeEventListener('pointerdown', outside, true)
  document.removeEventListener('keydown', escape, true)
  window.removeEventListener('resize', hide)
  document.removeEventListener('scroll', scrolled, true)
}

function outside(event: Event) {
  const target = event.target as Node
  if (!menu.value?.contains(target) && !trigger.value?.contains(target)) hide()
}

function scrolled(event: Event) { if (!menu.value?.contains(event.target as Node)) hide() }
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hide(); trigger.value?.focus() }
}

async function toggle() {
  if (expanded.value) { hide(); return }
  expanded.value = true
  await nextTick()
  if (!trigger.value || !menu.value) return
  const source = trigger.value.getBoundingClientRect()
  const box = menu.value.getBoundingClientRect()
  const up = props.above || source.bottom + box.height + 8 > window.innerHeight && source.top > box.height
  const left = props.align === 'left' ? source.left : source.right - box.width
  const top = up ? source.top - box.height - 5 : source.bottom + 5
  location.value = {
    left: Math.max(8, Math.min(left, window.innerWidth - box.width - 8)) + 'px',
    top: Math.max(8, Math.min(top, window.innerHeight - box.height - 8)) + 'px',
  }
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('keydown', escape, true)
  window.addEventListener('resize', hide)
  document.addEventListener('scroll', scrolled, true)
  menu.value.querySelector('button')?.focus({ preventScroll: true })
}
onBeforeUnmount(hide)
</script>

<template>
  <button ref="trigger" type="button" :class="triggerClass || 'icon'" :title="label" :aria-label="label"
    aria-haspopup="true" :aria-expanded="expanded" @click="toggle"><slot name="trigger" /></button>
  <Teleport to="body">
    <div v-if="expanded" ref="menu" class="popup" :aria-label="label" :style="location" @click="hide">
      <slot />
    </div>
  </Teleport>
</template>

<style>
.popup { position: fixed; z-index: 20; background: var(--canvas); min-width: 202px; box-shadow: var(--shadow);
  border: 1px solid var(--line); border-radius: 12px; padding: 5px; max-height: min(80dvh, 560px); max-width: calc(100vw - 16px); overflow: auto; }
.popup > button { display: flex; width: 100%; justify-content: flex-start; gap: 10px; padding: 9px 11px; min-height: 38px; font-size: 13px; font-weight: 475; }
.popup > button:hover { background: var(--hover); }
.popup > button.danger:hover { background: var(--danger-bg); }
.popup > button:focus-visible { outline-offset: -2px; }
.popup > button svg { width: 16px; height: 16px; }
.popup hr { border: 0; border-top: 1px solid var(--line); margin: 5px -5px; }
</style>
