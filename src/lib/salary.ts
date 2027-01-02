// All amounts are integer centavos. The usual amount is only a hint when paying.
export type Recipient = {
  id: string
  name: string
  usualAmount: number | null
  monthlyMax?: number | null
}

type Payment = {
  recipientId: string
  name: string
  amount: number
  round: number
}

export type Salary = {
  month: string
  round: number
  recipients: Recipient[]
  payments: Payment[]
}

// A null name marks the end of a paid batch. Entries are never moved or rewritten.
export type ExpenseEvent = {
  name: string | null
  amount: number
  round: number
  month: string
  createdAt: string
  expenseDate?: string | null
  startsTurn?: boolean
}

export const expenseRecipient: Recipient = { id: 'expenses', name: 'Expenses', usualAmount: null }

export function expenseBatches(events: ExpenseEvent[]) {
  const history: { entries: ExpenseEvent[]; receipt: ExpenseEvent }[] = []
  let pending: ExpenseEvent[] = []
  let total = 0
  for (const event of events) {
    if (event.name === null) {
      history.push({ entries: pending, receipt: event })
      pending = []
      total = 0
    } else {
      pending.push(event)
      total += event.amount
    }
  }
  return { pending, total, history: history.reverse(), startsTurn: pending.some((item) => item.startsTurn) }
}

export function salaryMonth(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function startSalary(month: string, recipients: Recipient[] = [
  { id: 'owner-1', name: 'Owner 1', usualAmount: 500000, monthlyMax: 2_500_000 },
  { id: 'owner-2', name: 'Owner 2', usualAmount: 200000, monthlyMax: 1_200_000 },
  { id: 'pot', name: 'Pot', usualAmount: 500000 },
  { ...expenseRecipient },
]): Salary {
  return { month, round: 1, recipients, payments: [] }
}

export function salaryForMonth(salary: Salary, month: string) {
  return salary.month === month ? salary : startSalary(month, salary.recipients)
}

// Older rosters could put new recipients after Expenses or remove it altogether.
export function withExpensesLast(salary: Salary): Salary {
  const recipients = salary.recipients.filter(({ id }) => id !== expenseRecipient.id)
  return advanceIfComplete({ ...salary, recipients: [...recipients, expenseRecipient] })
}

export function parseAmount(input: string) {
  const match = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?(k)?$/i.exec(input.trim())
  if (!match) return null
  const [, whole, fraction = '', thousands] = match
  const cents = Number(whole.replaceAll(',', '') + fraction.padEnd(2, '0')) * (thousands ? 1000 : 1)
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 999_999_999_999 ? cents : null
}

export function currentRound(salary: Salary, expensesFirst = false) {
  const { rows, total } = monthlyTotals(salary)
  const remaining = new Map<string, number>()
  const eligible = new Set<string>()
  for (const row of rows) {
    if (row.removed) continue
    if (row.monthlyMax != null) {
      remaining.set(row.id, Math.max(0, row.monthlyMax - row.amount))
    }
    if (remaining.get(row.id) !== 0) eligible.add(row.id)
  }
  const paid = new Map<string, number>()
  for (const payment of salary.payments) {
    if (payment.round === salary.round && eligible.has(payment.recipientId)) {
      paid.set(payment.recipientId, payment.amount)
    }
  }
  const next = expensesFirst
    ? salary.recipients.find(({ id }) => id === expenseRecipient.id)
    : salary.recipients.find(({ id }) => eligible.has(id) && !paid.has(id))
  // Expenses closes the round, so the first eligible person can go again.
  const upcoming = next && salary.recipients.find(({ id }) =>
    id !== next.id && eligible.has(id) && (next.id === expenseRecipient.id || !paid.has(id)),
  )
  return { paid, next, upcoming, remaining, eligibleCount: eligible.size, rows, total }
}

function advanceIfComplete(salary: Salary) {
  const { eligibleCount, next } = currentRound(salary)
  if (!eligibleCount || next) return salary
  return { ...salary, round: salary.round + 1 }
}

export function saveRecipient(salary: Salary, recipient: Recipient) {
  if (recipient.id === expenseRecipient.id || recipient.name.trim().toLowerCase() === 'expenses') {
    throw new Error('Expenses is reserved for the expense list.')
  }
  if (recipient.monthlyMax != null && (!Number.isSafeInteger(recipient.monthlyMax) || recipient.monthlyMax <= 0)) {
    throw new Error('Enter a positive monthly maximum or leave it blank.')
  }
  const recipients = salary.recipients.some(({ id }) => id === recipient.id)
    ? salary.recipients.map((item) => item.id === recipient.id ? recipient : item)
    : [...salary.recipients, recipient]
  if (recipients.some(({ id }) => id === expenseRecipient.id)) return withExpensesLast({ ...salary, recipients })
  // Lowering a limit can finish a round even without recording another payment.
  return advanceIfComplete({ ...salary, recipients })
}

export function recordPayment(salary: Salary, recipientId: string, amount: number) {
  if (recipientId === expenseRecipient.id) throw new Error('Select “Pay now” to close the expense list.')
  const { next, remaining } = currentRound(salary)
  if (!next || next.id !== recipientId) throw new Error('Select the next recipient to pay.')
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Enter a positive amount.')
  const available = remaining.get(recipientId)
  if (available != null && amount > available) {
    throw new Error('This payment would exceed the monthly maximum.')
  }
  return advanceIfComplete({
    ...salary,
    payments: [...salary.payments, { recipientId, name: next.name, amount, round: salary.round }],
  })
}

export function closeExpenseRound(salary: Salary, events: ExpenseEvent[]) {
  const { total, startsTurn } = expenseBatches(events)
  if (currentRound(salary, startsTurn).next?.id !== expenseRecipient.id) {
    throw new Error('Pay the remaining recipients first.')
  }
  const payment = { recipientId: expenseRecipient.id, name: expenseRecipient.name, amount: total, round: salary.round }
  return {
    ...salary,
    round: salary.round + 1,
    payments: total ? [...salary.payments, payment] : salary.payments,
  }
}

export function removeRecipient(salary: Salary, id: string) {
  if (id === expenseRecipient.id) throw new Error('The expense list cannot be removed.')
  const removed = salary.recipients.find((recipient) => recipient.id === id)
  if (!removed) return salary
  return advanceIfComplete({
    ...salary,
    recipients: salary.recipients.filter((recipient) => recipient.id !== id),
    payments: salary.payments.map((payment) =>
      payment.recipientId === id ? { ...payment, name: removed.name } : payment,
    ),
  })
}

export function monthlyTotals(salary: Salary) {
  const rows = new Map(salary.recipients.map(({ id, name, monthlyMax }) => [
    id, { id, name, monthlyMax, amount: 0, count: 0, removed: false },
  ]))
  let total = 0
  for (const { recipientId, name, amount } of salary.payments) {
    // Removing a person from the rotation must not erase money already paid.
    const row = rows.get(recipientId) ?? { id: recipientId, name, monthlyMax: null, amount: 0, count: 0, removed: true }
    row.amount += amount
    row.count++
    rows.set(recipientId, row)
    total += amount
  }
  return { rows: [...rows.values()], total }
}
