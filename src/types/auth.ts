export interface AuthUser {
  id: string
  displayName: string
  email: string
  permissions: string[]
  role?: string
  branchId?: string
  branchName?: string
}

export interface AuthState {
  user: AuthUser | null
  isAuthenticated: boolean
}