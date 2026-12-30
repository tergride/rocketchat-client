<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import type { Room } from '@/domain/model'
import { pruneLimit, validPrune, type RoomPrune } from '@/domain/room-tools'
import { CheckField, DialogFrame, FormActions, Notice, TextField } from '@/ui/components'
import { fullTime } from '@/ui/shared/format'

const { ws, room } = defineProps<{ ws: Workspace; room: Room }>()
const from = ref('')
const to = ref('')
const authors = ref('')
const inclusive = ref(false)
const excludePinned = ref(true)
const ignoreThreads = ref(true)
const ignoreDiscussion = ref(true)
const filesOnly = ref(false)
const review = ref<RoomPrune>()
const busy = ref(false)
const error = ref('')
const result = ref('')
const request = computed<RoomPrune>(() => ({
  oldest: Date.parse(from.value), latest: Date.parse(to.value),
  users: !authors.value.trim() ? [] : [...new Set(authors.value.split(',').map(name => name.trim().replace(/^@/, '')))],
  excludePinned: excludePinned.value, ignoreDiscussion: ignoreDiscussion.value,
  ignoreThreads: ignoreThreads.value, filesOnly: filesOnly.value, inclusive: inclusive.value,
}))
const available = computed(() => ws.management.canPrune && ws.online && ws.room?.id === room.id)

function confirm() {
  error.value = ''
  result.value = ''
  if (available.value && validPrune(request.value)) review.value = request.value
  else error.value = t('rooms.pruneInvalid')
}

async function submit() {
  const snapshot = review.value
  if (!snapshot || busy.value || !available.value) return
  busy.value = true
  try {
    const count = await ws.management.prune(room.id, snapshot)
    result.value = t(snapshot.filesOnly ? 'rooms.pruneAttachmentResult' : 'rooms.pruneResult', { count })
    from.value = to.value = authors.value = ''
    excludePinned.value = ignoreDiscussion.value = ignoreThreads.value = true
    filesOnly.value = inclusive.value = false
  } catch (e) {
    const failure = problem(e)
    error.value = t(['offline', 'server', 'invalid'].includes(failure.reason) ? 'rooms.uncertainPrune' : failure.key)
    ws.error(failure, true)
  } finally { busy.value = false; review.value = undefined }
}
</script>

<template>
  <div class="stack">
    <strong class="clip">{{ room.title }}</strong>
    <Notice v-if="!available" tone="error">{{ t(ws.online ? 'errors.denied' : 'errors.offline') }}</Notice>
    <Notice v-else tone="warning">{{ t('rooms.pruneWarn') }}</Notice>
    <Notice v-if="result" role="status">{{ result }}</Notice>
    <TextField v-model="from" type="datetime-local" required :label="t('rooms.periodStart')"/>
    <TextField v-model="to" type="datetime-local" required :label="t('rooms.periodEnd')"/>
    <CheckField v-model="inclusive">{{ t('rooms.pruneBoundaries') }}</CheckField>
    <TextField v-model="authors" :label="t('rooms.pruneAuthors')" :hint="t('rooms.pruneHint')" autocomplete="off"/>
    <CheckField v-model="filesOnly">{{ t('rooms.pruneFiles') }}</CheckField>
    <CheckField v-model="excludePinned">{{ t('rooms.keepPins') }}</CheckField>
    <CheckField v-model="ignoreThreads">{{ t('rooms.keepThreads') }}</CheckField>
    <CheckField v-model="ignoreDiscussion">{{ t('rooms.keepDiscussions') }}</CheckField>
    <Notice v-if="!ignoreDiscussion && !filesOnly" tone="error">{{ t('rooms.pruneAlsoDiscussion') }}</Notice>
    <p class="help">{{ t('rooms.pruneScope', { limit: pruneLimit }) }}</p>
    <Notice v-if="error" tone="error" role="alert">{{ error }}</Notice>
    <FormActions :disabled="!available || !from || !to" :busy="busy" @cancel="ws.threads.closePanel()" @confirm="confirm">
      {{ t('rooms.pruneReview') }}
    </FormActions>
    <DialogFrame v-if="review" :title="t('rooms.pruneConfirm')" @close="!busy && (review = undefined)">
      <div class="stack review">
        <strong>{{ t(review.filesOnly ? 'rooms.pruneFilesOf' : 'rooms.pruneMessagesOf', { room: room.title }) }}</strong>
        <p>{{ fullTime(review.oldest) }} – {{ fullTime(review.latest) }}</p>
        <p>{{ t(review.inclusive ? 'rooms.pruneBoundaries' : 'rooms.boundariesExcluded') }}</p>
        <p>{{ review.users.length ? review.users.map(name => '@' + name).join(', ') : t('rooms.everyone') }}</p>
        <ul>
          <li>{{ t(review.excludePinned ? 'rooms.keepPins' : 'rooms.includePins') }}</li>
          <li>{{ t(review.ignoreThreads ? 'rooms.keepThreads' : 'rooms.includeThreads') }}</li>
          <li>{{ t(review.ignoreDiscussion ? 'rooms.keepDiscussions' : 'rooms.includeDiscussions') }}</li>
        </ul>
        <Notice v-if="!review.ignoreDiscussion && !review.filesOnly" tone="error">{{ t('rooms.pruneAlsoDiscussion') }}</Notice>
        <Notice tone="warning">{{ t('rooms.pruneWarn') }}</Notice>
        <FormActions destructive :busy="busy" :disabled="!available" @cancel="review = undefined" @confirm="submit">
          {{ t('rooms.pruneNow') }}
        </FormActions>
      </div>
    </DialogFrame>
  </div>
</template>

<style scoped>
.review { overflow-wrap: anywhere; }
.review li { margin-bottom: var(--space-4); }
</style>
