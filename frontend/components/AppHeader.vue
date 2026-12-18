<script setup lang="ts">
const items = [
  { label: 'Home', to: '/' },
  { label: 'Stocks', to: '/stocks' },
  { label: 'About', to: '/about' },
]
</script>

<template>
  <header class="header">
    <nav class="nav" aria-label="Main">
      <span class="brand">Hello App</span>
      <NuxtLink v-for="item in items" :key="item.to" :to="item.to" class="link">
        {{ item.label }}
      </NuxtLink>
    </nav>
  </header>
</template>

<style scoped>
.header {
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  background: var(--bg);
  z-index: 10;
}
.nav {
  max-width: 960px;
  margin: 0 auto;
  padding: 0 16px;
  height: 56px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.brand {
  font-weight: 700;
  margin-right: 16px;
}
.link {
  padding: 8px 12px;
  border-radius: 6px;
  color: var(--muted);
  text-decoration: none;
  font-size: 15px;
}
.link:hover {
  color: var(--fg);
}
.link.router-link-exact-active {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  font-weight: 600;
}
</style>
