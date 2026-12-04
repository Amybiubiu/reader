let revision = 0
const listeners = new Set<() => void>()

export function getReadingResetRevision() {
  return revision
}

export function subscribeToReadingReset(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notifyReadingReset() {
  revision++
  listeners.forEach((listener) => listener())
}
