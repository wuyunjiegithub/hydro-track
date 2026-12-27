import { useEffect, useState } from 'react'

/** React state hook backed by window.localStorage with safe fallback. */
export function usePersistedState<T>(
  key: string,
  defaultValue: T,
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [state, setState] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key)
      if (raw !== null) {
        return JSON.parse(raw) as T
      }
    } catch {
      // ignore corrupted storage
    }
    return defaultValue
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(state))
    } catch {
      // ignore quota/private-mode errors
    }
  }, [key, state])

  return [state, setState]
}
