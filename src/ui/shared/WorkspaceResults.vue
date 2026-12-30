<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, Notice, Spinner } from '@/ui/components'
defineProps<{ count: number; total: number; busy: boolean; error: string }>()
defineEmits<{ load: [] }>()
</script>

<template>
  <div :aria-busy="busy">
    <slot/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <p v-else-if="!count && !busy" class="help" role="status">{{ t('admin.noResults') }}</p>
    <div class="footer">
      <Spinner v-if="busy"/>
      <span v-else-if="count" class="help">{{ t('admin.results', { count, total }) }}</span>
      <ActionButton v-if="error || count < total" variant="link" :disabled="busy" @click="$emit('load')">
        {{ t(error ? 'common.retry' : 'admin.showMore') }}
      </ActionButton>
    </div>
  </div>
</template>

<style scoped>
.footer { display: flex; justify-content: space-between; align-items: center; gap: var(--space-8); margin-top: var(--space-12); font-size: var(--text-small); }
</style>
