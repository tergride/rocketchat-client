<script setup lang="ts">
import { LockKeyhole, Plus } from '@lucide/vue'
import { app } from '../app/store'
import Avatar from './Avatar.vue'
</script>

<template>
  <nav class="rail scroll" aria-label="Переключение аккаунтов">
    <div v-for="group in app.groups" :key="group[0]?.identity.server.url" :class="{ accounts: group.length > 1 }">
      <button v-for="{ identity: p, status } in group" :key="p.key" :title="p.server.name + ' · ' + p.user.username"
        :aria-label="p.server.name + ' · ' + p.user.username" :aria-pressed="app.ui.selected === p.key" @click="app.select(p.key)">
        <Avatar v-if="group.length > 1" :ws="app.sessions.get(p.key)" :name="p.user.name" :username="p.user.username" :size="36" />
        <Avatar v-else square :name="p.server.name" :size="40" />
        <span v-if="status === 'locked'"><LockKeyhole class="sm" /></span>
        <span v-else-if="app.sessions.get(p.key)?.unread">{{ Math.min(99, app.sessions.get(p.key)!.unread) }}</span>
      </button>
    </div>
    <button class="add" title="Добавить аккаунт" aria-label="Добавить аккаунт" @click="app.dialog('login')"><Plus class="lg"/></button>
  </nav>
</template>

<style scoped>
.rail { width: 72px; flex-shrink: 0; background: var(--rail); border-right: 1px solid var(--line); display: flex; flex-direction: column;
  align-items: center; padding: 14px 0; gap: 12px; }
.rail > div { display: flex; flex-direction: column; border-radius: 23px; gap: 8px; }
.accounts { padding: 6px; background: var(--canvas); }
.rail button { position: relative; width: 42px; height: 42px; border-radius: 14px; }
.rail button[aria-pressed=true]::before { content: ''; position: absolute; left: -15px; background: var(--accent); width: 4px; height: 28px; border-radius: 0 5px 5px 0; }
.rail button[aria-pressed=true],.rail button:hover { box-shadow: 0 0 0 2px var(--accent-line); }
.accounts button { border-radius: 50%; }
.rail button > span:not(.avatar) { position: absolute; right: -5px; bottom: -4px; display: flex; font-size: 10px; align-items: center; justify-content: center;
  font-weight: 600; color: white; background: var(--accent); border: 2px solid var(--rail); min-width: 20px; height: 20px; border-radius: 13px; padding: 0 3px; }
.add { background: var(--canvas); color: var(--accent-text); }
</style>
