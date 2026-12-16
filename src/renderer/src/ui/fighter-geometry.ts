import type { MuscleGroup } from '@readyup/session'

/** The fighter's shape in a 200×244 box, shared by the SVG on screen and the canvas on share cards. */
export interface Muscle { group: MuscleGroup; cx: number; cy: number; rx: [number, number]; ry: [number, number]; rot: number }

// [size at growth 0, size at growth 1]
export const MUSCLES: Muscle[] = [
  { group: 'arms', cx: 55, cy: 61, rx: [8, 22], ry: [5, 15], rot: -8 },
  { group: 'arms', cx: 145, cy: 61, rx: [8, 22], ry: [5, 15], rot: 8 },
  { group: 'arms', cx: 43, cy: 44, rx: [4, 9], ry: [7, 14], rot: 6 },
  { group: 'arms', cx: 157, cy: 44, rx: [4, 9], ry: [7, 14], rot: -6 },
  { group: 'chest', cx: 87, cy: 85, rx: [10, 20], ry: [6, 14], rot: 0 },
  { group: 'chest', cx: 113, cy: 85, rx: [10, 20], ry: [6, 14], rot: 0 },
  { group: 'core', cx: 100, cy: 116, rx: [7, 16], ry: [14, 26], rot: 0 },
  { group: 'legs', cx: 83, cy: 166, rx: [6, 16], ry: [16, 28], rot: 6 },
  { group: 'legs', cx: 117, cy: 166, rx: [6, 16], ry: [16, 28], rot: -6 },
  { group: 'legs', cx: 78, cy: 212, rx: [4, 10], ry: [8, 15], rot: 3 },
  { group: 'legs', cx: 122, cy: 212, rx: [4, 10], ry: [8, 15], rot: -3 }
]

export const BONES = 'M100 51 V140 M70 70 H130 M70 70 L40 64 L45 26 M130 70 L160 64 L155 26 M100 140 L86 142 L80 190 L76 234 M100 140 L114 142 L120 190 L124 234'
export const HEAD = { cx: 100, cy: 36, r: 15 }
export const FISTS = [{ cx: 45, cy: 23, r: 5 }, { cx: 155, cy: 23, r: 5 }]

export const lerp = ([a, b]: [number, number], t: number): number => a + (b - a) * t
