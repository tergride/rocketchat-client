<script setup lang="ts">
import { ConfigProvider, TooltipProvider } from 'reka-ui'
import { language, t } from '@/i18n'
</script>

<template>
  <ConfigProvider :locale="language" :translations="{ numberFieldRoleDescription: t('common.numberField') }">
    <TooltipProvider :delay-duration="500" :skip-delay-duration="180" ignore-non-keyboard-focus>
      <slot/>
    </TooltipProvider>
  </ConfigProvider>
</template>
