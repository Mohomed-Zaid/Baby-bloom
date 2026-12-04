import { create } from 'zustand'

interface UiStore {
  sidebarCollapsed: boolean
  mobileSidebarOpen: boolean
  postCloseShiftReportOpen: boolean
  toggleSidebar: () => void
  setMobileSidebarOpen: (open: boolean) => void
  setPostCloseShiftReportOpen: (open: boolean) => void
}

export const useUiStore = create<UiStore>((set) => ({
  sidebarCollapsed: false,
  mobileSidebarOpen: false,
  postCloseShiftReportOpen: false,
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setMobileSidebarOpen: (mobileSidebarOpen) => set({ mobileSidebarOpen }),
  setPostCloseShiftReportOpen: (postCloseShiftReportOpen) => set({ postCloseShiftReportOpen }),
}))