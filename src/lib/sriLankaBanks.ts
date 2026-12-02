// Sri Lankan MICR Cheque Bank Codes & Validation
// Aligned with Shayan Kids Care payable cheque specification (XXXXXX-XXXX-XXX, 13 digits)

export const APPROVED_BANK_CODES: Record<string, string> = {
  '7852': 'Alliance Finance Company PLC',
  '7463': 'Amana Bank PLC',
  '7472': 'Axis Bank',
  '7010': 'Bank of Ceylon',
  '7481': 'Cargills Bank Limited',
  '8004': 'Central Bank of Sri Lanka',
  '7825': 'Central Finance PLC',
  '7047': 'Citi Bank',
  '7746': 'Citizen Development Business Finance PLC',
  '7056': 'Commercial Bank PLC',
  '7870': 'Commercial Credit & Finance PLC',
  '7807': 'Commercial Leasing and Finance',
  '7205': 'Deutsche Bank',
  '7454': 'DFCC Bank PLC',
  '7074': 'Habib Bank Ltd',
  '7083': 'Hatton National Bank PLC',
  '7737': 'HDFC Bank',
  '7092': 'Hongkong Shanghai Bank',
  '7384': 'ICICI Bank Ltd',
  '7108': 'Indian Bank',
  '7117': 'Indian Overseas Bank',
  '7834': 'Kanrich Finance Limited',
  '7861': 'Lanka Orix Finance PLC',
  '7773': 'LB Finance PLC',
  '7269': 'MCB Bank Ltd',
  '7913': 'Mercantile Investment and Finance PLC',
  '7898': 'Merchant Bank of Sri Lanka & Finance PLC',
  '7214': 'National Development Bank PLC',
  '7719': 'National Savings Bank',
  '7162': 'Nations Trust Bank PLC',
  '7311': 'Pan Asia Banking Corporation PLC',
  '7135': 'Peoples Bank',
  '7922': "People's Leasing & Finance PLC",
  '7296': 'Public Bank',
  '7755': 'Regional Development Bank',
  '7278': 'Sampath Bank PLC',
  '7728': 'Sanasa Development Bank',
  '7782': 'Senkadagala Finance PLC',
  '7287': 'Seylan Bank PLC',
  '7038': 'Standard Chartered Bank',
  '7144': 'State Bank of India',
  '7764': 'State Mortgage & Investment Bank',
  '7302': 'Union Bank of Colombo PLC',
  '7816': 'Vallibel Finance PLC',
}

// Alias preserved for any existing imports
export const SRI_LANKA_BANK_CODES = APPROVED_BANK_CODES

export const CHEQUE_FORMAT_RE = /^\d{6}-\d{4}-\d{3}$/

export function isChequeFormatValid(chequeNumber: string): boolean {
  return CHEQUE_FORMAT_RE.test(String(chequeNumber || '').trim())
}

export function extractBankCodeFromChequeNumber(chequeNumber: string): string {
  const digits = String(chequeNumber || '').replace(/\D/g, '')
  if (digits.length >= 10) {
    return digits.slice(6, 10)
  }
  const match = String(chequeNumber || '').trim().match(/^\d{6}-(\d{4})/)
  return match && match[1] ? match[1] : ''
}

export function lookupBankNameByCode(code: string): string {
  const clean = String(code || '').replace(/\D/g, '').trim()
  if (!clean) return ''
  return APPROVED_BANK_CODES[clean] || ''
}

export function isApprovedBankCode(code: string): boolean {
  const clean = String(code || '').replace(/\D/g, '').trim()
  return Boolean(clean && APPROVED_BANK_CODES[clean])
}

export interface ParsedChequeNumber {
  chequeNumber: string
  bankCode: string
  bankName: string
  digits: string
  isComplete: boolean
}

/**
 * Normalizes raw user input to the strict Sri Lankan 13-digit MICR format: XXXXXX-XXXX-XXX
 * and auto-extracts the 4-digit bank code (digits 7-10) + approved bank name.
 */
export function parseChequeNumberInput(rawValue: string): ParsedChequeNumber {
  const digits = String(rawValue || '').replace(/\D/g, '').slice(0, 13)
  let formatted = digits

  if (digits.length > 6 && digits.length <= 10) {
    formatted = `${digits.slice(0, 6)}-${digits.slice(6)}`
  } else if (digits.length > 10) {
    formatted = `${digits.slice(0, 6)}-${digits.slice(6, 10)}-${digits.slice(10, 13)}`
  }

  const bankCode = digits.length >= 10 ? digits.slice(6, 10) : ''
  const bankName = bankCode ? lookupBankNameByCode(bankCode) : ''

  return {
    chequeNumber: formatted,
    bankCode,
    bankName,
    digits,
    isComplete: digits.length === 13,
  }
}

export type ChequeValidationState = 'empty' | 'incomplete' | 'valid' | 'invalid_bank'

export interface ChequeNumberValidation {
  state: ChequeValidationState
  bankCode: string
  bankName: string
  message: string
}

export function getChequeNumberValidation(value: string): ChequeNumberValidation {
  const trimmed = String(value || '').trim()
  if (!trimmed) {
    return { state: 'empty', bankCode: '', bankName: '', message: '' }
  }

  const bankCode = extractBankCodeFromChequeNumber(trimmed)
  const bankName = lookupBankNameByCode(bankCode)

  if (!isChequeFormatValid(trimmed)) {
    return {
      state: 'incomplete',
      bankCode,
      bankName,
      message: 'Format: XXXXXX-XXXX-XXX (13 digits)',
    }
  }

  if (!isApprovedBankCode(bankCode)) {
    return {
      state: 'invalid_bank',
      bankCode,
      bankName: '',
      message: '❌ Invalid Bank Code',
    }
  }

  return {
    state: 'valid',
    bankCode,
    bankName,
    message: `✓ ${bankName}`,
  }
}

export function findDuplicateChequeNumbers(chequeNumbers: string[]): Set<string> {
  const seen = new Set<string>()
  const duplicates = new Set<string>()

  for (const raw of chequeNumbers) {
    const val = String(raw || '').trim()
    if (!val) continue
    if (seen.has(val)) {
      duplicates.add(val)
    } else {
      seen.add(val)
    }
  }

  return duplicates
}

export interface MinimalChequeLine {
  chequeDate: string
  chequeNumber: string
  amount: number
  bankCode: string
  bankName: string
}

export function isChequeLineValid(
  line: MinimalChequeLine,
  usedChequeNumbers?: Set<string>
): boolean {
  const chqNo = String(line.chequeNumber || '').trim()
  if (!line.chequeDate) return false
  if (!isChequeFormatValid(chqNo)) return false
  const bankCode = line.bankCode || extractBankCodeFromChequeNumber(chqNo)
  if (!isApprovedBankCode(bankCode)) return false
  if (!(Number(line.amount) > 0)) return false
  if (usedChequeNumbers && usedChequeNumbers.has(chqNo)) return false
  return true
}

export function validateChequeLines(
  lines: MinimalChequeLine[],
  usedChequeNumbers?: Set<string>
): { valid: boolean; error?: string } {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { valid: false, error: 'Please add at least one cheque.' }
  }

  const dupesInForm = findDuplicateChequeNumbers(lines.map((l) => l.chequeNumber))
  if (dupesInForm.size > 0) {
    return {
      valid: false,
      error: `Duplicate cheque number: ${Array.from(dupesInForm).join(', ')}. You cannot add multiple cheques with the same number.`,
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const chqNo = String(line.chequeNumber || '').trim()
    const numLabel = `Cheque #${i + 1}`

    if (!line.chequeDate) {
      return { valid: false, error: `Please enter Cheque Date for ${numLabel}.` }
    }
    if (!isChequeFormatValid(chqNo)) {
      return {
        valid: false,
        error: `Cheque number must follow format XXXXXX-XXXX-XXX (13 digits) for ${numLabel}.`,
      }
    }
    const bankCode = line.bankCode || extractBankCodeFromChequeNumber(chqNo)
    if (!isApprovedBankCode(bankCode)) {
      return {
        valid: false,
        error: `Invalid or unrecognized bank code (${bankCode || '?'}) in ${numLabel}.`,
      }
    }
    if (!(Number(line.amount) > 0)) {
      return { valid: false, error: `Cheque amount must be greater than 0 for ${numLabel}.` }
    }
    if (usedChequeNumbers && usedChequeNumbers.has(chqNo)) {
      return {
        valid: false,
        error: `Cheque number already used: ${chqNo}. A cheque with this number has already been recorded and cannot be reused.`,
      }
    }
  }

  return { valid: true }
}
