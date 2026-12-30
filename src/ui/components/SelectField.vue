<script setup lang="ts" generic="T extends string | number">
import { computed, type Component } from 'vue'
import { Check, ChevronDown, ChevronUp } from '@lucide/vue'
import {
  SelectContent, SelectItem, SelectItemIndicator, SelectItemText, SelectPortal, SelectRoot,
  SelectScrollDownButton, SelectScrollUpButton, SelectTrigger, SelectValue, SelectViewport,
} from 'reka-ui'
import { useOverlay } from './useOverlay'
import { useSetting } from './useSetting'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  options: readonly { value: T; label: string; icon?: Component; lang?: string; disabled?: boolean }[]
  label?: string
  icon?: Component
  disabled?: boolean
  name?: string
  required?: boolean
}>()
const value = defineModel<T>({ required: true })
const emit = defineEmits<{ change: [value: T] }>()
const { open, target } = useOverlay()
const setting = useSetting()
const current = computed(() => props.options.find(option => option.value === value.value))

// Reka reserves '' for clearing the selection. Server choices and filters can use it as an actual value.
const emptyKey = computed(() => {
  const values = new Set<string | number>(props.options.map(item => item.value))
  let key = '__empty__'
  while (values.has(key)) key += '_'
  return key
})
const mapped = computed(() => value.value !== '' ? value.value : current.value && !props.required ? emptyKey.value : null)

function keepFocus(event: CustomEvent<{ originalEvent: PointerEvent }>) {
  const pointer = event.detail.originalEvent
  // Clicking the inert backdrop can move focus to the document after Reka restores the trigger.
  if (pointer.pointerType === 'mouse' && pointer.target === document.documentElement) pointer.preventDefault()
}
function choose(next: unknown) {
  const raw = next === emptyKey.value ? '' : next
  const match = props.options.find(option => option.value === raw && !option.disabled)
  if (!match || props.disabled || match.value === value.value) return
  value.value = match.value
  emit('change', match.value)
}
</script>

<template>
  <input v-if="name && value === '' && current" type="hidden" :name="name" value="" :disabled="disabled"/>
  <SelectRoot v-model:open="open" :model-value="mapped" :disabled="disabled || !options.length"
    :name="value === '' ? undefined : name" :required="required" @update:model-value="choose">
    <SelectTrigger as-child>
      <button ref="trigger" class="control select-trigger" type="button" :id="setting?.id"
        :aria-label="label ?? setting?.label" v-bind="$attrs">
        <component v-if="icon || current?.icon" :is="icon ?? current?.icon" aria-hidden="true"/>
        <SelectValue class="clip grow" :lang="current?.lang">{{ current?.label }}</SelectValue>
        <ChevronDown class="chevron sm" aria-hidden="true"/>
      </button>
    </SelectTrigger>
    <SelectPortal :to="target">
      <SelectContent class="popover select-list" position="popper" @pointer-down-outside="keepFocus" :align="setting ? 'end' : 'start'"
        :side-offset="5" :collision-padding="8" :aria-label="label ?? setting?.label">
        <SelectScrollUpButton class="scroll-arrow"><ChevronUp class="sm"/></SelectScrollUpButton>
        <SelectViewport class="options">
          <SelectItem v-for="item of options" :key="item.value" :value="item.value === '' ? emptyKey : item.value" class="choice-row option"
            :disabled="item.disabled" :text-value="item.label" :lang="item.lang">
            <component v-if="item.icon" :is="item.icon" aria-hidden="true"/>
            <SelectItemText class="grow">{{ item.label }}</SelectItemText>
            <SelectItemIndicator class="indicator"><Check aria-hidden="true"/></SelectItemIndicator>
          </SelectItem>
        </SelectViewport>
        <SelectScrollDownButton class="scroll-arrow"><ChevronDown class="sm"/></SelectScrollDownButton>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>

<style>
.select-trigger { justify-content: space-between; text-align: left; min-height: var(--field-height, var(--control-md));
  width: var(--field-width, 100%); max-width: 100%; padding: 0 var(--space-10);
  font-size: var(--field-font, var(--text-body)); color: var(--ink); gap: var(--space-8); }
.select-trigger > svg { color: var(--secondary); }
.select-trigger .chevron { transition: transform var(--duration-appear); }
.select-trigger[data-state=open] .chevron { transform: rotate(180deg); color: var(--accent-text); }
.select-list { z-index: var(--layer-popover); overflow: hidden;
  min-width: min(max(var(--menu-width), var(--reka-select-trigger-width, 0px)), 100vw - var(--space-16));
  max-width: min(420px, 100vw - var(--space-16)); max-height: min(360px, var(--reka-select-content-available-height)); }
.select-list .options { overscroll-behavior: contain; }
.select-list .option { overflow-wrap: anywhere; padding-right: calc(var(--space-10) + var(--icon-md) + var(--space-8)); }
.select-list .option[data-state=checked] { color: var(--accent-text); background: var(--accent-bg);
  padding-right: var(--space-10); font-weight: var(--weight-medium); }
.select-list .option[data-state=checked][data-highlighted] { background: var(--accent-hover); }
.select-list .indicator, .select-list .scroll-arrow { display: flex; align-items: center; justify-content: center; color: var(--accent-text); }
.select-list .indicator svg { stroke-width: 2.4; }
.select-list .scroll-arrow { height: var(--control-mini); }
@media (max-width: 400px) {
  .setting .select-trigger { padding: var(--space-6) var(--space-8); gap: var(--space-4); }
  .setting .select-trigger > svg:first-child { display: none; }
  .setting .select-trigger .clip { white-space: normal; overflow-wrap: anywhere; }
}
</style>
