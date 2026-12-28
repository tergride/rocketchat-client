<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Copy, Ellipsis, Link2, LockKeyhole, MessageSquare, MessagesSquare, Pencil,
  Pin, PinOff, Quote, Star, Trash2,
} from '@lucide/vue'
import { app } from '../app/store'
import type { Workspace } from '../app/workspace'
import { asEmoji } from '../domain/markup'
import { messageUrl } from '../rocket/urls'
import type { Message } from '../domain/model'
import { replies, timeLabel } from './format'
import AttachmentView from './AttachmentView.vue'
import Avatar from './Avatar.vue'
import DialogFrame from './DialogFrame.vue'
import EmojiMenu from './EmojiMenu.vue'
import FormActions from './FormActions.vue'
import IconButton from './IconButton.vue'
import Menu from './Menu.vue'
import MessageEditor from './MessageEditor.vue'
import Notice from './Notice.vue'
import RichText from './RichText.vue'
import ThreadBadge from './ThreadBadge.vue'
import ThreadFollowButton from './ThreadFollowButton.vue'

const props = defineProps<{ ws: Workspace; message: Message; grouped?: boolean; thread?: boolean; root?: boolean }>()
const emit = defineEmits<{ quote: [message: Message] }>()
const own = computed(() => props.message.author.id === props.ws.user.id)
const locked = computed(() => props.message.encrypted && !props.message.unlocked)
const editable = computed(() => own.value && !locked.value && !props.message.system)
const threads = computed(() => props.ws.server.threads && !props.thread && !props.root)
const editing = ref(false)
const confirming = ref(false)
const busy = ref(false)
const text = ref('')

function edit() {
  if (props.ws.server.readOnly) return
  text.value = props.message.text
  editing.value = true
}

async function commit(remove = false) {
  busy.value = true
  await props.ws.run(async () => {
    if (remove) await props.ws.remove(props.message)
    else await props.ws.edit(props.message, text.value)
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
    app.notice(link ? 'Ссылка скопирована' : 'Текст скопирован')
  } catch { app.notice('Нет доступа к буферу обмена.') }
}
function react(code: string) { void props.ws.run(() => props.ws.react(props.message, code)) }
function flag(kind: 'pin' | 'star') { void props.ws.run(() => props.ws.flag(props.message, kind)) }
defineExpose({ edit })
</script>

<template>
  <article class="message" :class="{ grouped, editing, system: message.system, dense: app.preferences.dense, nested: thread || root }" :data-mid="message.id">
    <template v-if="message.system">
      <span class="system-text"><b>{{ message.author.name }}</b> {{ message.system }}
        <button v-if="message.discussionId" class="link" @click="ws.run(() => ws.openRelated(message.discussionId!))">
          {{ ws.findRoom(message.discussionId) ? 'Открыть' : 'Вступить' }} {{ message.text ? '«' + message.text + '»' : '' }}
        </button>
      </span><time>{{ timeLabel(message.time) }}</time>
    </template>
    <template v-else>
      <div class="author">
        <time v-if="grouped" class="mini-time">{{ timeLabel(message.time) }}</time>
        <Avatar v-else :ws="ws" :name="message.author.name" :username="message.author.username"/>
      </div>
      <div class="grow">
        <div v-if="!grouped" class="byline">
          <strong class="clip" :title="'@' + message.author.username">{{ message.author.name }}</strong>
          <time :datetime="new Date(message.time).toISOString()" :title="new Date(message.time).toLocaleString('ru')">{{ timeLabel(message.time) }}</time>
          <Pin v-if="message.pinned" class="sm" aria-label="Закреплено"/>
          <Star v-if="message.starred" class="sm gold" fill="currentColor" aria-label="В сохранённых"/>
        </div>
        <button v-if="message.thread && !thread" class="thread-label" @click="ws.openThread(message)"><MessagesSquare class="sm"/> Ответ в треде</button>
        <div v-if="locked" class="flex muted"><LockKeyhole class="sm" /> Нет ключа для этого сообщения</div>
        <MessageEditor v-else-if="editing" v-model="text" label="Изменить сообщение" :busy="busy"
          :policy="message.encrypted ? ws.server.encryption : undefined" @cancel="editing = false" @save="commit()"/>
        <RichText v-else-if="message.text" :ws="ws" :text="message.text" />
        <span v-if="message.removedFiles" class="muted">Вложение удалено</span>
        <span v-if="message.edited && !editing" class="edited">изменено</span>
        <AttachmentView v-for="file in message.attachments" :key="file.url + app.ui.cacheVersion" :ws="ws" :file="file" :rid="message.rid"/>
        <div v-if="message.reactions.length" class="reactions">
          <button v-for="r of message.reactions" :key="r.code"
            :disabled="!ws.online" :title="r.usernames.join(', ')" :aria-pressed="r.usernames.includes(ws.user.username)"
            :aria-label="asEmoji(r.code) + ' · ' + r.usernames.length" @click="react(r.code)">{{ asEmoji(r.code) }} <span>{{ r.usernames.length }}</span></button>
          <EmojiMenu mode="add" :disabled="!ws.online" @pick="react"/>
        </div>
        <button v-if="threads && message.replies" class="thread-label replies" @click="ws.openThread(message)">
          <MessageSquare class="sm"/> {{ replies(message.replies) }}
          <span v-if="message.replyTime" class="reply-time">Последний в {{ timeLabel(message.replyTime) }}</span>
          <ThreadBadge :ws="ws" :root="message"/>
        </button>
      </div>
      <div v-if="!editing && !locked" class="tools">
        <EmojiMenu mode="quick" :disabled="!ws.online" @pick="react"/>
        <IconButton v-if="threads" class="quick" label="Ответить в треде" @click="ws.openThread(message)"><MessagesSquare/></IconButton>
        <IconButton class="quick" :title="message.starred ? 'Убрать из сохранённых' : 'Сохранить сообщение'" label="Сохранить сообщение"
          :disabled="!ws.online" @click="flag('star')"><Star :fill="message.starred ? 'currentColor' : 'none'"/></IconButton>
        <Menu label="Действия с сообщением">
          <template #trigger><Ellipsis /></template>
          <button v-if="threads" @click="ws.openThread(message)"><MessagesSquare/> Ответить в треде</button>
          <button v-if="!ws.server.readOnly && ws.server.discussions !== false && !ws.room?.parentId && !ws.room?.federated && !ws.room?.archived && !ws.room?.readOnly && !locked"
            :disabled="!ws.online" @click="app.dialog('discussion', '', message.id)"><MessageSquare/> Создать обсуждение</button>
          <button v-if="message.text && !ws.server.readOnly && !ws.room?.readOnly && !ws.room?.archived" @click="emit('quote', message)"><Quote/> Цитировать</button>
          <button v-if="message.text" @click="copy()"><Copy/> Копировать текст</button>
          <button v-if="!ws.demo" @click="copy(true)"><Link2/> Копировать ссылку</button>
          <button :disabled="!ws.online" @click="flag('star')"><Star/> {{ message.starred ? 'Убрать из сохранённых' : 'Сохранить сообщение' }}</button>
          <button :disabled="!ws.online" @click="flag('pin')"><PinOff v-if="message.pinned"/><Pin v-else/> {{ message.pinned ? 'Открепить' : 'Закрепить' }}</button>
          <ThreadFollowButton v-if="ws.server.threads && !message.thread" :ws="ws" :root="message"/>
          <hr v-if="editable"/>
          <button v-if="editable && !ws.server.readOnly && message.text && !(message.encrypted && message.attachments.length)" :disabled="!ws.online" @click="edit"><Pencil/> Изменить</button>
          <button v-if="editable" class="danger" :disabled="!ws.online" @click="confirming = true"><Trash2/> Удалить</button>
        </Menu>
      </div>
      <DialogFrame v-if="confirming" title="Удалить сообщение?" @close="confirming = false">
        <div class="stack">
          <p>Сообщение исчезнет из переписки для всех участников.</p>
          <Notice class="clip">{{ message.text || message.attachments[0]?.name }}</Notice>
          <FormActions destructive :disabled="busy" @cancel="confirming = false" @confirm="commit(true)">Удалить</FormActions>
        </div>
      </DialogFrame>
    </template>
  </article>
</template>

<style>
.message { display: flex; position: relative; gap: var(--space-12); margin-top: var(--space-6);
  padding: var(--space-6) var(--gutter); font-size: var(--text-message); }
.message.grouped { margin-top: 0; padding-block: 1px; }
.message.dense { --avatar-size: var(--avatar-dense); margin-top: var(--space-2); padding-block: var(--space-4);
  font-size: var(--text-body); }
.message.nested { --avatar-size: var(--avatar-thread); font-size: var(--text-body); gap: var(--space-10); }
.message .author { flex: 0 0 var(--avatar-size); width: var(--avatar-size); padding-top: var(--space-2); }
.message .byline { display: flex; gap: var(--space-8); align-items: baseline; margin-bottom: var(--space-2); }
.message .byline strong { font-size: var(--text-body); font-weight: var(--weight-bold); color: var(--ink);
  letter-spacing: -.012em; }
.message time,.message .edited { color: var(--muted); font-weight: var(--weight-body); font-size: var(--text-time);
  line-height: 1.4; }
.message .byline svg { color: var(--secondary); align-self: center; width: 12px; height: 12px; }
.message .byline .gold { color: var(--favorite); }
.message .mini-time { opacity: 0; display: block; font-size: var(--text-micro); text-align: center; }
.message:hover .mini-time { opacity: 1; }
.message.system { color: var(--secondary); align-items: center;
  padding-left: calc(var(--gutter) + var(--avatar-size) + var(--space-12)); font-size: var(--text-small); }
.message > .tools { position: absolute; top: -13px; right: var(--gutter); z-index: 1; align-items: center;
  display: flex; background: var(--canvas);
  border-radius: var(--radius-control); border: var(--border-line); box-shadow: var(--shadow-floating); opacity: 0;
  pointer-events: none; padding: var(--space-2); }
.message > .tools .icon { width: 31px; height: 28px; border-radius: var(--radius-small); }
.message > .tools svg { width: 16px; height: 16px; }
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
  .message.grouped { padding-right: 41px; }
}
</style>
