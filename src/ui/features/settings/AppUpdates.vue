<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import { ActionButton, SettingRow } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

const app = useClient()
const { state, check, install, release } = app.updates
const busy = computed(() => state.status === 'installing')
const message = computed(() => {
  switch (state.status) {
    case 'checking': return t('settings.updateChecking')
    case 'current': return t('settings.updateCurrent')
    case 'failed': return t('settings.updateFailed')
    case 'installing': return t('settings.updateInstalling')
    case 'installFailed': return t('settings.updateInstallFailed')
    default: return ''
  }
})
</script>

<template>
  <h3>{{ t('settings.updates') }}</h3>
  <SettingRow v-model="app.preferences.autoUpdates" :disabled="busy" :label="t('settings.updateAuto')"/>
  <SettingRow v-model="app.preferences.betaUpdates" :disabled="busy" :label="t('settings.updateBeta')"/>
  <p class="help">{{ t('settings.updateHint') }}</p>
  <SettingRow display :label="t('settings.updateVersion', { version: state.current })">
    <ActionButton small :disabled="busy || state.status === 'checking'" @click="check">{{ t('settings.updateCheck') }}</ActionButton>
  </SettingRow>
  <p v-if="message" class="help" role="status">{{ message }}</p>
  <template v-if="state.offer && state.status !== 'checking'">
    <SettingRow display :label="t('settings.updateOffer', { version: state.offer.version })">
      <ActionButton small :disabled="busy" @click="release">{{ t('settings.updateRelease') }}</ActionButton>
    </SettingRow>
    <ActionButton v-if="state.offer.installable" variant="primary" :disabled="busy" @click="install">
      {{ t('settings.updateInstall') }}
    </ActionButton>
    <p v-else class="help">{{ t('settings.updateManual') }}</p>
  </template>
</template>
