import '@fontsource/chakra-petch/latin-500.css'
import '@fontsource/chakra-petch/latin-700.css'
import '@fontsource/sedgwick-ave-display/latin-400.css'
import '@fontsource-variable/instrument-sans/standard.css'
import '../../src/renderer/src/styles/tokens.css'
import './home.css'
import { hero } from './hero'
import { cheat } from './cheat'
import { match } from './match'
import { seasons } from './seasons'
import { START, deviceOf, sendLink } from './device'

hero()
cheat()
match()
seasons()

// Every download button leads somewhere useful for this device. Without this script they're plain links to the installer.
const device = deviceOf(navigator)
for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-download]')) {
  if (device === 'phone') {
    a.textContent = 'Send it to your PC'
    a.setAttribute('aria-live', 'polite')
  }
  // The real address too, for opening it in a new tab.
  a.href = device === 'windows' ? `./get/${START}` : './get/'
  a.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
    // Windows: /get/ starts the right download and shows what to press next. Mac and Linux: it says what they can do instead.
    if (device !== 'phone') return
    e.preventDefault()
    void sendLink().then((sent) => {
      if (sent === 'copied') a.textContent = 'Link copied. Send it to yourself'
      // No share sheet and no clipboard: /get/ shows a short address to type.
      if (sent === 'failed') location.assign('./get/')
    })
  })
}
