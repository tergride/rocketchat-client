<script setup lang="ts">
import { t, storedText } from '@/i18n'
import { ActionButton, DialogFrame, FormActions, Hint, IconButton, Menu, MenuItem, MenuSeparator, Notice } from '@/ui/components'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import {
  Check, CheckCheck, CircleDot, Copy, Ellipsis, Flag, Forward, Languages, Link2, Mail, Smile, LockKeyhole, MessageSquare, MessagesSquare, Pencil,
  Pin, PinOff, Quote, Star, Trash2,
} from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import { asEmoji } from '@/domain/markup'
import { messageUrl } from '@/domain/urls'
import { useMessageTranslation } from '@/ui/composables/useMessageTranslation'
import { translated } from '@/domain/message-tools'
import type { MessageTask } from '@/domain/message-tools'
import type { Message } from '@/domain/model'
import { fullTime, replies, roleLabel, timeLabel } from '@/ui/shared/format'
import AttachmentView from '@/ui/shared/AttachmentView.vue'
import Avatar from '@/ui/shared/Avatar.vue'
import EmojiCode from '@/ui/shared/EmojiCode.vue'
import EmojiMenu from '@/ui/shared/EmojiMenu.vue'
import MessageBody from './MessageBody.vue'
import MessageEditor from './MessageEditor.vue'
import ThreadBadge from './ThreadBadge.vue'
import ThreadFollowButton from './ThreadFollowButton.vue'

const MessageCards = defineAsyncComponent(() => import('./MessageCards.vue'))
const MessageTaskDialog = defineAsyncComponent(() => import('./MessageTaskDialog.vue'))

const app = useClient()

const props = defineProps<{ ws: Workspace; message: Message; grouped?: boolean; thread?: boolean; root?: boolean }>()
const emit = defineEmits<{ quote: [message: Message]; retain: [active: boolean] }>()
const roles = computed(() => {
  const { ws, message } = props
  return ws.roleBadges.labels(message.author.id, ws.management.rolesFor(message.rid, message.author.id)).map(roleLabel)
})
const locked = computed(() => props.message.encrypted && !props.message.unlocked)
const checked = ref(0)
const allowed = computed(() => {
  // A time limit can expire while the row remains mounted.
  void checked.value
  return props.ws.actions.allowed(props.message)
})
const threads = computed(() => props.ws.server.threads && !props.thread && !props.root)
const editing = ref(false)
const confirming = ref(false)
const task = ref<MessageTask>()
const revealed = ref('')
const room = computed(() => props.ws.findRoom(props.message.rid))
const { available, locale, ready, pending: translating, unavailable, toggle: translate } = useMessageTranslation(props, () => allowed.value.translate)

function replyDirect() {
  const { ws, message } = props
  void ws.run(() => ws.actions.replyDirect(message, () => app.active === ws))
}

const fullscreen = ref(false)
const previewing = ref(false)
const busy = ref(false)
const text = ref('')
watch(() => editing.value || confirming.value || !!task.value || fullscreen.value || previewing.value, active => emit('retain', active))

function onFullscreenChange(event: Event) {
  fullscreen.value = event.target === document.fullscreenElement
}

function edit() {
  if (!props.ws.actions.allowed(props.message).edit) return
  text.value = props.message.text
  editing.value = true
}

async function commit(remove = false) {
  busy.value = true
  await props.ws.run(async () => {
    if (remove) await props.ws.actions.remove(props.message)
    else await props.ws.actions.edit(props.message, text.value)
    editing.value = false
    confirming.value = false
  })
  busy.value = false
}

async function copy(link = false) {
  const room = props.ws.findRoom(props.message.rid)
  if (!room) return
  try {
    await navigator.clipboard.writeText(link ? messageUrl(props.ws.server.url, room, props.message.id) : props.message.text)
    app.notice(link ? 'chat.copiedLink' : 'chat.copiedText')
  } catch { app.notice('chat.clipboard') }
}
function react(code: string) { void props.ws.run(() => props.ws.actions.react(props.message, code)) }
function flag(kind: 'pin' | 'star') { void props.ws.run(() => props.ws.actions.flag(props.message, kind)) }
defineExpose({ edit })
</script>

<template>
  <article class="message" :class="{ grouped, editing, system: message.system, dense: app.preferences.dense, nested: thread || root }"
    :data-mid="message.id" @pointerenter="checked++" @focusin="checked++" @fullscreenchange="onFullscreenChange">
    <div v-if="room?.ignored?.includes(message.author.id) && revealed !== message.id" class="ignored flex">
      <span class="help">{{ t('rooms.ignoredAuthor', { name: message.author.name }) }}</span>
      <ActionButton variant="link" @click="revealed = message.id">{{ t('rooms.reveal') }}</ActionButton>
    </div>
    <template v-else-if="message.system">
      <span class="system-text"><b>{{ message.author.name }}</b> {{ storedText(message.system) }} {{ message.eventTarget }}
        <ActionButton variant="link" v-if="message.discussionId" @click="ws.run(() => ws.openRelated(message.discussionId!))">
          {{ ws.findRoom(message.discussionId) ? t('common.open') : t('common.join') }} {{ message.text ? t('rooms.named', { name: message.text }) : '' }}
        </ActionButton>
      </span><time>{{ timeLabel(message.time) }}</time>
    </template>
    <template v-else>
      <div v-if="ws.account.preferences.displayAvatars" class="author">
        <time v-if="grouped" class="mini-time">{{ timeLabel(message.time) }}</time>
        <Avatar v-else preview :ws="ws" :name="message.author.name" :username="message.author.username"/>
      </div>
      <div class="grow">
        <div v-if="!grouped" class="byline">
          <Hint :text="ws.account.preferences.hideUsernames ? message.author.name : '@' + message.author.username"><ActionButton variant="plain" class="author-name clip"
            :aria-label="t('rooms.viewPerson', { name: message.author.name })" @click="room?.visitorId === message.author.id ? app.support(room.id) : app.showPerson(message.author)">
            <strong class="clip">{{ message.alias || message.author.name }}</strong>
          </ActionButton></Hint>
          <Hint v-if="ws.server.displayRoles !== false && app.preferences.roleLabels && !ws.account.preferences.hideRoles && roles.length" :text="roles.join(', ')">
            <span class="role clip">{{ roles[0] }}{{ roles.length > 1 ? ' +' + (roles.length - 1) : '' }}</span>
          </Hint>
          <Hint :text="fullTime(message.time)"><time :datetime="new Date(message.time).toISOString()">{{ timeLabel(message.time) }}</time></Hint>

          <Pin v-if="message.pinned" class="sm" :aria-label="t('chat.pinned')"/>
          <Star v-if="message.starred" class="sm gold" fill="currentColor" :aria-label="t('chat.starred')"/>
        </div>
        <ActionButton variant="plain" v-if="message.thread && !thread" class="thread-label" @click="ws.threads.openThread(message)"><MessagesSquare class="sm"/> {{ t('chat.threadReply') }}</ActionButton>
        <div v-if="locked" class="flex muted"><LockKeyhole class="sm" /> {{ t('chat.missingKey') }}</div>
        <MessageEditor v-else-if="editing" v-model="text" :label="t('chat.edit')" :busy="busy"
          :policy="message.encrypted ? ws.server.encryption : undefined" @cancel="editing = false" @save="commit()"/>
        <MessageBody v-else-if="message.text || message.quotes?.length || message.location" :ws="ws" :message="message" :locale="locale"/>
        <MessageCards v-if="!locked && !editing && message.cards?.length" :ws="ws" :message="message" :locale="locale" @retain="previewing = $event"/>
        <div v-if="message.private" class="help flex wrap">
          {{ t('chat.private') }}
          <ActionButton variant="link" @click="ws.feeds.dismissTemporary(message.rid, message.id)">{{ t('chat.hidePrivate') }}</ActionButton>
        </div>
        <span v-if="translating" class="help" role="status">{{ t('chat.translating') }}</span>
        <span v-else-if="unavailable" class="help" role="status">{{ t('chat.translationUnavailable') }}</span>
        <ActionButton v-else-if="locale" variant="link" class="help" @click="translate">{{ t('chat.showOriginal') }}</ActionButton>
        <span v-if="message.removedFiles" class="muted">{{ t('common.attachmentRemoved') }}</span>
        <Hint v-if="message.edited && !editing" :text="[message.editedAt && fullTime(message.editedAt), message.editor && '@' + message.editor].filter(Boolean).join(' · ')">
          <span class="edited">{{ t('chat.edited') }}</span>
        </Hint>
        <template v-for="file in message.attachments" :key="file.url + app.ui.cacheVersion">
          <AttachmentView :ws="ws" :file="file" :rid="message.rid" @retain="previewing = $event"/>
          <div v-if="file.description && file.description !== message.text" class="help file-note">{{ translated(file, locale) || file.description }}</div>
        </template>
        <div v-if="message.reactions.length" class="reactions">
          <Hint v-for="r of message.reactions" :key="r.code" :text="r.usernames.join(', ')">
            <ActionButton variant="plain"
              :disabled="!ws.online || !allowed.react" :aria-pressed="r.usernames.includes(ws.user.username)"
              :aria-label="asEmoji(r.code) + ' · ' + r.usernames.length" @click="react(r.code)"><EmojiCode :ws="ws" :code="r.code"/> <span>{{ r.usernames.length }}</span></ActionButton>
          </Hint>
          <EmojiMenu v-if="allowed.react" :ws="ws" mode="add" :disabled="!ws.online" @pick="react"/>
        </div>
        <ActionButton variant="plain" v-if="threads && message.replies" class="thread-label replies" @click="ws.threads.openThread(message)">
          <MessageSquare class="sm"/> {{ replies(message.replies) }}
          <span v-if="message.replyTime" class="reply-time">{{ t('chat.lastReply', { time: timeLabel(message.replyTime) }) }}</span>
          <ThreadBadge :ws="ws" :root="message"/>
        </ActionButton>
      </div>
      <span v-if="allowed.receiptIndicator" role="img" class="read-indicator" :class="{ viewed: !message.unread }"
        :aria-label="t(message.unread ? 'chat.sent' : 'chat.read')" :title="t(message.unread ? 'chat.sent' : 'chat.read')">
        <Check v-if="message.unread" class="sm"/><CheckCheck v-else class="sm"/>
      </span>
      <div v-if="!message.private && !editing && !locked" class="tools">
        <EmojiMenu v-if="allowed.react" :ws="ws" mode="quick" :disabled="!ws.online" @pick="react"/>
        <IconButton v-if="threads && !room?.federation?.blocked" class="quick" :label="t('chat.reply')" @click="ws.threads.openThread(message)"><MessagesSquare/></IconButton>
        <IconButton v-if="allowed.star" class="quick" :label="message.starred ? t('chat.unstar') : t('chat.star')"
          :disabled="!ws.online" @click="flag('star')"><Star :fill="message.starred ? 'currentColor' : 'none'"/></IconButton>
        <Menu :label="t('chat.actions')">
          <template #trigger><Ellipsis /></template>
          <MenuItem v-if="threads && !room?.federation?.blocked" @select="ws.threads.openThread(message)"><MessagesSquare/> {{ t('chat.reply') }}</MenuItem>
          <MenuItem v-if="room?.type !== 'l' && !ws.server.readOnly && ws.server.discussions !== false && !ws.room?.parentId && !ws.room?.federated && !ws.room?.archived && !ws.room?.readOnly && !locked"
            :disabled="!ws.online" @select="app.dialog('discussion', '', message.id)"><MessageSquare/> {{ t('rooms.createDiscussion') }}</MenuItem>
          <MenuItem v-if="(message.text || message.attachments.length) && allowed.quote" @select="emit('quote', message)"><Quote/> {{ t('chat.quote') }}</MenuItem>
          <MenuItem v-if="allowed.forward && room?.type !== 'l' && room?.type !== 'd' && (message.author.id !== ws.user.id || ws.server.selfDM !== false)
            && (ws.management.allowed('create-d', undefined, true) || ws.state.rooms.some(item => item.peerId === message.author.id))"
            :disabled="!ws.online" @select="replyDirect"><Mail/> {{ t('chat.directReply') }}</MenuItem>
          <MenuItem v-if="allowed.forward" :disabled="!ws.online" @select="task = 'forward'"><Forward/> {{ t('chat.forward') }}</MenuItem>
          <MenuItem v-if="room && !message.private && !thread" :disabled="!ws.online || ws.rooms.activeReads.has(room.id)"
            @select="ws.rooms.read(room!, false, 'manual', message.id)"><CircleDot/> {{ t('chat.unreadFrom') }}</MenuItem>
          <MenuItem v-if="message.reactions.length" @select="task = 'reactions'"><Smile/> {{ t('chat.reactions') }}</MenuItem>
          <MenuItem v-if="allowed.receipts" :disabled="!ws.online" @select="task = 'receipts'"><CheckCheck/> {{ t('chat.receipts') }}</MenuItem>
          <MenuItem v-if="available" :disabled="translating || (!ready && !ws.online)" @select="translate">
            <Languages/> {{ locale ? t('chat.showOriginal') : t('chat.translate') }}
          </MenuItem>
          <MenuItem v-if="message.text" @select="copy()"><Copy/> {{ t('chat.copy') }}</MenuItem>
          <MenuItem v-if="allowed.link" @select="copy(true)"><Link2/> {{ t('chat.copyLink') }}</MenuItem>
          <MenuItem v-if="allowed.star" :disabled="!ws.online" @select="flag('star')"><Star/> {{ message.starred ? t('chat.unstar') : t('chat.star') }}</MenuItem>
          <MenuItem v-if="allowed.pin" :disabled="!ws.online" @select="flag('pin')"><PinOff v-if="message.pinned"/><Pin v-else/> {{ message.pinned ? t('chat.unpin') : t('chat.pin') }}</MenuItem>
          <ThreadFollowButton v-if="ws.server.threads && !message.thread" :ws="ws" :root="message"/>
          <MenuSeparator v-if="allowed.edit || allowed.remove || allowed.report"/>
          <MenuItem v-if="allowed.report" :disabled="!ws.online" @select="task = 'report'"><Flag/> {{ t('chat.report') }}</MenuItem>
          <MenuItem v-if="allowed.edit" :disabled="!ws.online" @select="edit"><Pencil/> {{ t('common.edit') }}</MenuItem>
          <MenuItem v-if="allowed.remove" danger :disabled="!ws.online" @select="confirming = true"><Trash2/> {{ t('common.remove') }}</MenuItem>
        </Menu>
      </div>
      <MessageTaskDialog v-if="task" :task="task" :ws="ws" :message="message" @close="task = undefined"/>
      <DialogFrame v-if="confirming" :title="t('chat.deleteTitle')" @close="confirming = false">
        <div class="stack">
          <p>{{ t('chat.deleteHint') }}</p>
          <Notice class="clip">{{ message.text || message.attachments[0]?.name }}</Notice>
          <FormActions destructive :disabled="busy" @cancel="confirming = false" @confirm="commit(true)">{{ t('common.remove') }}</FormActions>
        </div>
      </DialogFrame>
    </template>
  </article>
</template>

<style>
.message .file-note { white-space: pre-wrap; overflow-wrap: anywhere; }
.message { display: flex; position: relative; gap: var(--space-12); margin-top: var(--space-6);
  padding: var(--space-6) var(--gutter); font-size: var(--text-message); }
.message.grouped { margin-top: 0; padding-block: 1px; }
.message.dense { --avatar-size: var(--avatar-dense); margin-top: var(--space-2); padding-block: var(--space-4);
  font-size: var(--text-body); }
.message.nested { --avatar-size: var(--avatar-thread); font-size: var(--text-body); gap: var(--space-10); }
.message .author { flex: 0 0 var(--avatar-size); width: var(--avatar-size); padding-top: var(--space-2); }
.message .byline { display: flex; gap: var(--space-8); align-items: baseline; margin-bottom: var(--space-2); }
.message .role { display: inline-block; max-width: 32%; flex: none; background: var(--accent-bg); color: var(--accent-text);
  font-size: var(--text-micro); font-weight: var(--weight-label); line-height: 1.5; border-radius: var(--radius-inline);
  padding-inline: var(--space-4); align-self: center; }
.ignored { gap: var(--space-12); min-height: var(--control-sm); flex-wrap: wrap; }
.author-name { min-width: min(100%, var(--target-inline)); max-width: 100%; min-height: var(--target-inline);
  margin-block: calc(-1 * var(--space-2)); justify-content: flex-start; padding: 0; text-align: left; }
.author-name:hover { text-decoration: underline; }
.message .byline strong { font-size: var(--text-body); font-weight: var(--weight-bold); color: var(--ink);
  letter-spacing: -.012em; }
.message time,.message .edited { color: var(--muted); font-weight: var(--weight-body); font-size: var(--text-time);
  line-height: 1.4; }
.message .byline svg { color: var(--secondary); align-self: center; width: 12px; height: 12px; }
.message .read-indicator { display: flex; padding-top: var(--space-2); color: var(--secondary); }
.message .read-indicator.viewed { color: var(--accent-text); }
.message .byline .gold { color: var(--favorite); }
.message .mini-time { opacity: 0; display: block; font-size: var(--text-micro); text-align: center; }
.message:hover .mini-time { opacity: 1; }
.message.system { color: var(--secondary); align-items: center;
  padding-left: calc(var(--gutter) + var(--avatar-size) + var(--space-12)); font-size: var(--text-small); }
.message > .tools { position: absolute; top: -13px; right: var(--gutter); z-index: 1; align-items: center;
  display: flex; background: var(--canvas);
  border-radius: var(--radius-control); border: var(--border-line); box-shadow: var(--shadow-floating); opacity: 0;
  pointer-events: none; padding: var(--space-2); transition: opacity var(--duration-control); }
.message > .tools .icon { width: 31px; height: 28px; border-radius: var(--radius-small); }
.message > .tools svg { width: var(--icon-inline); height: var(--icon-inline); }
.message:hover,.message:focus-within { background: color-mix(in srgb, var(--fill) 65%, transparent); }
.message:hover > .tools,.message:focus-within > .tools,.message > .tools:has([aria-expanded=true]) { opacity: 1;
  pointer-events: auto; }
.message .thread-label { font-size: var(--text-caption); font-weight: var(--weight-medium); color: var(--accent-text);
  padding: var(--space-2) 0; gap: var(--space-6); }
.message .thread-label:hover { text-decoration: underline; }
.message .replies { margin-top: var(--space-8); }
.message .replies .reply-time { color: var(--muted); font-weight: var(--weight-body); margin-left: var(--space-2);
  font-size: var(--text-time); }
.message .reactions { display: flex; flex-wrap: wrap; gap: var(--space-4); margin-top: var(--space-8); }
.message .reactions button { display: inline-flex; gap: var(--space-4); border: var(--border-line);
  background: var(--sidebar); font-size: var(--text-body);
  min-height: 27px; padding: var(--space-2) var(--space-8); border-radius: var(--radius-control); color: var(--secondary); }
.message .reactions button[aria-pressed=true] { background: var(--accent-bg); color: var(--accent-text);
  border-color: var(--accent-line); }
.message .reactions button:hover { border-color: var(--accent); }
.message .reactions span { font-size: var(--text-caption); font-weight: var(--weight-medium); }
.message .reactions .react-add { width: 28px; padding: 0; }
.message.focused { background: var(--accent-bg); }
@media (hover: none), (max-width: 760px) {
  .message { gap: var(--space-8); font-size: var(--text-body); }
  .message > .tools { top: 0; right: 7px; opacity: 1; pointer-events: auto; background: transparent; border: 0;
    box-shadow: none; padding: 0; }
  .message > .tools .quick { display: none; }
  .message .byline { padding-right: 26px; }
  .message:not(.grouped) .read-indicator { margin-right: 26px; }
  .message.grouped { padding-right: 41px; }
}
</style>
