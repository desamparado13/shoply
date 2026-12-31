import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  currentRound, monthlyTotals, parseAmount, recordPayment, removeRecipient, salaryForMonth,
  salaryMonth, startSalary,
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
  state = recordPayment(state, 'expenses', 25350)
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
  state = removeRecipient(state, 'expenses')
  assert.equal(state.round, 2)
  assert.equal(currentRound(state).next.id, 'owner-1')
  state = recordPayment(state, 'owner-1', 1)
  assert.equal(state.round, 3)
  state = removeRecipient(state, 'owner-1')
  assert.equal(currentRound(state).next, undefined)
  assert.deepEqual(salaryForMonth(state, '2027-01').recipients, [])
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
