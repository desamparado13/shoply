import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  closeExpenseRound, currentRound, expenseBatches, monthlyTotals, parseAmount, recordPayment,
  removeRecipient, salaryForMonth, salaryMonth, saveRecipient, startSalary, withExpensesLast,
} from '../src/lib/salary.ts'

const month = '2026-12'

test('amounts use integer centavos and reject missing, zero and malformed values', () => {
  assert.equal(parseAmount('5k'), 500000)
  assert.equal(parseAmount(' 5,000.25 '), 500025)
  assert.equal(parseAmount('0.1'), 10)
  for (const input of ['', '0', '-20', '2.345', '100,00', '1e4', '5kphp', 'Infinity']) {
    assert.equal(parseAmount(input), null)
  }
})

test('only the next recipient can be paid, and the actual amount counts across rounds', () => {
  let state = startSalary(month)
  assert.throws(() => recordPayment(state, 'owner-2', 100))
  assert.throws(() => recordPayment(state, 'owner-1', 0))
  state = recordPayment(state, 'owner-1', 500000)
  assert.throws(() => recordPayment(state, 'owner-1', 500000))
  assert.equal(currentRound(state).next.id, 'owner-2')
  state = recordPayment(state, 'owner-2', 200000)
  state = recordPayment(state, 'pot', 500000)
  state = closeExpenseRound(state, [{ name: 'Transport', amount: 25350 }])
  assert.equal(state.round, 2)
  assert.equal(currentRound(state).next.id, 'owner-1')
  assert.equal(currentRound(state).paid.size, 0)
  state = recordPayment(state, 'owner-1', 12345)
  const { total, rows } = monthlyTotals(state)
  assert.equal(total, 1237695)
  assert.equal(rows[0].count, 2)
  assert.equal(rows[0].amount, 512345)
  assert.equal(rows[3].amount, 25350)
})

test('renaming or deleting a paid recipient preserves monthly accounting', () => {
  const state = recordPayment(startSalary(month), 'owner-1', 10000)
  state.recipients[0].name = 'Alex'
  assert.equal(monthlyTotals(state).rows[0].name, 'Alex')
  const updated = removeRecipient(state, 'owner-1')
  assert.equal(currentRound(updated).next.id, 'owner-2')
  assert.equal(currentRound(updated).paid.size, 0)
  assert.equal(monthlyTotals(updated).total, 10000)
  assert.equal(monthlyTotals(updated).rows.at(-1).name, 'Alex')
  assert.equal(monthlyTotals(updated).rows.at(-1).removed, true)
})

test('removing the next and last unpaid recipients advances the rotation', () => {
  let state = recordPayment(startSalary(month), 'owner-1', 20000)
  state = removeRecipient(state, 'owner-2')
  assert.equal(currentRound(state).next.id, 'pot')
  state = removeRecipient(state, 'pot')
  state = closeExpenseRound(state, [])
  assert.equal(state.round, 2)
  assert.equal(currentRound(state).next.id, 'owner-1')
  state = recordPayment(state, 'owner-1', 1)
  assert.equal(currentRound(state).next.id, 'expenses')
  state = closeExpenseRound(state, [])
  assert.equal(state.round, 3)
  state = removeRecipient(state, 'owner-1')
  assert.equal(currentRound(state).next.id, 'expenses')
  assert.equal(salaryForMonth(state, '2027-01').recipients.length, 1)
})

test('manual reset and the local month boundary keep the edited list and start from zero', () => {
  const state = recordPayment(removeRecipient(startSalary(month), 'pot'), 'owner-1', 25010)
  assert.equal(salaryForMonth(state, salaryMonth(new Date(2026, 11, 31, 23, 59))), state)
  const january = salaryForMonth(state, salaryMonth(new Date(2027, 0, 1)))
  assert.equal(january.month, '2027-01')
  for (const fresh of [january, startSalary(month, state.recipients)]) {
    assert.equal(fresh.round, 1)
    assert.equal(currentRound(fresh).next.id, 'owner-1')
    assert.deepEqual(fresh.recipients, state.recipients)
    assert.equal(monthlyTotals(fresh).total, 0)
  }
})

test('owners stop at their separate monthly caps while Pot and Expenses keep rotating', () => {
  let state = startSalary(month)
  for (let round = 1; round <= 6; round++) {
    if (round <= 5) state = recordPayment(state, 'owner-1', 500000)
    state = recordPayment(state, 'owner-2', 200000)
    state = recordPayment(state, 'pot', 500000)
    state = closeExpenseRound(state, [{ name: 'Utilities', amount: 15000 }])
    assert.equal(state.round, round + 1)
    assert.equal(currentRound(state).next.id, round < 5 ? 'owner-1' : round === 5 ? 'owner-2' : 'pot')
  }
  const { remaining, eligibleCount, rows } = currentRound(state)
  assert.equal(eligibleCount, 2)
  assert.equal(remaining.get('owner-1'), 0)
  assert.equal(remaining.get('owner-2'), 0)
  assert.equal(remaining.has('pot'), false)
  assert.equal(remaining.has('expenses'), false)
  assert.deepEqual(rows.map(({ amount }) => amount), [2500000, 1200000, 3000000, 90000])
  for (const fresh of [startSalary(month, state.recipients), salaryForMonth(state, '2027-01')]) {
    assert.equal(currentRound(fresh).eligibleCount, 4)
    assert.equal(currentRound(fresh).remaining.get('owner-1'), 2500000)
    assert.equal(currentRound(fresh).remaining.get('owner-2'), 1200000)
  }
})

test('a payment cannot exceed the remaining balance even by one centavo', () => {
  let state = startSalary(month, [{ id: 'one', name: 'One', usualAmount: null, monthlyMax: 50000 }])
  state = recordPayment(state, 'one', 49999)
  assert.throws(() => recordPayment(state, 'one', 2), /exceed/)
  assert.equal(currentRound(state).remaining.get('one'), 1)
  state = recordPayment(state, 'one', 1)
  assert.equal(currentRound(state).next, undefined)
  assert.equal(currentRound(state).eligibleCount, 0)
  assert.throws(() => recordPayment(state, 'one', 1))
  state = saveRecipient(state, { ...state.recipients[0], monthlyMax: null })
  assert.equal(currentRound(state).next.id, 'one')
  assert.equal(currentRound(state).remaining.size, 0)
  assert.equal(monthlyTotals(recordPayment(state, 'one', 50000)).total, 100000)
})

test('editing the last unpaid limit can complete a round without losing past payments', () => {
  let state = startSalary(month, [
    { id: 'a', name: 'A', usualAmount: null },
    { id: 'b', name: 'B', usualAmount: null },
  ])
  state = recordPayment(state, 'a', 100)
  state = recordPayment(state, 'b', 200)
  state = recordPayment(state, 'a', 300)
  state = saveRecipient(state, { ...state.recipients[1], monthlyMax: 150 })
  assert.equal(state.round, 3)
  assert.equal(currentRound(state).remaining.get('b'), 0)
  assert.equal(currentRound(state).next.id, 'a')
  assert.equal(monthlyTotals(state).total, 600)
  assert.throws(() => saveRecipient(state, { ...state.recipients[1], monthlyMax: -1 }))
  state = saveRecipient(state, { ...state.recipients[1], monthlyMax: 500 })
  assert.equal(currentRound(state).remaining.get('b'), 300)
  assert.equal(currentRound(recordPayment(state, 'a', 100)).next.id, 'b')
})

test('each receipt closes only the pending items, leaving a read-only history across resets', () => {
  const events = [
    { name: 'Fuel', amount: 10000 },
    { name: 'Tolls', amount: 1250 },
    { name: null, amount: 11250 },
    { name: 'Delivery', amount: 2222 },
    { name: null, amount: 2222 },
    { name: 'Rent', amount: 30000 },
    { name: 'Rent', amount: 5050 },
  ]
  const { history, pending, total } = expenseBatches(events)
  assert.equal(total, 35050)
  assert.deepEqual(pending, events.slice(-2))
  assert.deepEqual(history[0].entries, [events[3]])
  assert.deepEqual(history[1].entries, events.slice(0, 2))
  const salary = withExpensesLast(startSalary(month, []))
  const updated = closeExpenseRound(salary, events)
  assert.equal(updated.round, 2)
  assert.equal(monthlyTotals(updated).total, total)
  const closed = [...events, { name: null, amount: total }]
  assert.equal(expenseBatches(closed).pending.length, 0)
  assert.equal(expenseBatches(closed).history.length, 3)
  assert.equal(monthlyTotals(salaryForMonth(updated, '2027-01')).total, 0)
  assert.equal(monthlyTotals(closeExpenseRound(updated, closed)).total, total)
})

test('Expenses stays last and cannot be bypassed, edited, deleted or paid early', () => {
  const old = startSalary(month)
  old.recipients.push({ id: 'x', name: 'Extra', usualAmount: null })
  let state = withExpensesLast(old)
  assert.equal(state.recipients.at(-1).id, 'expenses')
  state = saveRecipient(state, { id: 'y', name: 'New', usualAmount: null })
  assert.equal(state.recipients.at(-1).id, 'expenses')
  assert.throws(() => removeRecipient(state, 'expenses'))
  assert.throws(() => saveRecipient(state, { id: 'expenses', name: 'Changed', usualAmount: null }))
  assert.throws(() => closeExpenseRound(state, []))
  for (const id of ['owner-1', 'owner-2', 'pot', 'x', 'y']) state = recordPayment(state, id, 100)
  assert.equal(currentRound(state).next.id, 'expenses')
  assert.throws(() => recordPayment(state, 'expenses', 500))
  const updated = closeExpenseRound(state, [{ name: 'Fuel', amount: 200 }])
  assert.equal(currentRound(updated).next.id, 'owner-1')
  assert.equal(monthlyTotals(updated).total, 700)
  assert.throws(() => closeExpenseRound(updated, []))
})

test('a pending opening balance gets one turn without fabricating salary payments', () => {
  const salary = startSalary(month)
  const entries = [
    { name: 'Opening expense', amount: 10000, startsTurn: true, expenseDate: '2026-11-27' },
    { name: 'Delivery', amount: 2000 },
  ]
  const batch = expenseBatches(entries)
  const turn = currentRound(salary, batch.startsTurn)
  assert.equal(turn.next.id, 'expenses')
  assert.equal(turn.upcoming.id, 'owner-1')
  assert.equal(turn.paid.size, 0)
  assert.equal(turn.total, 0)
  assert.equal(turn.remaining.get('owner-1'), 2500000)
  const settled = closeExpenseRound(salary, entries)
  assert.deepEqual(settled.payments, [{ recipientId: 'expenses', name: 'Expenses', amount: 12000, round: 1 }])
  const events = [...entries, { name: null, amount: 12000 }, { name: 'Toll', amount: 900 }]
  const next = expenseBatches(events)
  assert.equal(next.startsTurn, false)
  assert.equal(next.total, 900)
  assert.equal(currentRound(settled, next.startsTurn).next.id, 'owner-1')
  assert.throws(() => closeExpenseRound(settled, events), /remaining recipients/)
})

test('Next follows the saved order, wraps after Expenses and skips full recipients', () => {
  let state = startSalary(month, [
    { id: 'b', name: 'Owner 2', monthlyMax: 20000 },
    { id: 'a', name: 'Owner 1', monthlyMax: 50000 },
    { id: 'pot', name: 'Pot' },
    { id: 'expenses', name: 'Expenses' },
  ])
  assert.equal(currentRound(state, true).upcoming.id, 'b')
  assert.equal(currentRound(state).upcoming.id, 'a')
  assert.throws(() => recordPayment(state, 'a', 100))
  state = recordPayment(state, 'b', 20000)
  assert.equal(currentRound(state).upcoming.id, 'pot')
  state = recordPayment(state, 'a', 10000)
  assert.equal(currentRound(state).upcoming.id, 'expenses')
  state = recordPayment(state, 'pot', 15000)
  assert.equal(currentRound(state).next.id, 'expenses')
  assert.equal(currentRound(state).upcoming.id, 'a')
  const nextRound = closeExpenseRound(state, [])
  assert.equal(currentRound(nextRound).next.id, 'a')
  assert.equal(currentRound(nextRound).upcoming.id, 'pot')
  assert.equal(currentRound(withExpensesLast(startSalary(month, []))).upcoming, undefined)
})
