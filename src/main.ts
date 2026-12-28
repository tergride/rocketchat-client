import { createApp } from 'vue'
import '@fontsource-variable/inter'
import './ui/tokens.css'
import './ui/base.css'
import { i18n } from './i18n'
import { ClientApp } from './app/store'
import { clientKey } from './ui/composables/useClient'
import App from './App.vue'

createApp(App).use(i18n).provide(clientKey, new ClientApp()).mount('#app')
