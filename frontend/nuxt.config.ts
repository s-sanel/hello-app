export default defineNuxtConfig({
  compatibilityDate: '2024-11-01',
  devtools: { enabled: false },
  app: {
    // GitHub Pages serves project sites from /<repo>/
    baseURL: process.env.NUXT_APP_BASE_URL || '/',
  },
  nitro: {
    preset: process.env.GITHUB_ACTIONS ? 'github_pages' : undefined,
  },
})
