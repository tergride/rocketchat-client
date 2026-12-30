<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { t } from '@/i18n'
import { device } from '@/platform/device'
import { Notice, SettingRow } from '@/ui/components'

const busy = ref(false)
const failed = ref(false)
const state = ref<[boolean, boolean]>()

async function update(enabled?: boolean) {
  if (busy.value) return
  busy.value = true
  failed.value = false
  try { state.value = await device.hardwareAcceleration(enabled) }
  catch { failed.value = true }
  finally { busy.value = false }
}
onMounted(() => update())
</script>

<template>
  <SettingRow v-if="state" :model-value="state[1]" :label="t('settings.acceleration')" :disabled="busy" @update:model-value="update"/>
  <p v-if="state" class="help">{{ t(state[0] !== state[1] ? 'settings.accelerationRestart' : 'settings.accelerationHint') }}</p>
  <Notice v-if="failed" tone="error" role="alert">{{ t('errors.saveSettings') }}</Notice>
</template>
