<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ username: string }>()
const styles: Record<string, [string, string, string, string]> = {
  sasha: ['#9fc9f9', '#422c25', '#ffc49e', '#2852b0'],
  lera: ['#f7cdad', '#663728', '#ffcea5', '#d96345'],
  ivan: ['#a7d7cc', '#1d3038', '#eda87b', '#164f59'],
  tonya: ['#d3c7f7', '#2d2130', '#e5a078', '#7951ba'],
  timur: ['#f6d995', '#292735', '#be7652', '#333651'],
  yulia: ['#b2d8e6', '#d78646', '#ffccac', '#436cb4'],
}
const shades = computed(() => styles[props.username] ?? styles.sasha!)
const woman = computed(() => ['lera', 'tonya', 'yulia'].includes(props.username))
</script>

<template>
  <svg viewBox="0 0 64 64" aria-hidden="true">
    <path :fill="shades[0]" d="M0 0h64v64H0z"/>
    <path v-if="woman" :fill="shades[1]" d="M12 52C6 45 14 36 13 29 9 10 23 5 31 6 46 3 55 18 51 35c1 10 7 11 2 17Z"/>
    <circle v-if="username === 'tonya'" cx="41" cy="12" r="11" :fill="shades[1]"/>
    <path :fill="shades[3]" d="M5 68q0-18 25-22h5q21 2 25 22Z"/>
    <path :fill="shades[2]" d="M26 39h13v9q-5 10-13 0Z"/>
    <path fill="#8d4737" opacity=".38" d="M26 40h13v4q-5 6-13 2Z"/>
    <path :fill="shades[2]" d="M17 28C16 9 28 9 34 9c11 0 15 9 14 21q4-3 3 2-1 5-5 4c-3 13-21 14-26 0-5 0-8-10-3-8Z"/>
    <path v-if="woman" :fill="shades[1]" d="M16 33C9 9 27 5 34 7q16 0 16 24-9-5-13-15-6 10-18 11l-1 7Z"/>
    <path v-else-if="username === 'sasha'" :fill="shades[1]" d="M16 29Q10 19 17 13l-3-3 7 1Q38-1 43 12q11 0 5 18l-3-2-2-11q-15 9-24 5l1 7Z"/>
    <path v-else :fill="shades[1]" d="M16 31q-7-13 2-18-1-8 9-6 3-7 12 0 7-2 8 6 8 2 1 17l-3-1-2-10q-8 4-20 1l-4 10Z"/>
    <path v-if="username === 'ivan'" :fill="shades[1]" d="M18 29q3 10 9 9 5-5 12 0 6 0 8-11-1 21-14 21-13 0-15-19Z"/>
    <g fill="#28232f">
      <ellipse cx="26" cy="30" rx="1.25" ry="1.9"/><ellipse cx="40" cy="30" rx="1.25" ry="1.9"/>
    </g>
    <g fill="none" stroke="#432e2b" stroke-linecap="round" stroke-width="1.5">
      <path d="M23 25q3-2 5 0m10 0q2-2 5 0"/><path d="M30 38q3 3 7-.5" :stroke="username === 'ivan' ? '#fff' : '#90392e'"/>
    </g>
    <path d="m33 30-1 4h2" stroke="#934637" fill="none" opacity=".5"/>
    <g v-if="username === 'timur' || username === 'yulia'" fill="none" stroke="#272b41" stroke-width="1.7">
      <circle cx="25" cy="30" r="6"/><circle cx="41" cy="30" r="6"/><path d="M31 30h4"/>
    </g>
  </svg>
</template>
