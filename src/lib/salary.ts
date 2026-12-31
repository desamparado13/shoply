// All amounts are integer centavos. The usual amount is only a hint when paying.
export type Recipient = {
  id: string
  name: string
  usualAmount: number | null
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

export function salaryMonth(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function startSalary(month: string, recipients: Recipient[] = [
  { id: 'owner-1', name: 'Owner 1', usualAmount: 500000 },
  { id: 'owner-2', name: 'Owner 2', usualAmount: 200000 },
  { id: 'pot', name: 'Pot', usualAmount: 500000 },
  { id: 'expenses', name: 'Expenses', usualAmount: null },
]): Salary {
  return { month, round: 1, recipients, payments: [] }
}

export function salaryForMonth(salary: Salary, month: string) {
  return salary.month === month ? salary : startSalary(month, salary.recipients)
}

export function parseAmount(input: string) {
  const match = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?(k)?$/i.exec(input.trim())
  if (!match) return null
  const [, whole, fraction = '', thousands] = match
  const cents = Number(whole.replaceAll(',', '') + fraction.padEnd(2, '0')) * (thousands ? 1000 : 1)
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 999_999_999_999 ? cents : null
}

export function currentRound(salary: Salary) {
  const paid = new Map<string, number>()
  for (const payment of salary.payments) {
    if (payment.round === salary.round) paid.set(payment.recipientId, payment.amount)
  }
  for (const id of paid.keys()) {
    if (!salary.recipients.some((recipient) => recipient.id === id)) paid.delete(id)
  }
  const next = salary.recipients.find(({ id }) => !paid.has(id))
  return { paid, next }
}

function advanceIfComplete(salary: Salary) {
  if (!salary.recipients.length || currentRound(salary).next) return salary
  return { ...salary, round: salary.round + 1 }
}

export function recordPayment(salary: Salary, recipientId: string, amount: number) {
  const { next } = currentRound(salary)
  if (!next || next.id !== recipientId) throw new Error('Select the next recipient to pay.')
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Enter a positive amount.')
  return advanceIfComplete({
    ...salary,
    payments: [...salary.payments, { recipientId, name: next.name, amount, round: salary.round }],
  })
}

export function removeRecipient(salary: Salary, id: string) {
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
  const rows = new Map(salary.recipients.map(({ id, name }) => [
    id, { id, name, amount: 0, count: 0, removed: false },
  ]))
  let total = 0
  for (const { recipientId, name, amount } of salary.payments) {
    // Removing a person from the rotation must not erase money already paid.
    const row = rows.get(recipientId) ?? { id: recipientId, name, amount: 0, count: 0, removed: true }
    row.amount += amount
    row.count++
    rows.set(recipientId, row)
    total += amount
  }
  return { rows: [...rows.values()], total }
}
