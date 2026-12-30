<script setup lang="ts">
import { Languages } from '@lucide/vue'
import { t } from '@/i18n'
import { SelectField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

const app = useClient()
</script>

<template>
  <SelectField v-model="app.preferences.language" :label="t('common.language')" :icon="Languages"
    :options="[
      { value: 'system', label: t('common.system') },
      { value: 'ru', label: t('common.russian'), lang: 'ru' },
      { value: 'en', label: t('common.english'), lang: 'en' },
    ]"/>
</template>
