<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Bell, BellOff, Check, Copy, Ellipsis, Link2, LockKeyhole, MessageSquare, MessagesSquare, Pencil, Pin, PinOff, Quote, SmilePlus, Star, Trash2 } from '@lucide/vue'
import { app } from '../app/store'
import type { Workspace } from '../app/workspace'
import { asEmoji, commonReactions } from '../domain/markup'
import { messageUrl } from '../rocket/urls'
import type { Message } from '../domain/model'
import { replies, timeLabel } from './format'
import Avatar from './Avatar.vue'
import RichText from './RichText.vue'
import AttachmentView from './AttachmentView.vue'
import DialogFrame from './DialogFrame.vue'
import Menu from './Menu.vue'
import MentionHint from './MentionHint.vue'
import ThreadBadge from './ThreadBadge.vue'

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
const input = ref<HTMLTextAreaElement>()

async function edit() {
  if (props.ws.server.readOnly) return
  text.value = props.message.text
  editing.value = true
  await nextTick()
  input.value?.focus()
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
function flag(kind: 'pin' | 'star' | 'follow') { void props.ws.run(() => props.ws.flag(props.message, kind)) }
defineExpose({ edit })
</script>

<template>
  <article class="message" :class="{ grouped, editing, system: message.system, dense: app.preferences.dense }" :data-mid="message.id">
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
        <Avatar v-else :ws="ws" :name="message.author.name" :username="message.author.username" :size="app.preferences.dense ? 30 : 38"/>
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
        <div v-else-if="editing" class="inline-editor">
          <MentionHint v-if="message.encrypted" :text="text" :policy="ws.server.encryption" />
          <textarea ref="input" v-model="text" rows="3" class="input" aria-label="Изменить сообщение" @keydown.esc.stop="editing = false"
            @keydown.ctrl.enter.prevent="commit()" />
          <div class="actions">
            <button class="btn small" @click="editing = false">Отмена</button>
            <button class="btn small primary" :disabled="busy || !text.trim()" @click="commit()"><Check class="sm"/> Сохранить</button>
          </div>
        </div>
        <RichText v-else-if="message.text" :ws="ws" :text="message.text" />
        <span v-if="message.removedFiles" class="muted">Вложение удалено</span>
        <span v-if="message.edited && !editing" class="edited">изменено</span>
        <AttachmentView v-for="file in message.attachments" :key="file.url + app.ui.cacheVersion" :ws="ws" :file="file" :rid="message.rid"/>
        <div v-if="message.reactions.length" class="reactions">
          <button v-for="r of message.reactions" :key="r.code" :class="{ chosen: r.usernames.includes(ws.user.username) }"
            :disabled="!ws.online" :title="r.usernames.join(', ')" :aria-pressed="r.usernames.includes(ws.user.username)"
            :aria-label="asEmoji(r.code) + ' · ' + r.usernames.length" @click="react(r.code)">{{ asEmoji(r.code) }} <span>{{ r.usernames.length }}</span></button>
          <Menu label="Добавить реакцию" align="left" trigger-class="react-add">
            <template #trigger><SmilePlus class="sm"/></template>
            <div class="reaction-picks"><button v-for="code of commonReactions" :key="code" :aria-label="code" :disabled="!ws.online" @click="react(code)">{{ asEmoji(code) }}</button></div>
          </Menu>
        </div>
        <button v-if="threads && message.replies" class="thread-label replies" @click="ws.openThread(message)">
          <MessageSquare class="sm"/> {{ replies(message.replies) }}
          <span v-if="message.replyTime">Последний в {{ timeLabel(message.replyTime) }}</span>
          <ThreadBadge :ws="ws" :root="message"/>
        </button>
      </div>
      <div v-if="!editing && !locked" class="tools">
        <Menu label="Реакция" trigger-class="icon quick">
          <template #trigger><SmilePlus/></template>
          <div class="reaction-picks"><button v-for="code of commonReactions" :key="code" :aria-label="code" :disabled="!ws.online" @click="react(code)">{{ asEmoji(code) }}</button></div>
        </Menu>
        <button v-if="threads" class="icon quick" title="Ответить в треде" aria-label="Ответить в треде" @click="ws.openThread(message)"><MessagesSquare/></button>
        <button class="icon quick" :title="message.starred ? 'Убрать из сохранённых' : 'Сохранить сообщение'" aria-label="Сохранить сообщение"
          :disabled="!ws.online" @click="flag('star')"><Star :fill="message.starred ? 'currentColor' : 'none'"/></button>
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
          <button v-if="ws.server.threads && !message.thread" :disabled="!ws.canChangeFollow(message)" @click="flag('follow')"><BellOff v-if="message.following"/><Bell v-else/>{{ message.following ? 'Не следить за тредом' : 'Следить за тредом' }}</button>
          <hr v-if="editable"/>
          <button v-if="editable && !ws.server.readOnly && message.text && !(message.encrypted && message.attachments.length)" :disabled="!ws.online" @click="edit"><Pencil/> Изменить</button>
          <button v-if="editable" class="danger" :disabled="!ws.online" @click="confirming = true"><Trash2/> Удалить</button>
        </Menu>
      </div>
      <DialogFrame v-if="confirming" title="Удалить сообщение?" @close="confirming = false">
        <div class="stack">
          <p>Сообщение исчезнет из переписки для всех участников.</p>
          <p class="note clip">{{ message.text || message.attachments[0]?.name }}</p>
          <div class="actions">
            <button class="btn" @click="confirming = false">Отмена</button>
            <button class="btn negative" :disabled="busy" @click="commit(true)">Удалить</button>
          </div>
        </div>
      </DialogFrame>
    </template>
  </article>
</template>

<style>
.message { display: flex; position: relative; gap: 12px; margin-top: 6px; padding: 6px var(--gutter); font-size: 14.5px; }
.message.grouped { margin-top: 0; padding-block: 1px; }
.message.dense { margin-top: 2px; padding-block: 3px; font-size: 14px; }
.message .author { flex: 0 0 38px; width: 38px; padding-top: 2px; }
.message.dense .author { flex-basis: 30px; width: 30px; }
.message .byline { display: flex; gap: 9px; align-items: baseline; margin-bottom: 2px; }
.message .byline strong { font-size: 14px; font-weight: 650; color: var(--ink); letter-spacing: -.012em; }
.message time,.message .edited { color: var(--muted); font-weight: 430; font-size: 11px; line-height: 1.4; }
.message .byline svg { color: var(--secondary); align-self: center; width: 12px; height: 12px; }
.message .byline .gold { color: #c68617; }
.message .mini-time { opacity: 0; display: block; font-size: 10px; text-align: center; }
.message:hover .mini-time { opacity: 1; }
.message.system { color: var(--secondary); align-items: center; padding-left: calc(var(--gutter) + 50px); font-size: 13px; }
.message .tools { position: absolute; top: -13px; right: var(--gutter); z-index: 1; align-items: center; display: flex; background: var(--canvas);
  border-radius: 9px; border: 1px solid var(--line); box-shadow: 0 2px 6px #1117340e; opacity: 0; pointer-events: none; padding: 2px; }
.message .tools .icon { width: 31px; height: 28px; border-radius: 6px; }
.message .tools svg { width: 16px; height: 16px; }
.message:hover,.message:focus-within { background: color-mix(in srgb, var(--fill) 65%, transparent); }
.message:hover .tools,.message:focus-within .tools,.message .tools:has([aria-expanded=true]) { opacity: 1; pointer-events: auto; }
.message .thread-label { font-size: 12px; font-weight: 570; color: var(--accent-text); padding: 2px 0; gap: 6px; }
.message .thread-label:hover { text-decoration: underline; }
.message .replies { margin-top: 7px; }
.message .replies span { color: var(--muted); font-weight: 430; margin-left: 2px; font-size: 11px; }
.message .reactions { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 7px; }
.message .reactions button { display: inline-flex; gap: 5px; border: 1px solid var(--line); background: var(--sidebar); font-size: 14px;
  min-height: 27px; padding: 2px 8px; border-radius: 15px; color: var(--secondary); }
.message .reactions button.chosen { background: var(--accent-bg); color: var(--accent-text); border-color: var(--accent-line); }
.message .reactions button:hover { border-color: var(--accent); }
.message .reactions span { font-size: 12px; font-weight: 555; }
.message .reactions .react-add { width: 28px; padding: 0; }
.reaction-picks { display: grid; grid-template-columns: repeat(4,1fr); gap: 2px; }
.reaction-picks button { padding: 7px 5px; font-size: 19px; }
.reaction-picks button:hover { background: var(--hover); }
.inline-editor { display: flex; flex-direction: column; gap: 8px; padding-top: 5px; }
.message.focused { background: var(--accent-bg); }
@media (hover: none), (max-width: 760px) {
  .message { gap: 9px; font-size: 14px; }
  .message .tools { top: 0; right: 7px; opacity: 1; pointer-events: auto; background: transparent; border: 0; box-shadow: none; padding: 0; }
  .message .tools .quick { display: none; }
  .message .byline { padding-right: 26px; }
  .message.grouped { padding-right: 41px; }
  .message .tools .icon { height: 28px; }
}
</style>
