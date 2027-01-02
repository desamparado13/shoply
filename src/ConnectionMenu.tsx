import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { ChevronDown, LogOut } from 'lucide-react'
import { supabase } from './lib/supabase'

function useConnection(userId: string) {
  const [status, setStatus] = useState(navigator.onLine ? 'Checking' : 'Offline')
  const request = useRef<AbortController | null>(null)

  // A cached sign-in can outlast network access. Verify access without fetching product data.
  const check = useCallback(async () => {
    request.current?.abort()
    if (!navigator.onLine || document.hidden) return

    const controller = new AbortController()
    request.current = controller
    const { error } = await supabase
      .from('products')
      .select('id', { head: true })
      .eq('user_id', userId)
      .limit(1)
      .abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
    if (!controller.signal.aborted) setStatus(error ? 'Disconnected' : 'Connected')
  }, [userId])

  useEffect(() => {
    function offline() {
      request.current?.abort()
      setStatus('Offline')
    }
    const initialCheck = window.setTimeout(check, 0)
    const timer = window.setInterval(check, 60000)
    window.addEventListener('online', check)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', check)
    return () => {
      request.current?.abort()
      window.clearTimeout(initialCheck)
      window.clearInterval(timer)
      window.removeEventListener('online', check)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', check)
    }
  }, [check])
  return { status, check }
}

export default function ConnectionMenu({ user }: { user: User }) {
  const { status, check } = useConnection(user.id)
  const [open, setOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [error, setError] = useState('')
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const identity = user.email || user.phone || user.id

  useEffect(() => {
    if (!open) return
    function closeOutside(event: Event) {
      if (!menu.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  async function logout() {
    if (!window.confirm('Sign out of Shoply?')) return
    setLoggingOut(true)
    setError('')
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
    } catch {
      setError('Couldn’t log out. Check your connection and try again.')
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <div className="connection-menu" ref={menu} data-status={status}>
      <button
        ref={trigger}
        type="button"
        className="connection-toggle"
        aria-expanded={open}
        aria-controls="connection-panel"
        aria-description={status}
        title={status}
        onClick={() => {
          if (!open) void check()
          setOpen(!open)
        }}
      >
        <span className="connection-light" aria-hidden="true" />
        Connection
        <ChevronDown size={16} />
      </button>
      <div id="connection-panel" className="connection-panel" hidden={!open}>
        <span className="connection-status" role="status">
          <span className="connection-light" aria-hidden="true" />
          {status}
        </span>
        <span className="connection-label">Signed in as</span>
        <strong>{identity}</strong>
        <button type="button" className="connection-logout" disabled={loggingOut} onClick={logout}>
          <LogOut size={16} />
          {loggingOut ? 'Logging out…' : 'Logout'}
        </button>
        {error && <p className="danger" role="alert">{error}</p>}
      </div>
    </div>
  )
}
