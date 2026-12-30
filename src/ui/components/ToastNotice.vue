<script setup lang="ts">
import { ToastClose, ToastDescription, ToastProvider, ToastRoot, ToastViewport } from 'reka-ui'
import { X } from '@lucide/vue'
import { t } from '@/i18n'
import IconButton from './IconButton.vue'

defineProps<{ text: string; top?: boolean }>()
const emit = defineEmits<{ dismiss: [] }>()
</script>

<template>
  <!-- The application owns the lifetime because settings also display the same notice inline. -->
  <ToastProvider :label="t('settings.notifications')" :duration="Infinity">
    <ToastRoot class="toast" type="background" @update:open="open => !open && emit('dismiss')">
      <ToastDescription>{{ text }}</ToastDescription>
      <ToastClose as-child><IconButton :label="t('accounts.dismiss')"><X class="sm"/></IconButton></ToastClose>
    </ToastRoot>
    <ToastViewport class="toast-stack" :class="{ top }" :label="t('settings.notifications')"/>
  </ToastProvider>
</template>

<style>
.toast-stack { z-index: var(--layer-toast); position: fixed; left: 50%; transform: translateX(-50%);
  bottom: calc(var(--space-24) + var(--safe-bottom)); padding: 0; margin: 0; width: max-content;
  max-width: min(94vw, 460px); }
.toast-stack.top { bottom: auto; top: calc(var(--space-12) + var(--safe-top)); }
.toast { animation: fade-toast var(--duration-appear) var(--ease-out); color: var(--on-solid); background: var(--toast);
  box-shadow: var(--shadow); display: flex; align-items: center; gap: var(--space-16); font-size: var(--text-small);
  border-radius: var(--radius-surface); padding: var(--space-12) var(--space-16); overflow-wrap: anywhere; }
.toast[data-swipe=move] { transform: translateX(var(--reka-toast-swipe-move-x)); }
.toast[data-swipe=cancel] { transition: transform var(--duration-control); }
.toast .icon { width: var(--control-mini); height: var(--control-mini); color: inherit; }
.toast .icon:hover:not(:disabled) { background: var(--overlay-control); color: inherit; }
@keyframes fade-toast { from { opacity: 0; translate: 0 var(--space-4); } }
</style>
