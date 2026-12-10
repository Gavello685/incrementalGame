import { defineConfig } from 'vite'

// Relative asset paths, so the built `dist/` folder runs from any URL:
// itch.io's HTML5 player, a subfolder, or straight from a zip.
export default defineConfig({
  base: './',
})
