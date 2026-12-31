import { supabase } from './supabase'
import { salaryMonth, startSalary, type Salary } from './salary'

type Snapshot = { state: Salary; version: number }
export type SalaryRecord = Snapshot & { storage: 'account' | 'device' }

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

function readAccount(userId: string, signal: AbortSignal) {
  return supabase.from('salary_intervals')
    .select('state,version')
    .eq('user_id', userId)
    .abortSignal(signal)
    .maybeSingle<Snapshot>()
}

export async function loadSalary(userId: string | undefined, signal: AbortSignal): Promise<SalaryRecord> {
  const initial = { state: startSalary(salaryMonth()), version: 0 }
  if (userId) {
    const { data, error } = await readAccount(userId, signal)
    signal.throwIfAborted()
    if (!error) {
      if (data) return { ...data, storage: 'account' }
      // Upgrade a pre-migration device record only into an empty account.
      const local = readDevice(userId)
      if (local) {
        try {
          const migrated = await saveSalary(userId, { ...initial, storage: 'account' }, local.state)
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
      return { ...initial, storage: 'account' }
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
  return { ...snapshot, storage: current.storage }
}
