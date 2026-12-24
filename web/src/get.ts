import '@fontsource/chakra-petch/latin-500.css'
import '@fontsource/chakra-petch/latin-700.css'
import '@fontsource-variable/instrument-sans/standard.css'
import '../../src/renderer/src/styles/tokens.css'
import './home.css'
import './get.css'
import { START, archOf, deviceOf, installer, sendLink, type Arch } from './device'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
const device = deviceOf(navigator)
for (const el of document.querySelectorAll<HTMLElement>('[data-for]')) el.hidden = el.dataset.for !== device
if (device !== 'windows') $('steps-title').textContent = 'On your PC, Windows will ask once'

/** Puts the installer that fits this PC on the big button, and the other one under it. */
function offer(arch: Arch): void {
  const other: Arch = arch === 'x64' ? 'arm64' : 'x64'
  const main = $<HTMLAnchorElement>('download')
  const alt = $<HTMLAnchorElement>('other')
  main.href = installer(arch)
  main.dataset.file = arch
  alt.href = installer(other)
  alt.dataset.file = other
  $('other-ask').textContent = arch === 'x64' ? 'On an ARM PC, like a Snapdragon laptop?' : 'This is an ARM PC. Need Intel or AMD?'
  alt.textContent = arch === 'x64' ? 'Get the ARM version' : 'Get that version'
  name(arch)
}
function name(arch: Arch): void {
  for (const el of document.querySelectorAll('[data-filename]')) el.textContent = `LevelUp-Setup-${arch}.exe`
}

/** The download has been asked for: the button steps back and the steps move up into view. */
function started(arch: Arch): void {
  // After the click has gone through, so the link being followed doesn't change under it.
  setTimeout(() => offer(arch))
  document.body.classList.add('started')
  $('win-title').textContent = 'It\'s on its way'
  $('win-line').textContent = 'Three things to press, and you\'re in.'
  $('download').textContent = 'Nothing happening? Download again'
  $('download').classList.remove('go', 'big')
  $('win-title').focus({ preventScroll: true })
  scrollTo(0, 0)
}

if (device === 'windows') {
  const wanted = location.hash === START
  // Gone from the address at once, so a refresh or the back button never downloads it twice.
  if (wanted) history.replaceState(null, '', location.pathname)
  void archOf(navigator).then((arch) => {
    if (!wanted) return offer(arch)
    started(arch)
    const go = (): void => location.assign(installer(arch))
    if (document.readyState === 'complete') go()
    else addEventListener('load', go, { once: true })
  })
  // The links download by themselves. This only shows what comes next.
  for (const id of ['download', 'other']) $(id).addEventListener('click', () => started($(id).dataset.file as Arch))
}

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-send]')) {
  // A Mac's share sheet can send it too, so only promise copying where that's what happens.
  if (device === 'other' && typeof navigator.share === 'function') b.textContent = 'Send the link'
  b.addEventListener('click', () => void sendLink().then((sent) => {
    const act = b.closest('.act')!
    const said = act.querySelector('[data-said]')!
    said.textContent = sent === 'copied' ? 'Link copied. Paste it somewhere you\'ll see it on your PC.' : sent === 'shared' ? 'Sent. See you at your PC.' : ''
    if (sent !== 'failed') return
    said.textContent = 'Couldn\'t copy it here. Type the address below on your PC.'
    getSelection()?.selectAllChildren(act.querySelector('[data-address]')!)
  }))
}

// "Browser holding it back?" jumps to an answer, so open it on the way.
const openAnswer = (): void => {
  const d = location.hash ? document.getElementById(location.hash.slice(1)) : null
  if (d instanceof HTMLDetailsElement) d.open = true
}
addEventListener('hashchange', openAnswer)
document.querySelector('a[href="#held"]')!.addEventListener('click', () => ($<HTMLDetailsElement>('held').open = true))
openAnswer()
