<template>
  <div class="shell">
    <AppHeader />
    <NuxtPage />
  </div>
</template>

<style>
:root {
  --bg: #ffffff;
  --fg: #1a1d21;
  --muted: #6b7280;
  --border: #e5e7eb;
  --accent: #2563eb;
  --up: #15803d;
  --down: #b91c1c;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0f1216;
    --fg: #e6e8eb;
    --muted: #9aa3ad;
    --border: #272c33;
    --accent: #60a5fa;
    --up: #4ade80;
    --down: #f87171;
  }
}
* {
  box-sizing: border-box;
}
body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}
.container {
  max-width: 960px;
  margin: 0 auto;
  padding: 24px 16px 48px;
}
</style>
