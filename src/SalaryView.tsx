import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight, CalendarDays, Check, CircleCheck, Clock3, HardDrive, LoaderCircle,
  Moon, Pencil, PiggyBank, Plus, ReceiptText, RotateCcw, Sun, Trash2, UserRound, X,
} from 'lucide-react'
import {
  currentRound, monthlyTotals, parseAmount, recordPayment, removeRecipient, salaryForMonth,
  salaryMonth, startSalary, type Recipient, type Salary,
} from './lib/salary'
import { loadSalary, SalaryConflict, saveSalary, type SalaryRecord } from './lib/salaryStore'
import './SalaryView.css'

type Action =
  | { type: 'add' | 'reset' }
  | { type: 'pay' | 'edit' | 'delete'; recipient: Recipient }

type SalaryProps = {
  userId?: string
  theme: 'light' | 'dark'
  onToggleTheme: () => void
}

const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })
const wholePesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })

function money(cents: number) {
  return (cents % 100 ? pesos : wholePesos).format(cents / 100)
}

function monthLabel(month: string) {
  return new Date(`${month}-01T00:00:00`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
}

export default function SalaryView({ userId, theme, onToggleTheme }: SalaryProps) {
  const [record, setRecord] = useState<SalaryRecord | null>(null)
  const [month, setMonth] = useState(() => salaryMonth())
  const [action, setAction] = useState<Action | null>(null)
  const [notice, setNotice] = useState('')
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [receipt, setReceipt] = useState('')
  const queue = useRef<HTMLOListElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    loadSalary(userId, controller.signal).then(
      (result) => { if (!controller.signal.aborted) setRecord(result) },
      (error) => { if (!controller.signal.aborted) setLoadError(error.message) },
    )
    return () => controller.abort()
  }, [userId, reload])

  useEffect(() => {
    function checkMonth() {
      const now = salaryMonth()
      if (month !== now) {
        setAction(null)
        setMonth(now)
      }
    }
    const interval = window.setInterval(checkMonth, 30000)
    window.addEventListener('focus', checkMonth)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', checkMonth)
    }
  }, [month])

  useEffect(() => {
    if (!receipt) return
    const next = queue.current?.querySelector<HTMLButtonElement>('button.salary-card-body')
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: 'nearest' })
    const timer = window.setTimeout(() => setReceipt(''), 3200)
    return () => window.clearTimeout(timer)
  }, [receipt])

  function openAction(next: Action) {
    setNotice('')
    setReceipt('')
    setAction(next)
  }

  async function save(state: Salary, message?: string) {
    if (!record) return
    if (state.month !== salaryMonth()) {
      setMonth(salaryMonth())
      setNotice('A new month has started. Please review the new round.')
      setAction(null)
      return
    }
    try {
      setRecord(await saveSalary(userId, record, state))
      setReceipt(message ?? '')
    } catch (error) {
      if (!(error instanceof SalaryConflict)) throw error
      setNotice(error.message)
      setRecord(null)
      setReload((n) => n + 1)
    }
    setAction(null)
  }

  if (loadError) {
    return (
      <div role="alert">
        <p>Couldn’t load Salary. {loadError}</p>
        <button className="ghost-button" type="button" onClick={() => { setLoadError(''); setReload((n) => n + 1) }}>
          Try again
        </button>
      </div>
    )
  }
  if (!record) return <p role="status">Loading Salary…</p>

  const salary = salaryForMonth(record.state, month)
  const { recipients, round } = salary
  const { paid, next } = currentRound(salary)
  const { rows, total } = monthlyTotals(salary)

  return (
    <div className="salary-page">
      <header className="salary-header">
        <h1>Salary</h1>
        <div className="salary-actions">
          <button className="ghost-button" type="button" onClick={() => openAction({ type: 'reset' })}>
            <RotateCcw size={16} /> Reset
          </button>
          <button className="primary-button" type="button" onClick={() => openAction({ type: 'add' })}>
            <Plus size={18} /> Add recipient
          </button>
        </div>
        <button className="icon-button" type="button" aria-label="Toggle theme" onClick={onToggleTheme}>
          {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
        </button>
      </header>

      {notice && <p role="alert" className="salary-notice">{notice}</p>}
      <section aria-labelledby="intervals-heading">
        <div className="salary-heading">
          <h2 id="intervals-heading">Payment intervals</h2>
          <span className="salary-round">Round {round}</span>
          {recipients.length > 0 && <span className="salary-progress">{paid.size} of {recipients.length} paid</span>}
        </div>
        <ol className="salary-queue" ref={queue}>
          {recipients.map((recipient, index) => {
            const { id, name, usualAmount } = recipient
            const active = next?.id === id
            const amount = paid.get(id)
            const status = active ? 'next' : amount ? 'paid' : 'waiting'
            const CardBody = active ? 'button' : 'div'
            return (
              <li key={id} className={`salary-card is-${status}`} aria-current={active ? 'step' : undefined}>
                <CardBody
                  className="salary-card-body"
                  type={active ? 'button' : undefined}
                  aria-label={active ? `Record payment for ${name}, next to pay` : undefined}
                  onClick={active ? () => openAction({ type: 'pay', recipient }) : undefined}
                >
                  <span className="salary-step">{amount ? <Check size={18} /> : index + 1}</span>
                  <span className="salary-recipient">{name}</span>
                  <span className="salary-amount">{usualAmount ? money(usualAmount) : 'Variable'}</span>
                  {active ? (
                    <span className="salary-pay" key={round}>
                      <span className="salary-light" /> Next to pay <ArrowRight size={16} />
                    </span>
                  ) : (
                    <span className="salary-status">
                      {amount
                        ? <><span className="salary-light" /> Paid {money(amount)}</>
                        : <><Clock3 size={15} /> Waiting</>}
                    </span>
                  )}
                </CardBody>
                <button
                  className="salary-icon"
                  type="button"
                  aria-label={`Edit ${name}`}
                  title={`Edit ${name}`}
                  onClick={() => openAction({ type: 'edit', recipient })}
                >
                  <Pencil size={16} />
                </button>
              </li>
            )
          })}
        </ol>
        {!recipients.length && <p className="salary-empty">Add a recipient to start the first payment round.</p>}
      </section>

      <section aria-labelledby="totals-heading">
        <div className="salary-heading">
          <h2 id="totals-heading">Monthly totals</h2>
          <span className="salary-date"><CalendarDays size={16} /> {monthLabel(month)}</span>
        </div>
        <div className="salary-totals">
          {rows.map(({ id, name, amount, count, removed }) => {
            const Icon = /^pot$/i.test(name) ? PiggyBank : /^expenses$/i.test(name) ? ReceiptText : UserRound
            return (
              <div className="salary-row" key={id}>
                <span className="salary-name">
                  <Icon size={17} />
                  <span>{name}{removed && <small> (removed)</small>}</span>
                </span>
                <span className="salary-count">{count} {count === 1 ? 'payment' : 'payments'}</span>
                <strong>{money(amount)}</strong>
              </div>
            )
          })}
          <div className="salary-row salary-total">
            <span>Total paid</span>
            <strong>{money(total)}</strong>
          </div>
        </div>
        {record.storage === 'device' && (
          <p className="salary-storage">
            <HardDrive size={14} />
            {userId ? 'Saved on this device only. Account sync needs supabase/fix-salary.sql.' : 'Saved in this browser only while signed out.'}
          </p>
        )}
      </section>
      {action && (
        <SalaryDialog
          key={action.type}
          action={action}
          salary={salary}
          onClose={() => setAction(null)}
          onDelete={(recipient) => setAction({ type: 'delete', recipient })}
          onSave={save}
        />
      )}
      {receipt && <div className="salary-receipt" role="status"><CircleCheck size={20} /> {receipt}</div>}
    </div>
  )
}

function SalaryDialog({ action, salary, onClose, onDelete, onSave }: {
  action: Action
  salary: Salary
  onClose: () => void
  onDelete: (recipient: Recipient) => void
  onSave: (state: Salary, message?: string) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const recipient = 'recipient' in action ? action.recipient : undefined
  const isForm = action.type === 'add' || action.type === 'edit'
  const confirm = action.type === 'delete' || action.type === 'reset'
  const [title, submitLabel] = {
    add: ['Add recipient', 'Add recipient'],
    edit: ['Edit recipient', 'Save changes'],
    pay: [`Pay ${recipient?.name}`, 'Record payment'],
    delete: [`Delete ${recipient?.name}?`, 'Delete recipient'],
    reset: ['Reset salary?', 'Reset salary'],
  }[action.type]

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector('input')?.focus()
    return () => element.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const data = new FormData(event.currentTarget)
    const input = String(data.get('amount') ?? '').trim()
    const amount = parseAmount(input)
    if (!amount && (action.type === 'pay' || input)) {
      setError('Enter a positive amount with up to two decimal places.')
      return
    }

    setSaving(true)
    setError('')
    try {
      if (action.type === 'pay' && amount) {
        const updated = recordPayment(salary, action.recipient.id, amount)
        const { next } = currentRound(updated)
        await onSave(updated, `${money(amount)} paid to ${action.recipient.name}. ${next?.name} is next.`)
      } else if (action.type === 'reset') {
        await onSave(startSalary(salary.month, salary.recipients))
      } else if (action.type === 'delete') {
        await onSave(removeRecipient(salary, action.recipient.id))
      } else {
        const name = String(data.get('name') ?? '').trim()
        if (!name) {
          setError('Enter a recipient name.')
          return
        }
        const recipients = recipient
          ? salary.recipients.map((item) => item.id === recipient.id ? { ...item, name, usualAmount: amount } : item)
          : [...salary.recipients, { id: crypto.randomUUID(), name, usualAmount: amount }]
        await onSave({ ...salary, recipients })
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Couldn’t save changes. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="salary-dialog-title"
      className="salary-dialog"
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}
    >
      <form onSubmit={submit}>
        <div className="salary-heading">
          <h2 id="salary-dialog-title">{title}</h2>
          <button type="button" className="salary-icon" aria-label="Close" disabled={saving} onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        {isForm && (
          <label>
            Name
            <input name="name" required maxLength={60} defaultValue={recipient?.name} placeholder="Recipient name" />
          </label>
        )}
        {!confirm && (
          <label>
            {isForm ? 'Usual amount (optional)' : 'Payment amount'}
            <span className="salary-input">
              <span aria-hidden="true">₱</span>
              <input
                name="amount"
                inputMode="decimal"
                autoComplete="off"
                required={!isForm}
                defaultValue={isForm && recipient?.usualAmount ? recipient.usualAmount / 100 : ''}
                placeholder={isForm ? 'Variable' : '0.00'}
              />
            </span>
          </label>
        )}
        {action.type === 'pay' && recipient?.usualAmount && (
          <p className="salary-hint">Usual amount {money(recipient.usualAmount)}</p>
        )}
        {action.type === 'delete' && (
          <p>This removes {recipient?.name} from the rotation. Payments already made will stay in this month’s totals.</p>
        )}
        {action.type === 'reset' && (
          <p>This clears all payments for {monthLabel(salary.month)} and restarts round 1. Names and usual amounts will stay.</p>
        )}
        {error && <p className="danger" role="alert">{error}</p>}
        <div className="salary-actions">
          {action.type === 'edit' && (
            <button type="button" className="salary-delete" disabled={saving} onClick={() => onDelete(action.recipient)}>
              <Trash2 size={16} /> Delete
            </button>
          )}
          <button type="button" className="ghost-button" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className={`primary-button${confirm ? ' is-destructive' : ''}`} disabled={saving}>
            {saving && <LoaderCircle className="spin-icon" size={16} />} {submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  )
}
