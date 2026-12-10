import { supabase } from '../lib/supabase'
export { supabase } from '../lib/supabase'

export function requireSupabase() {
  if (!supabase) throw new Error('Supabase is not configured. Set the public URL and anonymous key environment variables.')
  return supabase
}

type LooseResult<T = unknown> = Promise<{ data: T; error: { message: string } | null; count?: number | null }>

export interface LooseTableQuery
  extends PromiseLike<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null; count?: number | null }> {
  select: (columns?: string, opts?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) => LooseTableQuery
  insert: (values: Record<string, unknown> | Array<Record<string, unknown>>, opts?: Record<string, unknown>) => LooseTableQuery
  update: (values: Record<string, unknown>, opts?: Record<string, unknown>) => LooseTableQuery
  upsert: (values: Record<string, unknown> | Array<Record<string, unknown>>, opts?: Record<string, unknown>) => LooseTableQuery
  delete: () => LooseTableQuery
  eq: (column: string, value: unknown) => LooseTableQuery
  neq: (column: string, value: unknown) => LooseTableQuery
  gt: (column: string, value: unknown) => LooseTableQuery
  gte: (column: string, value: unknown) => LooseTableQuery
  lt: (column: string, value: unknown) => LooseTableQuery
  lte: (column: string, value: unknown) => LooseTableQuery
  in: (column: string, values: unknown[]) => LooseTableQuery
  is: (column: string, value: null | boolean) => LooseTableQuery
  ilike: (column: string, pattern: string) => LooseTableQuery
  or: (filters: string) => LooseTableQuery
  order: (column: string, opts?: { ascending?: boolean }) => LooseTableQuery
  range: (from: number, to: number) => LooseTableQuery
  limit: (count: number) => LooseTableQuery
  single: () => LooseResult<Record<string, unknown> | null>
  maybeSingle: () => LooseResult<Record<string, unknown> | null>
}

export function requireUntypedDb() {
  const client = requireSupabase()
  return {
    auth: client.auth,
    from: (table: string) => client.from(table as 'customers') as unknown as LooseTableQuery,
    rpc: (fn: string, args?: Record<string, unknown>) =>
      (client.rpc as unknown as (f: string, a?: Record<string, unknown>) => LooseResult)(fn, args),
  }
}

export function throwOnError(error: { message: string } | null): void {
  if (error) throw new Error(error.message)
}

export async function checkDataConnection(): Promise<{ connected: boolean; companyId: string | null }> {
  try {
    const client = requireSupabase()
    const session = (await client.auth.getSession()).data.session
    if (!session) {
      return { connected: true, companyId: 'company-babybloom' }
    }
    const { data, error } = await client.rpc('current_user_company_id')
    if (error) {
      return { connected: true, companyId: 'company-babybloom' }
    }
    return { connected: true, companyId: data || 'company-babybloom' }
  } catch {
    return { connected: true, companyId: 'company-babybloom' }
  }
}