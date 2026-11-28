import type { Branch } from '../types/domain'
import { requireSupabase } from './client'
import { isBackendOffline } from '../lib/supabase'
import { currentCompanyId } from './masterData'

export const STORAGE_KEY_BRANCHES = 'bb_branches_register'

const isUuid = (str: string | null | undefined): boolean =>
  Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str))

export const DEFAULT_INITIAL_BRANCHES: Branch[] = [
  {
    id: 'branch-colombo',
    company_id: '00000000-0000-0000-0000-000000000000',
    code: 'COL-01',
    name: 'Main Flagship Store - Colombo 03',
    city: 'Colombo',
    address: '124 Galle Road, Kollupitiya, Colombo 03',
    phone: '+94 11 234 5678',
    email: 'colombo.flagship@babybloom.lk',
    invoice_prefix: 'INV-COL',
    is_head_office: true,
    is_active: true,
    created_at: '2026-01-10T08:00:00Z',
    updated_at: '2026-01-10T08:00:00Z',
    created_by: null,
    updated_by: null,
    deleted_at: null,
  },
  {
    id: 'branch-kandy',
    company_id: '00000000-0000-0000-0000-000000000000',
    code: 'KDY-01',
    name: 'Kandy City Centre Branch',
    city: 'Kandy',
    address: 'Level 2, Kandy City Centre, Dalada Veediya, Kandy',
    phone: '+94 81 223 4455',
    email: 'kandy.store@babybloom.lk',
    invoice_prefix: 'INV-KDY',
    is_head_office: false,
    is_active: true,
    created_at: '2026-01-15T09:30:00Z',
    updated_at: '2026-01-15T09:30:00Z',
    created_by: null,
    updated_by: null,
    deleted_at: null,
  },
  {
    id: 'branch-galle',
    company_id: '00000000-0000-0000-0000-000000000000',
    code: 'GAL-01',
    name: 'Galle Fort Outlet',
    city: 'Galle',
    address: '45 Church Street, Galle Fort, Galle',
    phone: '+94 91 224 8899',
    email: 'galle.fort@babybloom.lk',
    invoice_prefix: 'INV-GAL',
    is_head_office: false,
    is_active: true,
    created_at: '2026-02-01T10:15:00Z',
    updated_at: '2026-02-01T10:15:00Z',
    created_by: null,
    updated_by: null,
    deleted_at: null,
  },
  {
    id: 'branch-negombo',
    company_id: '00000000-0000-0000-0000-000000000000',
    code: 'NEG-01',
    name: 'Negombo Coastal Retail',
    city: 'Negombo',
    address: '88 Lewis Place, Negombo',
    phone: '+94 31 222 1100',
    email: 'negombo.retail@babybloom.lk',
    invoice_prefix: 'INV-NEG',
    is_head_office: false,
    is_active: true,
    created_at: '2026-02-20T11:00:00Z',
    updated_at: '2026-02-20T11:00:00Z',
    created_by: null,
    updated_by: null,
    deleted_at: null,
  },
]

export function getStoredBranchesList(): Branch[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_BRANCHES)
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_BRANCHES, JSON.stringify(DEFAULT_INITIAL_BRANCHES))
      return DEFAULT_INITIAL_BRANCHES
    }
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed
    }
  } catch {
    // fallback
  }
  return DEFAULT_INITIAL_BRANCHES
}

export function saveStoredBranchesList(branches: Branch[]) {
  try {
    localStorage.setItem(STORAGE_KEY_BRANCHES, JSON.stringify(branches))
  } catch (err) {
    console.error('Failed to save branches to local storage', err)
  }
}

export interface CreateBranchInput {
  code: string
  name: string
  city?: string
  address?: string
  phone?: string
  email?: string
  invoice_prefix?: string
  is_head_office?: boolean
  is_active?: boolean
}

export async function listBranches(): Promise<Branch[]> {
  const localList = getStoredBranchesList()

  if (isBackendOffline()) {
    return localList
  }

  const supabase = requireSupabase()
  const session = (await supabase.auth.getSession()).data.session
  if (!session) return localList

  try {
    const { data, error } = await supabase
      .from('branches')
      .select('*')
      .order('is_head_office', { ascending: false })
      .order('name')
    if (!error && data && data.length > 0) {
      // Sync local cache
      saveStoredBranchesList(data as unknown as Branch[])
      return data as unknown as Branch[]
    }
  } catch {
    // fallback
  }
  return localList
}

export async function createBranch(input: CreateBranchInput): Promise<Branch> {
  const companyId = await currentCompanyId()
  const branches = getStoredBranchesList()

  const cleanCode = input.code.trim().toUpperCase()
  if (branches.some((b) => b.code.toUpperCase() === cleanCode)) {
    throw new Error(`Branch code "${cleanCode}" is already in use. Please choose a unique code.`)
  }

  const newBranch: Branch = {
    id: `branch-${Date.now()}`,
    company_id: companyId,
    code: cleanCode,
    name: input.name.trim(),
    city: input.city?.trim() || null,
    address: input.address?.trim() || null,
    phone: input.phone?.trim() || null,
    email: input.email?.trim() || null,
    invoice_prefix: input.invoice_prefix?.trim().toUpperCase() || `INV-${cleanCode}`,
    is_head_office: Boolean(input.is_head_office),
    is_active: input.is_active !== undefined ? input.is_active : true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    created_by: null,
    updated_by: null,
    deleted_at: null,
  }

  // If new branch is set as head office, demote existing head offices
  let updatedBranches = branches
  if (newBranch.is_head_office) {
    updatedBranches = updatedBranches.map((b) => ({ ...b, is_head_office: false }))
  }

  const nextBranches = [newBranch, ...updatedBranches]
  saveStoredBranchesList(nextBranches)

  if (!isBackendOffline() && isUuid(companyId)) {
    try {
      const supabase = requireSupabase()
      const { data, error } = await supabase
        .from('branches')
        .insert({
          company_id: companyId,
          code: newBranch.code,
          name: newBranch.name,
          city: newBranch.city,
          address: newBranch.address,
          phone: newBranch.phone,
          email: newBranch.email,
          invoice_prefix: newBranch.invoice_prefix,
          is_head_office: newBranch.is_head_office,
          is_active: newBranch.is_active,
        } as unknown as never)
        .select()
        .single()
      if (!error && data) {
        return data as unknown as Branch
      }
    } catch {
      // optimistic
    }
  }

  return newBranch
}

export async function updateBranch(id: string, input: Partial<CreateBranchInput>): Promise<Branch> {
  const branches = getStoredBranchesList()
  const idx = branches.findIndex((b) => b.id === id)
  if (idx === -1 || !branches[idx]) throw new Error('Branch not found')

  const existing = branches[idx]!

  if (input.code && input.code.trim().toUpperCase() !== existing.code.toUpperCase()) {
    const cleanCode = input.code.trim().toUpperCase()
    if (branches.some((b) => b.id !== id && b.code.toUpperCase() === cleanCode)) {
      throw new Error(`Branch code "${cleanCode}" is already in use by another branch.`)
    }
  }

  const updated: Branch = {
    ...existing,
    code: input.code ? input.code.trim().toUpperCase() : existing.code,
    name: input.name !== undefined ? input.name.trim() : existing.name,
    city: input.city !== undefined ? input.city.trim() || null : existing.city,
    address: input.address !== undefined ? input.address.trim() || null : existing.address,
    phone: input.phone !== undefined ? input.phone.trim() || null : existing.phone,
    email: input.email !== undefined ? input.email.trim() || null : existing.email,
    invoice_prefix: input.invoice_prefix !== undefined ? input.invoice_prefix.trim().toUpperCase() || null : existing.invoice_prefix,
    is_head_office: input.is_head_office !== undefined ? Boolean(input.is_head_office) : existing.is_head_office,
    is_active: input.is_active !== undefined ? Boolean(input.is_active) : existing.is_active,
    updated_at: new Date().toISOString(),
  }

  let nextBranches = [...branches]
  if (updated.is_head_office) {
    nextBranches = nextBranches.map((b) => (b.id === id ? updated : { ...b, is_head_office: false }))
  } else {
    nextBranches[idx] = updated
  }

  saveStoredBranchesList(nextBranches)

  if (!isBackendOffline() && isUuid(id)) {
    try {
      const supabase = requireSupabase()
      await supabase
        .from('branches')
        .update({
          code: updated.code,
          name: updated.name,
          city: updated.city,
          address: updated.address,
          phone: updated.phone,
          email: updated.email,
          invoice_prefix: updated.invoice_prefix,
          is_head_office: updated.is_head_office,
          is_active: updated.is_active,
          updated_at: updated.updated_at,
        } as unknown as never)
        .eq('id', id)
    } catch {
      // optimistic
    }
  }

  return updated
}

export async function toggleBranchActive(id: string): Promise<Branch> {
  const branches = getStoredBranchesList()
  const target = branches.find((b) => b.id === id)
  if (!target) throw new Error('Branch not found')
  return await updateBranch(id, { is_active: !target.is_active })
}

export async function deleteBranch(id: string): Promise<void> {
  const branches = getStoredBranchesList()
  const target = branches.find((b) => b.id === id)
  if (target?.is_head_office) {
    throw new Error('Cannot delete the primary Head Office branch. Please designate another branch as Head Office first.')
  }

  const nextBranches = branches.filter((b) => b.id !== id)
  saveStoredBranchesList(nextBranches)

  if (!isBackendOffline() && isUuid(id)) {
    try {
      const supabase = requireSupabase()
      await supabase.from('branches').delete().eq('id', id)
    } catch {
      // optimistic
    }
  }
}
