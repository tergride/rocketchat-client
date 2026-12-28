<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, CountBadge, IconButton } from '@/ui/components'
import { Check, LogOut, Plus } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import UserRow from '@/ui/shared/UserRow.vue'

const app = useClient()
</script>

<template>
  <div class="stack">
    <section v-for="group in app.groups" :key="group[0]!.identity.server.url">
      <h4 class="clip">{{ group[0]!.identity.server.name }}</h4>
      <p class="clip help">{{ group[0]!.identity.server.url }}</p>
      <div v-for="profile of group" :key="profile.identity.key" class="account-row flex">
        <UserRow :user="profile.identity.user" :ws="app.sessions.get(profile.identity.key)" class="grow entry" presence
          :detail="profile.status === 'locked' ? t('accounts.locked', { user: '@' + profile.identity.user.username }) : undefined"
          @click="app.select(profile.identity.key)">
          <CountBadge v-if="app.sessions.get(profile.identity.key)?.unread" :count="app.sessions.get(profile.identity.key)?.unread"/>
          <Check v-if="profile.identity.key === app.ui.selected" class="selected"/>
        </UserRow>
        <IconButton :title="t('common.signOut')" :label="t('accounts.signOutOf', { user: profile.identity.user.username })" @click="app.dialog('logout', profile.identity.key)"><LogOut/></IconButton>
      </div>
    </section>
    <ActionButton @click="app.dialog('login')"><Plus/> {{ t('common.addAccount') }}</ActionButton>
  </div>
</template>

<style scoped>
.account-row { margin-top: var(--space-6); }
.selected { color: var(--accent-text); }
</style>
