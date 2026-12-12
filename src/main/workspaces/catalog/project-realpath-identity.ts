import { findProjectAtSameRealPathViaRust } from './rust-workspace-catalog-client'

/** Resolve symlink aliases so the same checkout cannot be registered twice. */
export async function findProjectAtSameRealPath<T extends { path: string }>(
  projects: readonly T[],
  path: string
): Promise<T | null> {
  return findProjectAtSameRealPathViaRust(projects, path)
}
