import { useAppStore } from '@/store'

export function useCompactTopBar(): boolean {
  return useAppStore((s) => s.settings?.topBarStyle !== 'tabs')
}
