<script setup lang="ts">
import type { Workspace } from '@/app/sessions/workspace'
import type { User } from '@/domain/model'
import Avatar from './Avatar.vue'

defineProps<{ ws?: Workspace; user: User; presence?: boolean; detail?: string }>()
</script>

<template>
  <button type="button" class="list-entry">
    <Avatar :ws="ws" :name="user.name" :username="user.username" :presence="presence"/>
    <span class="grow">
      <b class="clip">{{ user.name }}</b>
      <span class="help clip">{{ detail || '@' + user.username }}</span>
    </span>
    <slot/>
  </button>
</template>
