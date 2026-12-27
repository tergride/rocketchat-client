<script setup lang="ts">
import { Check, LogOut, Plus } from '@lucide/vue'
import { app } from '../app/store'
import Avatar from './Avatar.vue'
</script>

<template>
  <div class="stack">
    <section v-for="group in app.groups" :key="group[0]!.identity.server.url">
      <h4 class="clip">{{ group[0]!.identity.server.name }}</h4>
      <p class="clip help">{{ group[0]!.identity.server.url }}</p>
      <div v-for="profile of group" :key="profile.identity.key" class="account-row flex">
        <button class="grow entry" @click="app.select(profile.identity.key)">
          <Avatar :ws="app.sessions.get(profile.identity.key)" :name="profile.identity.user.name" :username="profile.identity.user.username" presence/>
          <span class="grow"><b class="clip">{{ profile.identity.user.name }}</b><span class="clip help">@{{ profile.identity.user.username }} {{ profile.status === 'locked' ? ' · Войдите снова' : '' }}</span></span>
          <Check v-if="profile.identity.key === app.ui.selected" class="selected"/>
        </button>
        <button class="icon" title="Выйти" :aria-label="'Выйти из ' + profile.identity.user.username" @click="app.dialog('logout', profile.identity.key)"><LogOut/></button>
      </div>
    </section>
    <button class="btn" @click="app.dialog('login')"><Plus/> Добавить аккаунт</button>
  </div>
</template>

<style scoped>
.entry { justify-content: flex-start; text-align: left; padding: 8px; gap: 12px; }
.account-row { margin-top: 6px; }
.entry:hover { background: var(--hover); }
.selected { color: var(--accent-text); }
</style>
