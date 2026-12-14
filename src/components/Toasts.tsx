import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { useStore } from '../lib/store'

export function Toasts() {
  const toast = useStore((s) => s.toast)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!toast) return
    setVisible(true)
    const t = setTimeout(() => setVisible(false), toast.tone === 'error' ? 6000 : 2800)
    return () => clearTimeout(t)
  }, [toast])
  if (!toast || !visible) return null
  return (
    <div role="status" className={clsx('fixed bottom-5 left-1/2 -translate-x-1/2 z-[1100] px-4 py-2.5 rounded-lg shadow-lg text-[13.5px] font-semibold fade-in', toast.tone === 'error' ? 'bg-red text-white' : 'bg-ink text-white')}>
      {toast.text}
    </div>
  )
}
