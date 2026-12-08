export type DualMascotStageState = {
  camp?: string
  mascot?: string | false
  streaming?: boolean
  streamTier?: number
  hasError?: boolean
  yieldMode?: string
  leapOffsetY?: number
  popoverRightWidth?: number
  leftReserveWidth?: number
  rightReserveWidth?: number
  miniPileEnabled?: boolean
  quadEnabled?: boolean
  orchestrator?: boolean
  reducedMotion?: boolean
  winter?: boolean
}

export type DualMascotStageHandle = {
  setState: (next: DualMascotStageState) => void
  notify?: (event: string, payload?: Record<string, unknown>) => void
  onUserType?: (text?: string) => void
  poke?: (id?: string) => void
  feed?: (id?: string, item?: string) => boolean
  setHabitatPreview?: (mode?: string) => string
  park?: (on?: boolean) => void
  resume?: () => void
  dispose: () => void
  destroy: () => void
}

export function mountDualMascotStage(
  hostEl: HTMLElement,
  options: DualMascotStageState & {
    installHeartbeat: (run: () => void, intervalMs: number) => () => void
  }
): DualMascotStageHandle | null
