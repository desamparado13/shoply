import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight, CalendarDays, Check, CircleCheck, Clock3, HardDrive, LoaderCircle, LockKeyhole,
  Moon, Pencil, PiggyBank, Plus, ReceiptText, RotateCcw, Sun, Trash2, UserRound, X,
} from 'lucide-react'
import {
  currentRound, expenseBatches, expenseRecipient, parseAmount, recordPayment, removeRecipient, salaryForMonth,
  salaryMonth, saveRecipient, startSalary, withExpensesLast, type ExpenseEvent, type Recipient, type Salary,
} from './lib/salary'
import { loadSalary, SalaryConflict, saveExpense, saveSalary, type ExpenseAction, type SalaryRecord } from './lib/salaryStore'
import './SalaryView.css'

type Action =
  | { type: 'add' | 'reset' }
  | { type: 'pay' | 'edit' | 'delete'; recipient: Recipient }

type ExpenseMode = 'view' | 'addExpense' | 'settle'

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
  const [action, setAction] = useState<Action | ExpenseMode | null>(null)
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
    const next = queue.current?.querySelector<HTMLButtonElement>('.is-next button.salary-card-body, .is-next button.salary-pay')
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: 'nearest' })
    const timer = window.setTimeout(() => setReceipt(''), 3200)
    return () => window.clearTimeout(timer)
  }, [receipt])

  function openAction(next: Action | ExpenseMode) {
    setNotice('')
    setReceipt('')
    setAction(next)
  }

  async function save(state: Salary, message?: string, expense?: ExpenseAction) {
    if (!record) return
    if (state.month !== salaryMonth()) {
      setMonth(salaryMonth())
      setNotice('A new month has started. Please review the new round.')
      setAction(null)
      return
    }
    try {
      const updated = expense
        ? await saveExpense(record, state, expense)
        : await saveSalary(userId, record, state)
      setRecord(updated)
      if (expense && 'name' in expense) {
        setAction('view')
        return
      }
      if (expense) {
        const { next } = currentRound(updated.state)
        message = `Expenses paid. ${next?.name ?? 'Expenses'} is now active.`
      }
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

  const salary = withExpensesLast(salaryForMonth(record.state, month))
  const { recipients, round } = salary
  const expenses = expenseBatches(record.events ?? [])
  const { paid, next, upcoming, remaining, eligibleCount, rows, total } = currentRound(salary, expenses.startsTurn)
  const expenseTurn = next?.id === expenseRecipient.id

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
          {recipients.length > 0 && (
            <span className="salary-progress">
              {eligibleCount ? `${paid.size} of ${eligibleCount} paid` : 'All recipients full'}
            </span>
          )}
        </div>
        <ol className="salary-queue" ref={queue}>
          {recipients.map((recipient, index) => {
            const { id, name, usualAmount, monthlyMax } = recipient
            const active = next?.id === id
            const upNext = upcoming?.id === id
            if (id === expenseRecipient.id) {
              return (
                <li key={id} className={`salary-card expense-card${active ? ' is-next' : ''}`} aria-current={active ? 'step' : undefined}>
                  <div className="salary-card-body">
                    <span className="salary-step"><ReceiptText size={17} /></span>
                    {upNext && <span className="salary-next-badge">Next</span>}
                    <span className="salary-recipient">Expenses</span>
                    {record.events ? (
                      <>
                        <span className="salary-amount">{money(expenses.total)}</span>
                        <button type="button" className="expense-view" onClick={() => openAction('view')}>
                          {expenses.pending.length} pending · View list
                        </button>
                        {active ? (
                          <button className="salary-pay" type="button" onClick={() => openAction('settle')}>
                            <LockKeyhole size={15} /> Pay now
                          </button>
                        ) : (
                          <button className="salary-status" type="button" onClick={() => openAction('addExpense')}>
                            <Plus size={16} /> Add expense
                          </button>
                        )}
                      </>
                    ) : (
                      <p className="salary-hint">
                        {userId ? 'Expenses need the Supabase expenses migration.' : 'Sign in to add, view and pay expenses.'}
                      </p>
                    )}
                  </div>
                  {record.events && active && (
                    <button className="salary-icon" type="button" aria-label="Add expense" title="Add expense" onClick={() => openAction('addExpense')}>
                      <Plus size={19} />
                    </button>
                  )}
                </li>
              )
            }
            const amount = paid.get(id)
            const available = remaining.get(id)
            const full = available === 0
            const status = full ? 'full' : active ? 'next' : amount ? 'paid' : upNext ? 'upcoming' : 'waiting'
            const CardBody = active ? 'button' : 'div'
            return (
              <li key={id} className={`salary-card is-${status}`} aria-current={active ? 'step' : undefined}>
                <CardBody
                  className="salary-card-body"
                  type={active ? 'button' : undefined}
                  aria-label={active ? `Record payment for ${name}` : undefined}
                  onClick={active ? () => openAction({ type: 'pay', recipient }) : undefined}
                >
                  <span className="salary-step">{full || amount ? <Check size={18} /> : index + 1}</span>
                  {upNext && status === 'paid' && <span className="salary-next-badge">Next</span>}
                  <span className="salary-recipient">{name}</span>
                  <span className="salary-amount">{usualAmount ? money(usualAmount) : 'Variable'}</span>
                  {monthlyMax != null && available != null && (
                    <span className="salary-limit">{money(available)} left of {money(monthlyMax)}</span>
                  )}
                  {full ? (
                    <span className="salary-status">FULL</span>
                  ) : active ? (
                    <span className="salary-pay" key={round}>
                      <span className="salary-light" /> Record payment
                    </span>
                  ) : status === 'upcoming' ? (
                    <span className="salary-status"><ArrowRight size={16} /> Next</span>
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
      {typeof action === 'string' && (
        <ExpenseDialog
          key={action}
          mode={action}
          expenses={expenses}
          canSettle={expenseTurn}
          onClose={() => setAction(null)}
          onOpen={openAction}
          onSave={(expense) => save(salary, undefined, expense)}
        />
      )}
      {action && typeof action !== 'string' && (
        <SalaryDialog
          key={action.type}
          action={action}
          salary={salary}
          available={next && remaining.get(next.id)}
          onClose={() => setAction(null)}
          onDelete={(recipient) => setAction({ type: 'delete', recipient })}
          onSave={save}
        />
      )}
      {receipt && <div className="salary-receipt" role="status"><CircleCheck size={20} /> {receipt}</div>}
    </div>
  )
}

const expenseDate = new Intl.DateTimeFormat('en-PH', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
})
const expenseDay = new Intl.DateTimeFormat('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

function ExpenseItems({ entries }: { entries: ExpenseEvent[] }) {
  if (!entries.length) return <p className="expense-empty">No expenses in this round.</p>
  return (
    <ul className="expense-items">
      {entries.map((entry, index) => (
        <li key={index}>
          <span>{entry.name}<small>{entry.expenseDate
            ? expenseDay.format(new Date(entry.expenseDate))
            : expenseDate.format(new Date(entry.createdAt))}</small></span>
          <strong>{money(entry.amount)}</strong>
        </li>
      ))}
    </ul>
  )
}

function ExpenseDialog({ mode, expenses, canSettle, onClose, onOpen, onSave }: {
  mode: ExpenseMode
  expenses: ReturnType<typeof expenseBatches>
  canSettle: boolean
  onClose: () => void
  onOpen: (mode: ExpenseMode) => void
  onSave: (action: ExpenseAction) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const { total, pending, history } = expenses
  const adding = mode === 'addExpense'
  const settling = mode === 'settle'

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector('input')?.focus()
    return () => element.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || mode === 'view') return
    const form = event.currentTarget
    const data = new FormData(form)
    setError('')
    setSaving(true)
    try {
      if (adding) {
        const name = String(data.get('name') ?? '').trim()
        const amount = parseAmount(String(data.get('amount') ?? ''))
        if (!name || !amount) throw new Error('Enter an expense name and a positive amount.')
        await onSave({ name, amount })
      } else {
        const passcode = String(data.get('passcode') ?? '')
        if (!canSettle || !/^\d{4}$/.test(passcode)) throw new Error('Enter the four-digit passcode.')
        await onSave({ passcode })
      }
    } catch (error) {
      if (settling) form.reset()
      setError(error instanceof Error ? error.message : 'Couldn’t save this change. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="salary-dialog expense-dialog" aria-labelledby="expense-title"
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}>
      <form onSubmit={submit}>
        <div className="salary-heading">
          <h2 id="expense-title">{adding ? 'Add expense' : settling ? 'Mark expenses paid?' : 'Expenses'}</h2>
          <button className="salary-icon" type="button" aria-label="Close" onClick={onClose} disabled={saving}><X size={19} /></button>
        </div>
        {adding ? (
          <>
            <label>Expense name<input name="name" maxLength={120} required placeholder="e.g. Delivery fee" /></label>
            <label>Amount
              <span className="salary-input">
                <span aria-hidden="true">₱</span>
                <input name="amount" inputMode="decimal" required placeholder="0.00" autoComplete="off" />
              </span>
            </label>
            <p className="salary-hint">Once saved, an expense can’t be edited or removed.</p>
          </>
        ) : (
          <>
            <div className="expense-pending">
              <div><span>Pending expenses</span><strong>{money(total)}</strong></div>
              <ExpenseItems entries={pending} />
            </div>
            {settling ? (
              <>
                <p>Confirm to close this list and start the next round. You can still view all entries in history.</p>
                <label>Passcode
                  <input name="passcode" type="password" inputMode="numeric" autoComplete="off"
                    pattern="[0-9]{4}" maxLength={4} placeholder="4 digits" required />
                </label>
              </>
            ) : (
              <div className="expense-history">
                <h3>Paid history</h3>
                {!history.length && <p className="expense-empty">No paid rounds yet.</p>}
                {history.map(({ receipt, entries }) => (
                  <details key={receipt.createdAt}>
                    <summary>
                      {monthLabel(receipt.month)} · Round {receipt.round} · {money(receipt.amount)}
                    </summary>
                    <small>Paid {expenseDate.format(new Date(receipt.createdAt))}</small>
                    <ExpenseItems entries={entries} />
                  </details>
                ))}
              </div>
            )}
          </>
        )}
        {error && <p role="alert" className="danger">{error}</p>}
        <div className="salary-actions">
          {mode === 'view' ? (
            <>
              <button type="button" className={canSettle ? 'ghost-button' : 'primary-button'} onClick={() => onOpen('addExpense')}>
                <Plus size={16} /> Add expense
              </button>
              {canSettle && <button type="button" className="primary-button" onClick={() => onOpen('settle')}><LockKeyhole size={15} /> Pay now</button>}
            </>
          ) : (
            <>
              <button className="ghost-button" type="button" disabled={saving} onClick={onClose}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving}>
                {saving && <LoaderCircle className="spin-icon" size={16} />}
                {adding ? 'Save expense' : 'Confirm paid'}
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  )
}

function SalaryDialog({ action, salary, available, onClose, onDelete, onSave }: {
  action: Action
  salary: Salary
  available?: number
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
    const maxInput = String(data.get('monthlyMax') ?? '').trim()
    const monthlyMax = parseAmount(maxInput)
    if (maxInput && !monthlyMax) {
      setError('Enter a positive monthly maximum or leave it blank for no limit.')
      return
    }

    setSaving(true)
    setError('')
    try {
      if (action.type === 'pay' && amount) {
        const updated = recordPayment(salary, action.recipient.id, amount)
        const { next } = currentRound(updated)
        const message = next ? `${next.name} is now active.` : 'All recipients are full.'
        await onSave(updated, `${money(amount)} paid to ${action.recipient.name}. ${message}`)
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
        await onSave(saveRecipient(salary, {
          id: recipient?.id ?? crypto.randomUUID(), name, usualAmount: amount, monthlyMax,
        }))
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
        {action.type === 'pay' && available != null && (
          <p className="salary-hint"><strong>{money(available)}</strong> remaining this month</p>
        )}
        {isForm && (
          <label>
            Monthly maximum (optional)
            <span className="salary-input">
              <span aria-hidden="true">₱</span>
              <input
                name="monthlyMax"
                inputMode="decimal"
                autoComplete="off"
                defaultValue={recipient?.monthlyMax ? recipient.monthlyMax / 100 : ''}
                placeholder="No limit"
              />
            </span>
          </label>
        )}
        {action.type === 'delete' && (
          <p>This removes {recipient?.name} from the rotation. Payments already made will stay in this month’s totals.</p>
        )}
        {action.type === 'reset' && (
          <p>This clears payment totals for {monthLabel(salary.month)} and restarts round 1. Recipients, limits, unpaid expenses and expense history will stay.</p>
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
