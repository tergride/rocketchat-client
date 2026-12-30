<script setup lang="ts">
import { ref, watch } from 'vue'
import { Plus, X } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { AvatarSelection, AvatarSuggestion, OwnProfile } from '@/domain/profile'
import { offsetLabel } from '@/ui/shared/format'
import { ActionButton, CheckField, FilePicker, IconButton, Notice, TextArea, TextField } from '@/ui/components'
import CustomFields from './CustomFields.vue'
import Avatar from '@/ui/shared/Avatar.vue'

const { ws, original, draft } = defineProps<{ ws: Workspace; original: OwnProfile; draft: OwnProfile; suggestions: AvatarSuggestion[] }>()
const avatar = defineModel<AvatarSelection | undefined>('avatar')
const emit = defineEmits<{ confirm: []; offset: [value: number | undefined] }>()
const picker = ref<InstanceType<typeof FilePicker>>()
const source = ref('')
const invalid = ref(false)
const { can, details } = draft
const localOffset = -new Date().getTimezoneOffset() / 60

watch(avatar, (value, _, cleanup) => {
  invalid.value = false
  const url = value instanceof File ? URL.createObjectURL(value) : ''
  source.value = value && typeof value === 'object' && 'blob' in value ? value.blob : url
  if (url) cleanup(() => URL.revokeObjectURL(url))
}, { immediate: true })

function pick([file]: File[]) {
  if (!file) return
  invalid.value = !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || !file.size
  if (!invalid.value) avatar.value = file
}
</script>

<template>
  <div class="picture flex">
    <Avatar preview :preview-source="source" :ws="ws" :username="avatar === null ? undefined : ws.user.username" :name="ws.user.name" size="large"/>
    <div class="photo-actions">
      <FilePicker ref="picker" accept="image/png,image/jpeg,image/gif,image/webp" @pick="pick"/>
      <ActionButton v-for="suggestion in suggestions" :key="suggestion.service" variant="plain" :aria-label="suggestion.service"
        @click="avatar = suggestion"><img :src="suggestion.blob" class="preview" alt=""/></ActionButton>
      <ActionButton small :disabled="!can.avatar" @click="picker?.open()">{{ t('accounts.changeAvatar') }}</ActionButton>
      <ActionButton small :disabled="!can.avatar" @click="avatar = ''">{{ t('accounts.link') }}</ActionButton>
      <ActionButton variant="link" :disabled="!can.avatar" @click="avatar = avatar === undefined ? null : undefined">
        {{ avatar === undefined ? t('accounts.resetAvatar') : t('common.cancel') }}
      </ActionButton>
    </div>
  </div>
  <Notice v-if="invalid" tone="error" role="alert">{{ t('accounts.avatarInvalid') }}</Notice>
  <TextField v-if="typeof avatar === 'string'" v-model="avatar" :label="t('accounts.avatarUrl')" type="url" required placeholder="https://"/>
  <p v-if="avatar === null" class="help">{{ t('accounts.avatarRemoval') }}</p>
  <TextField v-model="details.name" :label="t('accounts.displayName')" :disabled="!can.name" :hint="can.name ? undefined : t('accounts.lockedField')" :required="draft.requireName" autocomplete="name"/>
  <TextField v-model="details.username" :label="t('accounts.handle')" :disabled="!can.username" :hint="can.username ? undefined : t('accounts.lockedField')" required autocomplete="username" autocapitalize="none"/>
  <TextField v-model="details.email" :label="t('accounts.email')" :disabled="!can.email" :hint="can.email ? undefined : t('accounts.lockedField')" type="email" :required="!!original.details.email" autocomplete="email"/>
  <ActionButton v-if="!original.verified && details.email && details.email === original.details.email" variant="link"
    @click="emit('confirm')">{{ t('accounts.verifyEmail') }}</ActionButton>
  <TextField v-model="details.nickname" :label="t('accounts.nickname')" :disabled="!can.nickname" maxlength="120"/>
  <label class="field">{{ t('accounts.bio') }}
    <TextArea v-model="details.bio" :label="t('accounts.bio')" :rows="3" maxlength="260" :disabled="!can.bio"/>
  </label>
  <div v-for="(phone, index) in details.phones" :key="index" class="phone">
    <TextField v-model="phone.number" :label="t('accounts.phone')" :disabled="!can.phones" type="tel" required/>
    <TextField :model-value="phone.label ?? ''" :label="t('accounts.phoneLabel')" :disabled="!can.phones" maxlength="50"
      @update:model-value="phone.label = $event"/>
    <IconButton :label="t('accounts.removePhone')" :disabled="!can.phones" @click="details.phones.splice(index, 1)"><X/></IconButton>
  </div>
  <ActionButton v-if="details.phones.length < 10" small :disabled="!can.phones" @click="details.phones.push({ number: '' })">
    <Plus/>{{ t('accounts.addPhone') }}
  </ActionButton>
  <CustomFields :fields="draft.custom"/>
  <div class="zone">
    <strong>{{ t('rooms.zone') }} · {{ original.utcOffset === undefined ? t('accounts.noZone') : offsetLabel(original.utcOffset) }}</strong>
    <template v-if="original.utcOffset !== localOffset">
      <CheckField :model-value="draft.utcOffset === localOffset" :disabled="!can.utcOffset"
        @update:model-value="emit('offset', $event ? localOffset : original.utcOffset)">
        {{ t('accounts.applyZone', { zone: offsetLabel(localOffset) }) }}
      </CheckField>
      <p class="help">{{ can.utcOffset ? t('accounts.zoneHint') : t('accounts.lockedField') }}</p>
    </template>
  </div>
</template>

<style scoped>
.zone { display: grid; gap: var(--space-8); }
.picture { gap: var(--space-16); }
.preview { width: var(--control-lg); aspect-ratio: 1; object-fit: cover; border-radius: 50%; }
.photo-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8); }
.phone { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr) auto; align-items: end; gap: var(--space-8); }
</style>
