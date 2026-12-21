/**
 * A hand correction saved by an older version of LevelUp. Kept only so old history still reads; nothing
 * can make a new one (cv, 2026-12-21: "self input not allowed").
 */
export interface Correction {
  t: number
  delta: 1 | -1
  /** Camera-counted total when the correction was made. */
  cameraCountAtTime: number
}

/** The count for the set in progress. Only the camera adds to it. */
export class RepTally {
  private camera = 0

  get cameraCounted(): number {
    return this.camera
  }

  /** Reps toward the target: the camera count, nothing else. */
  get total(): number {
    return this.camera
  }

  setCameraCounted(n: number): void {
    this.camera = n
  }

  reset(): void {
    this.camera = 0
  }
}
