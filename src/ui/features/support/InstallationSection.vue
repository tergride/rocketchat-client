<script setup lang="ts">
import { Copy } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import { widgetCode } from '@/domain/support/widget'
import { t } from '@/i18n'
import { ActionButton, TextArea } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

defineOptions({ inheritAttrs: false })
const { ws } = defineProps<{ ws: Workspace }>()
const code = widgetCode(ws.server.url)
const app = useClient()

async function copy() {
  try { await navigator.clipboard.writeText(code); app.notice('chat.copiedText') }
  catch { app.notice('chat.clipboard') }
}
</script>

<template>
  <div class="stack">
    <p>{{ t('support.widgetInstructions') }}</p>
    <TextArea :model-value="code" :label="t('support.widgetScript')" :rows="15" readonly spellcheck="false" dir="ltr"/>
    <ActionButton @click="copy" :disabled="!code"><Copy/>{{ t('support.copyWidget') }}</ActionButton>
  </div>
</template>
