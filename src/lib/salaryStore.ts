import { supabase } from './supabase'
import {
  closeExpenseRound, expenseBatches, salaryMonth, startSalary, type ExpenseEvent, type Salary,
} from './salary'

type Snapshot = { state: Salary; version: number }
export type SalaryRecord = Snapshot & { storage: 'account' | 'device'; events?: ExpenseEvent[] }
export type ExpenseAction = { name: string; amount: number } | { passcode: string }

export class SalaryConflict extends Error {
  constructor() {
    super('Salary changed elsewhere. Review the latest totals before trying again.')
  }
}

function deviceKey(userId?: string) {
  return `shoply-salary-v1:${userId ?? 'guest'}`
}

function readDevice(userId?: string): Snapshot | null {
  const raw = localStorage.getItem(deviceKey(userId))
  return raw ? JSON.parse(raw) : null
}

async function readAccount(userId: string, signal: AbortSignal) {
  const book = await supabase.rpc('read_salary_book').abortSignal(signal)
  if (book.error?.code !== 'PGRST202') {
    return { data: book.data as (Snapshot & { events: ExpenseEvent[] }) | null, error: book.error }
  }
  // Keep the rest of Salary available on installations awaiting the expenses migration.
  return supabase.from('salary_intervals').select('state,version').eq('user_id', userId)
    .abortSignal(signal).maybeSingle<Snapshot>()
}

export async function loadSalary(userId: string | undefined, signal: AbortSignal): Promise<SalaryRecord> {
  const initial = { state: startSalary(salaryMonth()), version: 0 }
  if (userId) {
    const { data, error } = await readAccount(userId, signal)
    signal.throwIfAborted()
    if (!error) {
      if (data?.version) return { ...data, storage: 'account' }
      const empty: SalaryRecord = { ...initial, storage: 'account', events: data && 'events' in data ? data.events : undefined }
      // Upgrade a pre-migration device record only into an empty account.
      const local = readDevice(userId)
      if (local) {
        try {
          const migrated = await saveSalary(userId, empty, local.state)
          if (readDevice(userId)?.version === local.version) localStorage.removeItem(deviceKey(userId))
          return migrated
        } catch (error) {
          // Another tab may have completed the same import first.
          if (!(error instanceof SalaryConflict)) throw error
          const latest = await readAccount(userId, signal)
          if (!latest.data) throw error
          return { ...latest.data, storage: 'account' }
        }
      }
      return empty
    }
    // Only use device storage when the salary table hasn't been installed.
    // Network and permission errors must never start a second payment rotation.
    if (!['PGRST205', '42P01'].includes(error.code)) throw new Error(error.message)
  }
  return { ...(readDevice(userId) ?? initial), storage: 'device' }
}

export async function saveSalary(userId: string | undefined, current: SalaryRecord, state: Salary): Promise<SalaryRecord> {
  const snapshot = { state, version: current.version + 1 }
  if (current.storage === 'device') {
    if ((readDevice(userId)?.version ?? 0) !== current.version) throw new SalaryConflict()
    localStorage.setItem(deviceKey(userId), JSON.stringify(snapshot))
  } else {
    // Compare versions so an old tab can't record the same turn or overwrite a newer one.
    const table = supabase.from('salary_intervals')
    const write = current.version === 0
      ? table.insert({ user_id: userId, ...snapshot })
      : table.update(snapshot).eq('user_id', userId).eq('version', current.version)
    const { data, error } = await write.select('version').maybeSingle()
    if (error?.code === '23505' || (!error && !data)) throw new SalaryConflict()
    if (error) throw new Error(error.message)
  }
  return { ...current, ...snapshot }
}

export async function saveExpense(current: SalaryRecord, salary: Salary, action: ExpenseAction): Promise<SalaryRecord> {
  if (current.storage !== 'account' || !current.events) {
    throw new Error('Expenses require a connected salary account.')
  }
  const settling = 'passcode' in action
  const state = settling ? closeExpenseRound(salary, current.events) : salary
  const { data, error } = await supabase.rpc('write_salary_expense', {
    p_version: current.version,
    p_state: state,
    p_count: current.events.length,
    p_name: settling ? null : action.name,
    p_amount: settling ? expenseBatches(current.events).total : action.amount,
    p_pin: settling ? action.passcode : null,
  })
  if (error) throw new Error(error.message)
  if (data.error === 'conflict') throw new SalaryConflict()
  if (data.error) throw new Error(data.error)
  return { ...current, state, version: current.version + 1, events: [...current.events, data.event] }
}
