import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const pkg = (name: string): string => resolve(__dirname, `../packages/${name}/src/index.ts`)

// The Rep Lab page at /try/ on the landing page. scripts/build-site.mjs puts it together with site/.
export default defineConfig({
  root: __dirname,
  base: './',
  publicDir: false,
  resolve: { alias: { '@readyup/pose-types': pkg('pose-types'), '@readyup/exercise': pkg('exercise'), '@readyup/sim': pkg('sim') } },
  worker: { format: 'es' },
  build: { outDir: resolve(__dirname, '../dist/site/try'), emptyOutDir: true, assetsInlineLimit: 0 }
})
