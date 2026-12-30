<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import { SettingRow } from '@/ui/components'

const mac = /Macintosh|Mac OS X/.test(navigator.userAgent)
const keys = computed<[string, string][]>(() => [
  ['Shift ?', t('common.shortcuts')], ['Ctrl K / Ctrl P', t('common.findPeople')], ['Ctrl F', t('settings.searchRoom')], ['Ctrl R / F5', t('settings.refreshRoom')],
  ['Ctrl Shift R', t('settings.reloadApp')],
  [mac ? 'Shift Esc' : 'Shift Esc / Ctrl Esc', t('rooms.markAll')], ['Alt ← / Alt ↑ / Alt → / Alt ↓', t('settings.startEnd')],
  ['Ctrl ,', t('common.settings')], ['Ctrl B', t('chat.bold')], ['Ctrl I', t('chat.italic')],
  ['Ctrl 1…9', t('settings.selectAccount')], ['Ctrl Enter', t('settings.sendMessage')], ['Shift Enter', t('settings.newLine')],
  ['↑', t('settings.editLast')], ['Esc', t('common.closePanel')],
])
</script>

<template>
  <div class="stack">
    <SettingRow v-for="[key, label] in keys" :key="key" display :label="label">
      <span class="bindings">
        <kbd v-for="combo in key.split(' / ')" :key="combo">{{ mac ? combo.replaceAll('Ctrl', '⌘').replaceAll('Alt', '⌘') : combo }}</kbd>
      </span>
    </SettingRow>
  </div>
</template>

<style scoped>
.bindings { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--space-4); max-width: 53%; }
</style>
