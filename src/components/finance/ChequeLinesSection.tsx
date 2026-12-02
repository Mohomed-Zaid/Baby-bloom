import React, { useMemo, useRef } from 'react'
import { Plus, X } from 'lucide-react'
import {
  extractBankCodeFromChequeNumber,
  findDuplicateChequeNumbers,
  getChequeNumberValidation,
  isApprovedBankCode,
  isChequeFormatValid,
  lookupBankNameByCode,
  parseChequeNumberInput,
} from '../../lib/sriLankaBanks'

export interface ChequeLineItem {
  id: string
  chequeDate: string
  chequeNumber: string
  amount: number
  bankCode: string
  bankName: string
}

export interface BankAccountOption {
  id: string
  account_name: string
  account_number?: string
  bank_name?: string
}

interface ChequeLinesSectionProps {
  cheques: ChequeLineItem[]
  onChange: (next: ChequeLineItem[]) => void
  defaultDate: string
  totalOutstandingTarget: number
  bankAccounts?: BankAccountOption[]
  selectedBankAccountId?: string
  onSelectBankAccountId?: (id: string) => void
  usedChequeNumbers?: Set<string>
  duplicateUsedLabel?: string
  bankSelectLabel?: string
  bankSelectPlaceholder?: string
}

const fmtLkr = (val: number) =>
  `Rs. ${Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

export const ChequeLinesSection: React.FC<ChequeLinesSectionProps> = ({
  cheques,
  onChange,
  defaultDate,
  totalOutstandingTarget,
  bankAccounts = [],
  selectedBankAccountId = '',
  onSelectBankAccountId,
  usedChequeNumbers,
  duplicateUsedLabel = 'Cheque number already recorded',
  bankSelectLabel = 'Bank Account (Optional GL Link)',
  bankSelectPlaceholder = '-- Auto / Default Cheque Account --',
}) => {
  const chequeNumberRefs = useRef<Record<number, HTMLInputElement | null>>({})
  const chequeAmountRefs = useRef<Record<number, HTMLInputElement | null>>({})

  const totalChequeAmount = cheques.reduce((acc, c) => acc + Number(c.amount || 0), 0)
  const remaining = Math.round((Number(totalOutstandingTarget || 0) - totalChequeAmount) * 100) / 100

  const duplicateChequesInForm = useMemo(
    () => findDuplicateChequeNumbers(cheques.map((c) => c.chequeNumber)),
    [cheques]
  )

  const handleAddCheque = (focusNew = false) => {
    const suggested = remaining > 0 ? Number(remaining.toFixed(2)) : 0
    const nextIdx = cheques.length
    onChange([
      ...cheques,
      {
        id: `chq-line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        chequeDate: defaultDate,
        chequeNumber: '',
        amount: focusNew ? 0 : suggested,
        bankCode: '',
        bankName: '',
      },
    ])
    if (focusNew) {
      setTimeout(() => {
        chequeNumberRefs.current[nextIdx]?.focus()
      }, 0)
    }
  }

  const handleRemoveCheque = (id: string) => {
    if (cheques.length <= 1) return
    onChange(cheques.filter((c) => c.id !== id))
  }

  const updateLine = (id: string, patch: Partial<ChequeLineItem>) => {
    onChange(
      cheques.map((line) => {
        if (line.id !== id) return line
        return { ...line, ...patch }
      })
    )
  }

  const handleChequeNumberChange = (line: ChequeLineItem, idx: number, rawValue: string) => {
    const parsed = parseChequeNumberInput(rawValue)
    updateLine(line.id, {
      chequeNumber: parsed.chequeNumber,
      bankCode: parsed.bankCode,
      bankName: parsed.bankName || '',
    })
    if (parsed.isComplete) {
      setTimeout(() => {
        const el = chequeAmountRefs.current[idx]
        el?.focus()
        el?.select?.()
      }, 0)
    }
  }

  return (
    <div className="space-y-3.5">
      {/* Cheques Header + Add Cheque Button */}
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-teal-200">
          Cheques ({cheques.length})
        </span>
        <button
          type="button"
          onClick={() => handleAddCheque(false)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0c2e2a] hover:bg-[#13423c] border border-[#164e48] text-xs font-bold text-teal-200 transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Cheque
        </button>
      </div>

      {/* Cheque Rows */}
      <div className="space-y-3">
        {cheques.map((line, idx) => {
          const trimmedNo = String(line.chequeNumber || '').trim()
          const validation = getChequeNumberValidation(line.chequeNumber)
          const isFormDup = Boolean(trimmedNo && duplicateChequesInForm.has(trimmedNo))
          const isAlreadyUsed = Boolean(trimmedNo && usedChequeNumbers?.has(trimmedNo))

          const borderClass =
            isFormDup || isAlreadyUsed || validation.state === 'invalid_bank'
              ? 'border-rose-500 focus:border-rose-400'
              : validation.state === 'valid'
                ? 'border-emerald-500 focus:border-emerald-400'
                : validation.state === 'incomplete'
                  ? 'border-amber-500/70 focus:border-amber-400'
                  : 'border-[#164e48] focus:border-[#38d4c5]'

          const extractedCode = line.bankCode || extractBankCodeFromChequeNumber(line.chequeNumber)
          const resolvedBankName = line.bankName || lookupBankNameByCode(extractedCode)
          const hasInvalidBank =
            Boolean(line.chequeNumber) &&
            isChequeFormatValid(line.chequeNumber) &&
            !isApprovedBankCode(extractedCode)

          return (
            <div
              key={line.id}
              className="bg-[#041917] border border-[#164e48] rounded-xl p-3.5 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-7 gap-2.5 items-start">
                {/* Cheque Date */}
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold text-[#a0c4c0] mb-1">
                    Cheque Date <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="date"
                    value={line.chequeDate}
                    onChange={(e) => updateLine(line.id, { chequeDate: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:border-[#38d4c5]"
                  />
                </div>

                {/* Cheque Number (auto-formatted XXXXXX-XXXX-XXX + inline bank check) */}
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold text-[#a0c4c0] mb-1">
                    Cheque Number <span className="text-rose-400">*</span>
                  </label>
                  <input
                    ref={(el) => {
                      chequeNumberRefs.current[idx] = el
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={15}
                    value={line.chequeNumber}
                    onChange={(e) => handleChequeNumberChange(line, idx, e.target.value)}
                    placeholder="XXXXXX-XXXX-XXX"
                    className={`w-full px-2.5 py-2 bg-[#0c2e2a] border rounded-lg text-xs text-white font-mono focus:outline-none transition ${borderClass}`}
                  />
                  {isFormDup ? (
                    <div className="text-[11px] font-semibold text-rose-400 mt-1">
                      Duplicate cheque number in this entry
                    </div>
                  ) : isAlreadyUsed ? (
                    <div className="text-[11px] font-semibold text-rose-400 mt-1">
                      {duplicateUsedLabel}
                    </div>
                  ) : validation.message ? (
                    <div
                      className={`text-[11px] font-semibold mt-1 ${
                        validation.state === 'valid'
                          ? 'text-emerald-400'
                          : validation.state === 'invalid_bank'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {validation.message}
                    </div>
                  ) : null}
                </div>

                {/* Cheque Amount + Optional Remove button */}
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold text-[#a0c4c0] mb-1">
                    Cheque Amount <span className="text-rose-400">*</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={(el) => {
                        chequeAmountRefs.current[idx] = el
                      }}
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={line.amount || ''}
                      onChange={(e) => updateLine(line.id, { amount: Number(e.target.value) })}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return
                        e.preventDefault()
                        handleAddCheque(true)
                      }}
                      placeholder="0.00"
                      title="Press Enter to add another cheque"
                      className="w-full px-2.5 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white font-mono font-bold focus:outline-none focus:border-[#38d4c5]"
                    />
                    {cheques.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveCheque(line.id)}
                        title="Remove cheque"
                        aria-label="Remove cheque"
                        className="shrink-0 p-2 rounded-lg border border-rose-500/40 text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Bank Code & Bank Name Read-only Auto-Lookup Display */}
              {(idx === cheques.length - 1 || line.chequeNumber) && (
                <div className="grid grid-cols-1 sm:grid-cols-7 gap-2.5">
                  <div className="sm:col-span-2">
                    <div className="text-[10px] font-semibold text-[#8fa89e] mb-1">Bank Code</div>
                    <input
                      readOnly
                      value={extractedCode}
                      placeholder="From cheque number"
                      className="w-full px-2.5 py-2 rounded-lg border border-[#164e48]/80 bg-[#061e1c] text-xs font-mono text-[#cfe5e2] placeholder:text-[#5c847f] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <div className="text-[10px] font-semibold text-[#8fa89e] mb-1">Bank Name</div>
                    <div
                      className={`w-full px-2.5 py-2 rounded-lg border text-xs font-medium min-h-[34px] flex items-center ${
                        hasInvalidBank
                          ? 'border-rose-500/60 bg-rose-950/30 text-rose-300'
                          : resolvedBankName
                            ? 'border-emerald-500/60 bg-emerald-950/30 text-emerald-300'
                            : 'border-[#164e48]/80 bg-[#061e1c] text-[#5c847f]'
                      }`}
                    >
                      {hasInvalidBank
                        ? 'Invalid bank code — verify cheque number'
                        : resolvedBankName
                          ? `✓ ${resolvedBankName}`
                          : 'Auto-filled when bank code is entered'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Optional Bank Account Selector (links cheque ledger into Baby Bloom banking) */}
      {bankAccounts.length > 0 && onSelectBankAccountId && (
        <div>
          <label className="block text-[11px] font-semibold text-[#a0c4c0] mb-1">
            {bankSelectLabel}
          </label>
          <select
            value={selectedBankAccountId}
            onChange={(e) => onSelectBankAccountId(e.target.value)}
            className="w-full px-3 py-2 bg-[#0c2e2a] border border-[#164e48] rounded-lg text-xs text-white focus:outline-none focus:border-[#38d4c5]"
          >
            <option value="">{bankSelectPlaceholder}</option>
            {bankAccounts.map((b) => (
              <option key={b.id} value={b.id}>
                {b.bank_name ? `${b.bank_name} - ` : ''}
                {b.account_name} {b.account_number ? `(${b.account_number})` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Total Cheque Payment & Remaining Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-1 text-xs">
        <span className="text-[#a0c4c0]">
          Total Cheque Payment:{' '}
          <strong className="text-white font-mono text-sm">{fmtLkr(totalChequeAmount)}</strong>
        </span>
        <span className="text-[#a0c4c0]">
          Remaining:{' '}
          <strong
            className={`font-mono text-sm ${
              Math.abs(remaining) <= 0.01
                ? 'text-emerald-300'
                : remaining < 0
                  ? 'text-rose-300'
                  : 'text-amber-300'
            }`}
          >
            {fmtLkr(remaining)}
          </strong>
        </span>
      </div>
    </div>
  )
}
