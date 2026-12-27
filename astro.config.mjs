import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

const rawBase = process.env.BASE_PATH ?? '/PigTurePerfect';
const normalizedBase = rawBase === '/' ? '/' : `/${rawBase.replace(/^\/+|\/+$/g, '')}`;
const siteUrl = (process.env.SITE_URL ?? 'https://angadsinghkataria.github.io').replace(/\/+$/, '');

export default defineConfig({
  site: siteUrl,
  base: normalizedBase,
  output: 'static',
  trailingSlash: 'always',
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: {
      exclude: ['@imgly/background-removal'],
    },
    build: {
      chunkSizeWarningLimit: 1200,
    },
  },
});
