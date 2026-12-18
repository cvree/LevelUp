import { mulberry32 } from './rng'

/**
 * Synthetic game screens (RGBA) for the match-end check: no real captures in the repo. A "play" frame is busy
 * and colourful (with scattered red and gold bits like health bars and ability icons); an "end" frame is that frame
 * dimmed, with a wide blocky result word across the middle.
 */
export type SyntheticScreen = 'play' | 'victory' | 'defeat' | 'red_flash' | 'gold_icon'

const GOLD: readonly [number, number, number] = [250, 196, 58]
const RED: readonly [number, number, number] = [228, 48, 56]

export function syntheticScreen(kind: SyntheticScreen, width = 256, height = 144, seed = 3): { width: number; height: number; data: Uint8Array; order: 'rgba' } {
  const rand = mulberry32(seed)
  const data = new Uint8Array(width * height * 4)
  const put = (x: number, y: number, [r, g, b]: readonly [number, number, number]): void => {
    const i = (y * width + x) * 4
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255
  }
  // Gameplay: smooth muted scenery plus noise.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const n = rand() * 40
      put(x, y, [70 + ((x * 3) % 60) + n, 90 + ((y * 2) % 50) + n, 110 + n])
    }
  }
  // Scattered HUD bits in the banner colours.
  for (let k = 0; k < 40; k++) {
    const x = Math.floor(rand() * (width - 4))
    const y = Math.floor(rand() * (height - 3))
    const c = rand() < 0.5 ? RED : GOLD
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 4; dx++) put(x + dx, y + dy, c)
  }
  if (kind === 'play') return { width, height, data, order: 'rgba' }
  if (kind === 'red_flash') {
    for (let i = 0; i < data.length; i += 4) { data[i] = Math.min(255, data[i]! + 150); data[i + 1] = data[i + 1]! >> 2; data[i + 2] = data[i + 2]! >> 2 }
    return { width, height, data, order: 'rgba' }
  }
  if (kind === 'gold_icon') {
    // A big gold icon in the middle, square rather than a wide word.
    for (let y = Math.floor(height * 0.3); y < height * 0.55; y++) for (let x = Math.floor(width * 0.44); x < width * 0.56; x++) put(x, y, GOLD)
    return { width, height, data, order: 'rgba' }
  }
  for (let i = 0; i < data.length; i += 4) { data[i] = data[i]! >> 1; data[i + 1] = data[i + 1]! >> 1; data[i + 2] = data[i + 2]! >> 1 }
  // The word: 7 blocky letters across ~55% of the width, ~12% of the height, each with a hole.
  const c = kind === 'victory' ? GOLD : RED
  const top = Math.floor(height * 0.36)
  const bottom = Math.floor(height * 0.48)
  const left = Math.floor(width * 0.22)
  const letter = Math.floor((width * 0.56) / 7)
  for (let l = 0; l < 7; l++) {
    const lx = left + l * letter
    for (let y = top; y < bottom; y++) {
      for (let x = lx; x < lx + letter - 3; x++) {
        const hole = x > lx + 3 && x < lx + letter - 6 && y > top + 3 && y < bottom - 3
        if (!hole) put(x, y, c)
      }
    }
  }
  return { width, height, data, order: 'rgba' }
}
