import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { WIDGET_PAGE } from '../src/main/widget-page'

const pkg = (name: string): string => resolve(__dirname, `../packages/${name}/src/index.ts`)

/**
 * The app's stream widget, as it is, for the home page to show. In the app it listens to the local server; here the page
 * around it sends the same messages. Fonts come from the site's own folder.
 */
function widget(): Plugin {
  const swap = (page: string, from: string, to: string): string => {
    if (!page.includes(from)) throw new Error(`The stream widget changed: "${from}" is gone. Update web/vite.config.ts.`)
    return page.replace(from, to)
  }
  let page = swap(WIDGET_PAGE, "var es = new EventSource('/events');", "var es = {}; addEventListener('message', function (e) { if (e.source === parent && e.origin === location.origin) es.onmessage({ data: JSON.stringify(e.data) }); });")
  page = swap(page, '</script>', "parent.postMessage('widget-ready', location.origin);\n</script>")
  page = swap(page, 'url("/font.woff2")', 'url("./fonts/chakra-petch-700.woff2")')
  page = swap(page, 'url("/street.woff2")', 'url("./fonts/sedgwick-ave-display.woff2")')
  page = swap(page, '<title>', '<meta name="robots" content="noindex">\n<title>')
  return { name: 'levelup-widget', generateBundle() { this.emitFile({ type: 'asset', fileName: 'widget.html', source: page }) } }
}

// The website: the home page, the download page at /get/, and the Rep Lab at /try/. scripts/build-site.mjs adds the pictures and the pose runtime.
export default defineConfig({
  root: __dirname,
  base: './',
  publicDir: false,
  plugins: [widget()],
  resolve: { alias: { '@readyup/pose-types': pkg('pose-types'), '@readyup/exercise': pkg('exercise'), '@readyup/sim': pkg('sim') } },
  worker: { format: 'es' },
  build: {
    outDir: resolve(__dirname, '../dist/site'), emptyOutDir: false, assetsInlineLimit: 0,
    rollupOptions: { input: { home: resolve(__dirname, 'index.html'), get: resolve(__dirname, 'get/index.html'), try: resolve(__dirname, 'try/index.html') } }
  }
})
