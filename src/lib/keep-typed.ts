import { startTransition } from 'react'

/**
 * React resets a form after its action runs, even when the server said "check the form".
 * Submitting this way keeps what the person typed on screen.
 */
export const keepTyped = (action: (f: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault()
  const f = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter)
  startTransition(() => action(f))
}
