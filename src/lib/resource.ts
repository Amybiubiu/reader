import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'

export function useResource<T>(path: string | null) {
  const [value, setValue] = useState<T>()
  const [loading, setLoading] = useState(!!path)
  const [error, setError] = useState<unknown>(null)
  const current = useRef<AbortController | null>(null)
  const reload = useCallback(async () => {
    if (!path) return
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    setLoading(true)
    setError(null)
    try {
      const result = await api<T>(path, { signal: controller.signal })
      if (!controller.signal.aborted) setValue(result)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [path])
  useEffect(() => {
    setValue(undefined)
    setLoading(!!path)
    setError(null)
    void reload()
    return () => current.current?.abort()
  }, [path, reload])
  return { value, setValue, loading, error, reload }
}
