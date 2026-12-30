<script setup lang="ts">
import { ref, watch } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { User } from '@/domain/model'
import { TextField } from '@/ui/components'
import UserRow from './UserRow.vue'

const props = defineProps<{ ws: Workspace; label: string; disabled?: boolean }>()
const names = defineModel<string>({ required: true })
const matches = ref<User[]>([])
const lastName = /[^,\s]+$/

watch([names, () => props.disabled], ([value, disabled], _, cleanup) => {
  matches.value = []
  const query = value.match(lastName)?.[0]?.replace(/^@/, '')
  if (disabled || !query || !props.ws.online) return
  const existing = new Set(value.replace(lastName, '').split(/[,\s]+/).map(s => s.replace(/^@/, '')))
  let stale = false
  const timer = setTimeout(async () => {
    try {
      const result = await props.ws.rooms.find(query)
      if (!stale) matches.value = result.users.filter(user => user.id !== props.ws.user.id && !existing.has(user.username)).slice(0, 5)
    } catch (error) { if (!stale) props.ws.error(error, true) }
  }, 300)
  cleanup(() => { stale = true; clearTimeout(timer) })
})

function closeMatches(event: KeyboardEvent) {
  if (!matches.value.length) return
  event.stopPropagation()
  event.preventDefault()
  matches.value = []
}

function pick(user: User) {
  names.value = names.value.replace(lastName, () => user.username + ', ')
}
</script>

<template>
  <div>
    <TextField v-model="names" :label="label" :disabled="disabled" :placeholder="t('rooms.usernames')" autocapitalize="off"
      autocomplete="off" @keydown.esc="closeMatches"/>
    <UserRow v-for="user in matches" :key="user.id" :ws="ws" :user="user" @click="pick(user)"/>
  </div>
</template>
