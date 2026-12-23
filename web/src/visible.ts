/** Calls `frame` every animation frame while `el` is on screen, and not at all otherwise. */
export function whileVisible(el: Element, frame: (now: number, dt: number) => void): void {
  let id = 0
  let last = 0
  const tick = (now: number): void => {
    // After a pause, one ordinary step rather than a jump.
    frame(now, last === 0 ? 16 : Math.min(100, now - last))
    last = now
    id = requestAnimationFrame(tick)
  }
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(id)
    last = 0
    if (e!.isIntersecting) id = requestAnimationFrame(tick)
  }).observe(el)
}
