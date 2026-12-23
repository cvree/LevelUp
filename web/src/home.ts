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

hero()
cheat()
match()
seasons()

// The download is for a Windows PC. On anything else, the most useful thing is getting the link to one.
const onWindows = /Windows/.test(navigator.userAgent)
if (!onWindows) {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-download]')) {
    const share = async (): Promise<void> => {
      const url = `${location.origin}${location.pathname}`
      try {
        if (navigator.share) await navigator.share({ title: 'LevelUp', url })
        else {
          await navigator.clipboard.writeText(url)
          a.textContent = 'Link copied'
        }
      } catch {
        // Closed the share sheet, or no clipboard: the link itself still works.
      }
    }
    // Phones and tablets only: a Mac or Linux visitor may well want the file for another machine.
    if (matchMedia('(pointer: coarse)').matches) {
      a.textContent = 'Send it to your PC'
      a.addEventListener('click', (e) => {
        e.preventDefault()
        void share()
      })
    }
  }
}
