<script setup lang="ts">
import { Check, LogOut, Plus } from '@lucide/vue'
import { app } from '../app/store'
import ActionButton from './ActionButton.vue'
import CountBadge from './CountBadge.vue'
import IconButton from './IconButton.vue'
import UserRow from './UserRow.vue'
</script>

<template>
  <div class="stack">
    <section v-for="group in app.groups" :key="group[0]!.identity.server.url">
      <h4 class="clip">{{ group[0]!.identity.server.name }}</h4>
      <p class="clip help">{{ group[0]!.identity.server.url }}</p>
      <div v-for="profile of group" :key="profile.identity.key" class="account-row flex">
        <UserRow :user="profile.identity.user" :ws="app.sessions.get(profile.identity.key)" class="grow entry" presence
          :detail="profile.status === 'locked' ? '@' + profile.identity.user.username + ' · Войдите снова' : undefined"
          @click="app.select(profile.identity.key)">
          <CountBadge v-if="app.sessions.get(profile.identity.key)?.unread" :count="app.sessions.get(profile.identity.key)?.unread"/>
          <Check v-if="profile.identity.key === app.ui.selected" class="selected"/>
        </UserRow>
        <IconButton title="Выйти" :label="'Выйти из ' + profile.identity.user.username" @click="app.dialog('logout', profile.identity.key)"><LogOut/></IconButton>
      </div>
    </section>
    <ActionButton @click="app.dialog('login')"><Plus/> Добавить аккаунт</ActionButton>
  </div>
</template>

<style scoped>
.account-row { margin-top: var(--space-6); }
.selected { color: var(--accent-text); }
</style>
