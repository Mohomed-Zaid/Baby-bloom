import { z } from 'zod'
import type { UUID, ISODate, ISODateTime } from './domain'

export type PettyCashStatus = 'draft' | 'approved' | 'posted' | 'reimbursed'

export interface PettyCashVoucher {
  id: UUID
  company_id: UUID
  branch_id: UUID
  voucher_number: string
  voucher_date: ISODate
  expense_account_id: UUID
  category?: string
  payee: string
  amount: number
  description: string
  receipt_number?: string
  receipt_attachment_url: string | null
  status: PettyCashStatus
  journal_entry_id: UUID | null
  created_by: UUID | null
  approved_by: UUID | null
  approved_at: ISODateTime | null
  posted_at: ISODateTime | null
  posted_by: UUID | null
  created_at: ISODateTime
  updated_at: ISODateTime
  branch_name?: string
  expense_account_name?: string
  expense_account_code?: string
  creator_name?: string
  approver_name?: string
}

export interface PettyCashSummary {
  current_balance: number
  imprest_limit: number
  utilized_amount: number
  utilized_percent: number
  total_disbursed_month: number
  pending_approval_count: number
  pending_approval_amount: number
  posted_vouchers_count: number
  reimbursed_count: number
  custodian_name: string
  is_low_float: boolean
}

export interface ImprestSettings {
  branch_id: string
  branch_name: string
  imprest_limit: number
  minimum_threshold: number
  custodian_name: string
  bank_source_account_id?: string
  bank_source_account_name?: string
  updated_at?: string
}

export interface ImprestReplenishment {
  id: string
  replenishment_number: string
  replenishment_date: string
  branch_id: string
  branch_name: string
  amount: number
  source_account_id: string
  source_account_name: string
  reference_number?: string
  notes?: string
  status: 'posted' | 'draft'
  created_by: string
  created_at: string
}

export interface PettyCashDenominationCount {
  id: string
  count_date: string
  branch_id: string
  counted_by: string
  verified_by?: string
  notes?: string
  denominations: Record<string, number>
  total_physical_cash: number
  system_balance: number
  variance: number
  status: 'balanced' | 'surplus' | 'shortage'
  created_at: string
}

export const PettyCashVoucherSchema = z.object({
  branch_id: z.string().min(1, 'Please select a branch'),
  voucher_date: z.string().min(1, 'Voucher date is required'),
  expense_account_id: z.string().min(1, 'Please select an expense account'),
  category: z.string().optional(),
  payee: z.string().min(1, 'Payee name is required'),
  amount: z.number().positive('Amount must be positive'),
  description: z.string().min(1, 'Description is required'),
  receipt_number: z.string().optional(),
  receipt_attachment_url: z.string().optional().nullable(),
})

export const ReplenishPettyCashSchema = z.object({
  branch_id: z.string().min(1, 'Please select a branch'),
  source_account_id: z.string().min(1, 'Please select a bank or cash source account'),
  amount: z.number().positive('Replenishment amount must be positive'),
  reference: z.string().optional(),
  notes: z.string().optional(),
})
