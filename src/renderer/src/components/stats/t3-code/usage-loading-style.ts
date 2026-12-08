import { cn } from '@/lib/class-names'

export function usageFigureClass(loading: boolean) {
  return cn('transition-opacity', loading && 'opacity-40 delay-150')
}
