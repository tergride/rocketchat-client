<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import type { PasswordRules } from '@/domain/security'

const props = defineProps<{ rules?: PasswordRules; value: string }>()
const hints = computed(() => {
  const { rules, value } = props
  if (!rules) return []
  const hints: string[] = []
  if (rules.min > 0 && value.length < rules.min) hints.push(t('security.minLength', { n: rules.min }))
  if (rules.max > 0 && (!value || value.length > rules.max)) hints.push(t('security.maxLength', { n: rules.max }))
  if (rules.lower && !/[a-z]/.test(value)) hints.push(t('security.lower'))
  if (rules.upper && !/[A-Z]/.test(value)) hints.push(t('security.upper'))
  if (rules.digit && !/[0-9]/.test(value)) hints.push(t('security.digit'))
  if (rules.special && !/[^a-zA-Z0-9\s]/.test(value)) hints.push(t('security.special'))
  if (rules.repeat > 0 && (!value || [...value.matchAll(/(.)\1+/gu)].some(match => match[0].length > rules.repeat))) {
    hints.push(t('security.repeatLimit', { n: rules.repeat }))
  }
  return hints
})
</script>

<template>
  <div v-if="hints.length" class="help">{{ t('security.requirements', { rules: hints.join(', ') }) }}</div>
</template>
