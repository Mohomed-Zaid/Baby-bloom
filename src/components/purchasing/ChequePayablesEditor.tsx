import React from 'react'
import {
  ChequeLinesSection,
  type BankAccountOption,
  type ChequeLineItem,
} from '../finance/ChequeLinesSection'

export type ChequePayableLine = ChequeLineItem

export interface OutstandingPurchasePreview {
  id: string
  purchase_number: string
  purchase_date?: string
  grand_total: number
  paid_amount: number
  balance_amount: number
}

interface ChequePayablesEditorProps {
  cheques: ChequePayableLine[]
  onChange: (next: ChequePayableLine[]) => void
  defaultDate: string
  totalOutstandingTarget: number
  outstandingPurchases: OutstandingPurchasePreview[]
  selectedPurchaseId: string
  onSelectPurchaseId?: (id: string) => void
  bankAccounts?: BankAccountOption[]
  selectedBankAccountId?: string
  onSelectBankAccountId?: (id: string) => void
  usedChequeNumbers?: Set<string>
}

const fmtLkr = (val: number) =>
  `Rs. ${Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

export const ChequePayablesEditor: React.FC<ChequePayablesEditorProps> = ({
  cheques,
  onChange,
  defaultDate,
  totalOutstandingTarget,
  outstandingPurchases,
  selectedPurchaseId,
  onSelectPurchaseId,
  bankAccounts = [],
  selectedBankAccountId = '',
  onSelectBankAccountId,
  usedChequeNumbers,
}) => {
  const targetForRemaining = selectedPurchaseId
    ? Number(
        outstandingPurchases.find((p) => p.id === selectedPurchaseId)?.balance_amount ??
          totalOutstandingTarget
      )
    : totalOutstandingTarget

  const purchasesOutstandingSum = outstandingPurchases.reduce(
    (acc, p) => acc + Number(p.balance_amount || 0),
    0
  )

  return (
    <div className="space-y-3.5">
      <ChequeLinesSection
        cheques={cheques}
        onChange={onChange}
        defaultDate={defaultDate}
        totalOutstandingTarget={targetForRemaining}
        bankAccounts={bankAccounts}
        selectedBankAccountId={selectedBankAccountId}
        onSelectBankAccountId={onSelectBankAccountId}
        usedChequeNumbers={usedChequeNumbers}
        duplicateUsedLabel="Cheque number already used in vendor payments"
        bankSelectLabel="Issuing Company Bank Account (Optional GL Link)"
        bankSelectPlaceholder="-- Auto / Default Payable Cheque Account --"
      />

      {/* Outstanding Purchases Table */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#a0c4c0]">Outstanding Purchases</span>
          {selectedPurchaseId && onSelectPurchaseId && (
            <button
              type="button"
              onClick={() => onSelectPurchaseId('')}
              className="text-[11px] text-teal-300 hover:underline cursor-pointer"
            >
              Clear bill filter (Auto-FIFO)
            </button>
          )}
        </div>
        <div className="border border-[#164e48] rounded-xl overflow-hidden bg-[#041917]">
          <div className="max-h-44 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-[#06221f] text-[#8fa89e] border-b border-[#164e48]">
                  <th className="py-2 px-3">Purchase</th>
                  <th className="py-2 px-2 text-right">Total</th>
                  <th className="py-2 px-2 text-right">Paid</th>
                  <th className="py-2 px-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {outstandingPurchases.map((p) => {
                  const isSelected = selectedPurchaseId === p.id
                  return (
                    <tr
                      key={p.id}
                      onClick={() =>
                        onSelectPurchaseId && onSelectPurchaseId(isSelected ? '' : p.id)
                      }
                      className={`border-b border-[#164e48]/40 transition ${
                        onSelectPurchaseId ? 'cursor-pointer hover:bg-[#0c2e2a]' : ''
                      } ${isSelected ? 'bg-emerald-950/60' : ''}`}
                    >
                      <td className="py-2 px-3 font-bold text-white font-mono">
                        {p.purchase_number}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-[#a0c4c0]">
                        {fmtLkr(p.grand_total)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-[#8fa89e]">
                        {fmtLkr(p.paid_amount)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-amber-300">
                        {fmtLkr(p.balance_amount)}
                      </td>
                    </tr>
                  )
                })}
                {outstandingPurchases.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-[#7aa5a0]">
                      No open purchase bills for this supplier (payment applies to general account).
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="bg-[#06221f] border-t border-[#164e48] font-bold">
                  <td colSpan={3} className="py-2 px-3 text-right text-[#a0c4c0]">
                    Total Outstanding
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-white">
                    {fmtLkr(purchasesOutstandingSum || totalOutstandingTarget)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
