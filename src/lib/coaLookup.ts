export interface CoaLike {
  id: string
  account_code: string
  account_name: string
  account_type?: string
  is_control_account?: boolean
}

export interface CoaMatchCriteria {
  codes?: string[]
  nameIncludes?: string[]
  accountTypes?: string[]
  controlAccount?: boolean
}

/**
 * Finds a Chart of Accounts entry by preferred account_code order first,
 * then by case-insensitive account_name substrings (optionally scoped by account_type / control flag).
 */
export function findAccount<T extends CoaLike>(
  coaList: readonly T[],
  criteria: CoaMatchCriteria
): T | undefined {
  const codes = criteria.codes ?? []
  for (const code of codes) {
    const byCode = coaList.find((a) => a.account_code === code)
    if (byCode) return byCode
  }

  const nameNeedles = (criteria.nameIncludes ?? []).map((n) => n.toLowerCase())
  if (nameNeedles.length > 0) {
    const byName = coaList.find((a) => {
      if (criteria.controlAccount !== undefined && a.is_control_account !== criteria.controlAccount) {
        return false
      }
      if (
        criteria.accountTypes &&
        criteria.accountTypes.length > 0 &&
        !criteria.accountTypes.includes(a.account_type ?? '')
      ) {
        return false
      }
      const lower = (a.account_name || '').toLowerCase()
      return nameNeedles.some((needle) => lower.includes(needle))
    })
    if (byName) return byName
  }

  if (criteria.accountTypes && criteria.accountTypes.length > 0) {
    return coaList.find((a) => criteria.accountTypes!.includes(a.account_type ?? ''))
  }

  return undefined
}
