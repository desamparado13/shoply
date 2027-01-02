import { useEffect, useState } from 'react'
import { mergeMessages, mergePage, pageSize, type History, type Message, type Nickname } from './chat'
import { supabase } from './supabase'

const fields = 'id,nickname,body,created_at'

function readMessages(userId: string, before?: number) {
  const query = supabase.from('chatbox_messages').select(fields).eq('user_id', userId)
    .order('id', { ascending: false }).limit(pageSize + 1)
  return before === undefined ? query : query.lt('id', before)
}

export function useChat(userId: string) {
  const [history, setHistory] = useState<History>({ messages: [], hasOlder: false })
  const [loaded, setLoaded] = useState(false)
  const [live, setLive] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderFailed, setOlderFailed] = useState(false)

  function receive(message: Message) {
    setHistory((current) => ({ ...current, messages: mergeMessages(current.messages, [message]) }))
  }

  useEffect(() => {
    let closed = false
    let subscribed = false
    let needsRefresh = true
    let request: AbortController | undefined

    async function refresh() {
      if (closed || document.hidden) return
      request?.abort()
      const controller = new AbortController()
      request = controller
      const { data, error } = await readMessages(userId).abortSignal(controller.signal).returns<Message[]>()
      if (controller.signal.aborted) return
      needsRefresh = Boolean(error)
      setLoadFailed(needsRefresh)
      if (error) return
      setHistory((current) => mergePage(current, data))
      setLoaded(true)
    }

    function networkChanged() {
      setLive(navigator.onLine && subscribed)
      if (navigator.onLine) void refresh()
    }

    // Load even if the socket is unavailable. Read again on every join to
    // pick up anything sent before subscription or while a device was asleep.
    const initial = window.setTimeout(refresh, 300)
    const channel = supabase.channel('chatbox-' + crypto.randomUUID())
      .on<Message & { user_id: string }>('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'chatbox_messages', filter: 'user_id=eq.' + userId,
      }, ({ new: message }) => {
        if (!closed && message.user_id === userId) receive(message)
      })
      .subscribe((status) => {
        if (closed) return
        subscribed = status === 'SUBSCRIBED'
        setLive(subscribed && navigator.onLine)
        if (!subscribed) return
        window.clearTimeout(initial)
        void refresh()
      })

    const fallback = window.setInterval(() => {
      if ((!subscribed || needsRefresh) && navigator.onLine) void refresh()
    }, 15000)
    window.addEventListener('online', networkChanged)
    window.addEventListener('offline', networkChanged)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      closed = true
      request?.abort()
      window.clearTimeout(initial)
      window.clearInterval(fallback)
      window.removeEventListener('online', networkChanged)
      window.removeEventListener('offline', networkChanged)
      document.removeEventListener('visibilitychange', refresh)
      void supabase.removeChannel(channel)
    }
  }, [userId])

  async function loadOlder() {
    if (loadingOlder || !history.hasOlder) return
    const before = history.messages[0].id
    setLoadingOlder(true)
    const { data, error } = await readMessages(userId, before).returns<Message[]>()
    setLoadingOlder(false)
    setOlderFailed(Boolean(error))
    if (!error) setHistory((current) => mergePage(current, data, before))
  }

  async function send(nickname: Nickname, body: string) {
    const { data, error } = await supabase.from('chatbox_messages')
      .insert({ user_id: userId, nickname, body }).select(fields).single<Message>()
    if (error) throw error
    receive(data)
  }

  return { ...history, loaded, live, loadFailed, loadingOlder, olderFailed, loadOlder, send }
}
