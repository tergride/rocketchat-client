<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, CountBadge, Hint } from '@/ui/components'
import { LockKeyhole, Plus } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import Avatar from '@/ui/shared/Avatar.vue'

const app = useClient()
</script>

<template>
  <nav class="rail scroll" :aria-label="t('accounts.switcher')">
    <div v-for="group in app.groups" :key="group[0]?.identity.server.url" :class="{ accounts: group.length > 1 }">
      <Hint v-for="{ identity: p, status } in group" :key="p.key" :text="p.server.name + ' · ' + p.user.username">
        <ActionButton variant="plain"
          :aria-label="p.server.name + ' · ' + p.user.username" :aria-pressed="app.ui.selected === p.key" @click="app.select(p.key)">
          <Avatar v-if="group.length > 1" :ws="app.sessions.get(p.key)" :name="p.user.name" :username="p.user.username" size="list" />
          <Avatar v-else square :name="p.server.name" />
          <CountBadge v-if="status === 'locked'" class="badge" :aria-label="t('common.reauthenticate')"><LockKeyhole class="sm"/></CountBadge>
          <CountBadge v-else-if="app.sessions.get(p.key)?.unread" class="badge" :count="app.sessions.get(p.key)?.unread"/>
        </ActionButton>
      </Hint>
    </div>
    <Hint :text="t('common.addAccount')">
      <ActionButton variant="plain" class="add" :aria-label="t('common.addAccount')" @click="app.dialog('login')"><Plus class="lg"/></ActionButton>
    </Hint>
  </nav>
</template>

<style scoped>
.rail { width: 72px; flex-shrink: 0; background: var(--rail); border-right: var(--border-line); display: flex;
  flex-direction: column;
  align-items: center; padding: var(--space-14) 0; gap: var(--space-12); }
.rail > div { display: flex; flex-direction: column; border-radius: var(--radius-dialog); gap: var(--space-8); }
.accounts { padding: var(--space-6); background: var(--canvas); }
.rail button { position: relative; width: var(--control-md); height: var(--control-md);
  border-radius: var(--radius-surface); }
.rail button[aria-pressed=true]::before { content: ''; position: absolute; left: -15px; background: var(--accent);
  width: 4px; height: 28px; border-radius: 0 var(--radius-inline) var(--radius-inline) 0; }
.rail button[aria-pressed=true],.rail button:hover { box-shadow: 0 0 0 2px var(--accent-line); }
.accounts button { border-radius: var(--radius-circle); }
.rail .badge { position: absolute; right: -5px; bottom: -4px; padding: 0 var(--space-4);
  min-width: 20px; min-height: 20px; font-size: var(--text-micro); border: 2px solid var(--rail); }
.add { background: var(--canvas); color: var(--accent-text); }
</style>
