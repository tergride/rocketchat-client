<script setup lang="ts">
import { t } from '@/i18n'
import { SelectField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

const app = useClient()
</script>

<template>
  <SelectField v-model="app.preferences.language" :aria-label="t('common.language')">
    <option value="system">{{ t('common.system') }}</option>
    <option value="ru" lang="ru">{{ t('common.russian') }}</option>
    <option value="en" lang="en">{{ t('common.english') }}</option>
  </SelectField>
</template>
