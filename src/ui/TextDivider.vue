<template>
  <div class="divider"><slot/></div>
</template>

<style scoped>
.divider { display: flex; align-items: center; gap: var(--space-12); font-size: var(--text-caption); color: var(--muted); }
.divider::before, .divider::after { content: ''; flex: 1; height: 1px; min-width: 0; background: var(--line); }
</style>
