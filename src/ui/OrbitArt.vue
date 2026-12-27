<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
const narrow = matchMedia('(max-width: 820px)')
const mobile = ref(narrow.matches)
const resize = () => { mobile.value = narrow.matches }
narrow.addEventListener('change', resize)
onBeforeUnmount(() => narrow.removeEventListener('change', resize))
</script>
<template>
  <svg class="orbit-art" :viewBox="mobile ? '0 134 640 346' : '0 0 640 820'" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="space" x1="0" x2=".28" y1="0" y2="1">
        <stop stop-color="#142464"/><stop offset=".46" stop-color="#455bc5"/><stop offset=".78" stop-color="#90a5ef"/><stop offset="1" stop-color="#ffc0aa"/>
      </linearGradient>
      <linearGradient id="moon" x2=".2" y2="1">
        <stop stop-color="#fff5c9"/><stop offset=".56" stop-color="#ffb28f"/><stop offset="1" stop-color="#eb8691"/>
      </linearGradient>
      <linearGradient id="glass" x2="1" y2=".5"><stop stop-color="#243f9d"/><stop offset="1" stop-color="#80caff"/></linearGradient>
      <linearGradient id="body" x2="1" y2=".2"><stop stop-color="#fff8ed"/><stop offset=".67" stop-color="#fff"/><stop offset="1" stop-color="#9bb6ff"/></linearGradient>
      <linearGradient id="tail" x1="0" x2="1" y1="1" y2="0"><stop stop-color="#ffcfac" stop-opacity="0"/><stop offset="1" stop-color="#ffedbc"/></linearGradient>
      <pattern id="stars" width="270" height="255" patternUnits="userSpaceOnUse">
        <g fill="#e1ebff">
          <circle cx="23" cy="93" r="1"/><circle cx="70" cy="187" r="1.5"/><circle cx="180" cy="134" r=".7"/>
          <circle cx="165" cy="213" r=".8"/><circle cx="80" cy="15" r="1"/><circle cx="236" cy="215" r="1.2"/>
          <circle cx="255" cy="20" r="1"/><circle cx="100" cy="80" r=".8"/><circle cx="140" cy="23" r=".7"/>
          <path d="m212 62 1.2 5 5.2 1.3-5.2 1.1L212 75l-1.1-5.6-5.3-1.1 5.3-1.3Z"/>
        </g>
      </pattern>
    </defs>
    <path d="M0 0h640v820H0z" fill="url(#space)"/>
    <path d="M0 0h640v675H0z" fill="url(#stars)" opacity=".8"/>
    <g transform="rotate(-28 320 400)" stroke="#d4e5ff" fill="none">
      <ellipse cx="325" cy="395" rx="520" ry="229" opacity=".23"/>
      <ellipse cx="321" cy="375" rx="447" ry="128" opacity=".35"/>
      <ellipse cx="316" cy="370" rx="464" ry="139" opacity=".14"/>
      <circle cx="236" cy="249" r="6" fill="#ecf1ff"/>
      <circle cx="496" cy="493" r="4" fill="#ecf1ff"/>
    </g>
    <circle cx="546" cy="632" r="260" fill="url(#moon)"/>
    <path fill="#f2a0a0" opacity=".54" d="M307 541q114-9 249 11l152 7v45l-192-17 58-8Z"/>
    <circle cx="544" cy="632" r="288" fill="none" stroke="#fff4e3" stroke-opacity=".4"/>
    <path d="M-50 757Q96 411 313 325L346 377Q148 480 48 841Z" fill="url(#tail)"/>
    <path d="M-10 791Q112 446 321 348" fill="none" stroke="#fffcdd" stroke-width="2" opacity=".72"/>
    <path d="M-67 724Q77 408 312 316" fill="none" stroke="#fff6ec" stroke-width="1" opacity=".45"/>
    <g transform="translate(367 293) rotate(41)">
      <path d="M-31 31C-72 49-82 68-86 112l44-22 16-9ZM31 31c41 18 51 37 55 81L42 90 26 81Z" fill="#fa795b"/>
      <path d="M-40 69h80l-8 30h-64Z" fill="#223475"/>
      <path d="M-48 18Q-48-76 0-127 48-76 48 18q0 37-12 64h-72q-12-27-12-64Z" fill="url(#body)"/>
      <path d="M-31-76Q-22-103 0-127q22 24 31 51c-15 5-48 5-62 0Z" fill="#ff775e"/>
      <circle cy="-12" r="29" fill="#a2b3ec"/><circle cy="-12" r="24" fill="#192962"/>
      <circle cy="-12" r="19" fill="url(#glass)"/><path d="M-12-17q5-10 15-8" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M0 39q-15 20-8 66l8 13 8-13q7-46-8-66Z" fill="#f86550"/>
      <path d="M-22 110q-4 30 22 73 26-43 22-73l-22 21Z" fill="#fff1cb"/>
    </g>
    <path d="m0 545 73 23 62 68 64 1 32-19 64 40 77 19 75-62 62-22 59-58 72-40v325H0Z" fill="#828adf"/>
    <path d="M0 583 100 635 156 662 223 636 300 709 377 675 427 684 489 655 528 610 611 568 640 522V820H0Z" fill="#5663c2"/>
    <path d="M0 722 34 693 101 649 140 684 184 679 234 716 270 724 316 706 347 723 413 700 467 704 555 646 596 648 640 599V820H0Z" fill="#3445a4"/>
    <path d="m0 692 73 24 116 38 107 10 66-11 60-29 46 3 98-57 74 19v131H0Z" fill="#172969"/>
    <path d="M-6 789 124 757l112 35 89 6 79-14 134-36 107-1v80H-6Z" fill="#111f50"/>
    <g fill="#fff1d2"><circle cx="102" cy="706" r="2"/><circle cx="110" cy="707" r="1.6"/><circle cx="451" cy="715" r="1.5"/><circle cx="433" cy="719" r="1.5"/></g>
  </svg>
</template>
