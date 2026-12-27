type Page = { top: number; height: number; viewport: number; characters: number }
type Report = { portion: number; timeSpent: number; timestamp: number }

// Unlike a resume checkpoint, this measures the furthest visible content in one visit.
export function createViewPortionTracker(report: (sample: Report) => void) {
  let page: Page | undefined
  let offset = 0
  let started: number | undefined
  let elapsed = 0
  let maximum = 0
  let last: Report | undefined
  let timer: ReturnType<typeof setInterval> | undefined

  function stopTimer() {
    if (timer === undefined) return
    clearInterval(timer)
    timer = undefined
  }

  function sample(leaving = false) {
    if (started === undefined || !page) return
    const seconds = (elapsed + performance.now() - started) / 1000
    const short = page.height <= page.viewport
    const portion = short
      ? seconds / Math.max(3, Math.min(10, page.characters / 8))
      : (offset + page.viewport - page.top) / page.height
    maximum = Math.min(1, Math.max(maximum, portion))
    if (!short || maximum === 1 || leaving) stopTimer()
    else if (timer === undefined) timer = setInterval(() => sample(), 1000)

    // A fast scroll may pass several thresholds in one frame. Send only the highest.
    const step = short ? 3 : 1
    const milestone = Math.floor(maximum * 10 / step) * step
    if (!leaving && milestone <= (last?.portion ?? 0) * 10) return
    const next = { portion: Number(maximum.toFixed(2)), timeSpent: Math.max(0.1, Number(seconds.toFixed(1))), timestamp: Date.now() }
    if (last && last.portion === next.portion && last.timeSpent === next.timeSpent) return
    last = next
    report(next)
  }

  return {
    layout(next: Page | undefined, y: number) {
      page = next
      offset = y
      if (!page) stopTimer()
      else sample()
    },
    scroll(y: number) {
      offset = y
      if (page && page.height > page.viewport) sample()
    },
    external(portion: number) {
      if (started === undefined || !Number.isFinite(portion) || portion <= maximum) return
      maximum = Math.min(1, portion)
      sample()
    },
    resume() {
      if (started !== undefined) return
      started = performance.now()
      sample()
    },
    pause() {
      if (started === undefined) return
      sample(true)
      elapsed += performance.now() - started
      started = undefined
      stopTimer()
    },
  }
}
