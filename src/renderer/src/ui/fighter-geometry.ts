import type { FighterPart, MuscleGroup } from '@readyup/session'

/** The fighter's shape in a 200×244 box, shared by the SVG on screen and the canvas on share cards. */
export interface Muscle { part: FighterPart; group: MuscleGroup; cx: number; cy: number; rx: number; ry: number; rot: number }

/** Each part at full size; it is drawn at `size` × these radii (0 while locked). Pairs are mirrored left/right. */
const half: Array<Omit<Muscle, 'group'>> = [
  { part: 'biceps', cx: 55, cy: 60, rx: 17, ry: 12, rot: -8 },
  { part: 'forearms', cx: 42, cy: 44, rx: 7, ry: 14, rot: 6 },
  { part: 'delts', cx: 70, cy: 67, rx: 11, ry: 9, rot: 0 },
  { part: 'pecs', cx: 87, cy: 84, rx: 14, ry: 10, rot: 0 },
  { part: 'traps', cx: 88, cy: 58, rx: 10, ry: 5, rot: 25 },
  { part: 'abs_upper', cx: 93, cy: 102, rx: 5.5, ry: 6, rot: 0 },
  { part: 'abs_middle', cx: 93, cy: 116, rx: 5.5, ry: 6, rot: 0 },
  { part: 'abs_lower', cx: 93, cy: 130, rx: 5.5, ry: 6, rot: 0 },
  { part: 'obliques', cx: 83, cy: 118, rx: 5, ry: 14, rot: -8 },
  { part: 'quads', cx: 83, cy: 165, rx: 12, ry: 24, rot: 6 },
  { part: 'teardrops', cx: 89, cy: 183, rx: 6, ry: 8, rot: 0 },
  { part: 'calves', cx: 77, cy: 210, rx: 8, ry: 13, rot: 3 }
]

const GROUP: Record<FighterPart, MuscleGroup> = {
  biceps: 'arms', forearms: 'arms', delts: 'arms', pecs: 'chest', traps: 'chest',
  abs_upper: 'core', abs_middle: 'core', abs_lower: 'core', obliques: 'core', quads: 'legs', teardrops: 'legs', calves: 'legs'
}

export const MUSCLES: Muscle[] = half.flatMap((m) => [
  { ...m, group: GROUP[m.part] },
  { ...m, group: GROUP[m.part], cx: 200 - m.cx, rot: -m.rot }
])

export const BONES = 'M100 51 V140 M70 70 H130 M70 70 L40 64 L45 26 M130 70 L160 64 L155 26 M100 140 L86 142 L80 190 L76 234 M100 140 L114 142 L120 190 L124 234'
export const HEAD = { cx: 100, cy: 36, r: 15 }
export const FISTS = [{ cx: 45, cy: 23, r: 5 }, { cx: 155, cy: 23, r: 5 }]
