<script setup lang="ts">
import { t } from '@/i18n'
import { useClient } from '@/ui/composables/useClient'
import LanguageSelect from '../settings/LanguageSelect.vue'
import LoginForm from './LoginForm.vue'
import OrbitArt from './OrbitArt.vue'

const { state } = useClient().updates
</script>

<template>
  <main class="welcome scroll">
    <section>
      <header><img src="/mark.svg" alt="" width="34" height="34" /> Rocket.Chat Client</header>
      <div class="box"><LoginForm standalone /></div>
      <footer><span>{{ t('common.version', { version: state.current }) }}</span><LanguageSelect/></footer>
    </section>
    <aside><OrbitArt /></aside>
  </main>
</template>

<style scoped>
.welcome { --login-width: min(100%, 399px); }
.welcome { height: 100%; display: grid; grid-template-columns: minmax(482px, 51fr) minmax(0,49fr); }
section { display: flex; flex-direction: column; min-height: 100%; padding: 39px clamp(36px,4.7vw,74px) 29px; }
header { display: flex; align-items: center; gap: var(--space-12); font-size: var(--text-title);
  font-weight: var(--weight-heading); letter-spacing: -.035em; }
.box { flex: 1; display: flex; flex-direction: column; justify-content: center; width: var(--login-width); margin: 0 auto;
  padding: 55px 0 66px; }
footer { --field-width: auto; --field-font: var(--text-small); --field-height: var(--control-list); display: flex; align-items: center; justify-content: space-between; gap: var(--space-8); flex-wrap: wrap;
  font-size: var(--text-caption); color: var(--muted); }
aside { padding: 18px 18px 18px 0; height: 100dvh; position: sticky; top: 0; overflow: hidden; }
.orbit-art { display: block; width: 100%; height: 100%; border-radius: var(--radius-art); }
@media (max-width: 820px) {
  .welcome { display: flex; flex-direction: column-reverse; justify-content: flex-end; }
  section { min-height: auto; flex: 1; padding: 26px clamp(22px,7vw,52px) calc(var(--space-20) + var(--safe-bottom)); }
  aside { height: clamp(116px,25dvh,250px); position: relative; flex-shrink: 0; padding: 0; }
  .orbit-art { border-radius: 0; position: absolute; top: 0; height: 100%; }
  header,footer { width: var(--login-width); margin: 0 auto; }
  header { font-size: var(--text-heading); }
  header img { width: 30px; height: 30px; }
  .box { padding: 35px 0; }
}
@media (max-height: 640px) {
  .box { padding: var(--space-24) 0; }
  section { padding-top: calc(var(--space-20) + var(--safe-top)); }
  aside { display: none; }
  .welcome { display: block; }
}
</style>
