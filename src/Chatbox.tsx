import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeftRight, MessageCircle, MessagesSquare, Send, X } from 'lucide-react'
import { nicknames, type Nickname } from './lib/chat'
import { useChat } from './lib/useChat'
import './Chatbox.css'

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

export default function Chatbox({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button className="nav-chatbox" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <MessageCircle size={17} />
        Chatbox
      </button>
      {open && createPortal(
        <ChatPanel userId={userId} onClose={() => setOpen(false)} />,
        document.body,
      )}
    </>
  )
}

function Avatar({ name }: { name: Nickname }) {
  return <span className="chat-avatar" data-name={name} aria-hidden="true">{name === 'Person 3' ? 'P3' : name[0]}</span>
}

function ChatPanel({ userId, onClose }: { userId: string; onClose: () => void }) {
  const [nickname, setNickname] = useState<Nickname | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  return (
    <dialog ref={dialog} className="chat-panel" aria-labelledby="chat-title"
      onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header className="chat-header">
        {nickname ? <Avatar name={nickname} /> : <MessageCircle size={22} />}
        <div>
          <h2 id="chat-title">Chatbox</h2>
          {nickname && <span>Chatting as <strong>{nickname}</strong></span>}
        </div>
        {nickname && (
          <button type="button" className="chat-switch" aria-label="Switch nickname" onClick={() => setNickname(null)}>
            <ArrowLeftRight size={15} /> Switch
          </button>
        )}
        <button type="button" className="chat-close" aria-label="Close chat" onClick={onClose}><X size={20} /></button>
      </header>
      {nickname ? (
        <Conversation userId={userId} nickname={nickname} />
      ) : (
        <div className="chat-picker">
          <h3>Choose your nickname</h3>
          <p>This name will appear on your messages.</p>
          <div className="chat-choices">
            {nicknames.map((name) => (
              <button key={name} type="button" onClick={() => setNickname(name)}>
                <Avatar name={name} />
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
    </dialog>
  )
}

function Conversation({ userId, nickname }: { userId: string; nickname: Nickname }) {
  const { messages, loaded, loadFailed, live, hasOlder, loadingOlder, olderFailed, loadOlder, send } = useChat(userId)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendFailed, setSendFailed] = useState(false)
  const history = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const atBottom = useRef(true)
  const previousTop = useRef<{ id: number; height: number; top: number } | null>(null)
  const today = date.format(new Date())

  useLayoutEffect(() => {
    const list = history.current!
    const anchor = previousTop.current
    if (anchor && messages[0]?.id < anchor.id) {
      list.scrollTop = anchor.top + list.scrollHeight - anchor.height
      previousTop.current = null
    } else if (atBottom.current) {
      list.scrollTop = list.scrollHeight
    }
  }, [messages])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || sending) return
    setSending(true)
    setSendFailed(false)
    atBottom.current = true
    input.current?.focus()
    try {
      await send(nickname, body)
      setDraft('')
    } catch {
      setSendFailed(true)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="chat-conversation">
      {loadFailed ? (
        <div role="alert" className="chat-notice">Couldn’t update the chat. Retrying…</div>
      ) : loaded && !live && (
        <div role="status" className="chat-notice">Reconnecting to live chat…</div>
      )}
      <div ref={history} className="chat-history" role="log" aria-label="Messages"
        onScroll={({ currentTarget: list }) => {
          atBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48
        }}>
        {hasOlder && (
          <button className="chat-older" type="button" disabled={loadingOlder} onClick={() => {
            const list = history.current!
            previousTop.current = { id: messages[0].id, height: list.scrollHeight, top: list.scrollTop }
            void loadOlder()
          }}>
            {loadingOlder ? 'Loading…' : olderFailed ? 'Retry loading older messages' : 'Load older messages'}
          </button>
        )}
        {!loaded && !loadFailed && <div className="chat-empty">Loading messages…</div>}
        {loaded && !messages.length && (
          <div className="chat-empty">
            <MessagesSquare size={32} strokeWidth={1.6} />
            <strong>Start the conversation</strong>
            <span>Everyone using this Shoply account can see your messages.</span>
          </div>
        )}
        {messages.map(({ id, nickname: author, created_at, body }, index) => {
          const sent = new Date(created_at)
          const day = date.format(sent)
          const newDay = index === 0 || day !== date.format(new Date(messages[index - 1].created_at))
          return (
            <div key={id}>
              {newDay && <div className="chat-day">{day === today ? 'Today' : day}</div>}
              <div className="chat-message" data-mine={author === nickname}>
                <div className="chat-byline">
                  <strong data-name={author}>{author}</strong>
                  <time dateTime={created_at}>{time.format(sent)}</time>
                </div>
                <p dir="auto">{body}</p>
              </div>
            </div>
          )
        })}
      </div>
      {sendFailed && <div role="alert" className="chat-notice">Couldn’t confirm delivery. Check the chat before retrying.</div>}
      <form className="chat-composer" onSubmit={submit}>
        <textarea ref={input} rows={1} maxLength={2000} value={draft} readOnly={sending} aria-label="Message"
          placeholder="Write a message…" onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }} />
        <button type="submit" disabled={sending || !draft.trim()} aria-label="Send message"><Send size={18} /></button>
      </form>
    </div>
  )
}
