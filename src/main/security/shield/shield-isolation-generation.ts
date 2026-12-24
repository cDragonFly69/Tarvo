// Monotonic counter bumped whenever Shield's effective isolation mode changes (host <-> container
// or tier change). Sessions record the generation they launched under so idle sessions recycle
// immediately and busy sessions recycle before their next turn.

let shieldIsolationGeneration = 0

export function currentShieldIsolationGeneration(): number {
  return shieldIsolationGeneration
}

export function bumpShieldIsolationGeneration(): number {
  shieldIsolationGeneration += 1
  return shieldIsolationGeneration
}

export function resetShieldIsolationGenerationForTests(): void {
  shieldIsolationGeneration = 0
}
