/**
 * Bounded V8 heap for utility processes that host worker threads. The Electron default (~4 GB
 * old space) lets idle reader isolates keep large committed pages; 512 MB old space plus an 8 MB
 * semi-space still fits a 64 MB chat reply and releases idle pages sooner. --expose_gc lets the
 * idle sweep run without a separate flag path.
 */
export const UTILITY_WORKER_HOST_JS_FLAGS =
  '--max-old-space-size=512 --max-semi-space-size=8 --expose_gc'
export const UTILITY_WORKER_HOST_EXEC_ARGV = [`--js-flags=${UTILITY_WORKER_HOST_JS_FLAGS}`]
/** Quiet window before a hosted isolate collects its transient heap. */
export const UTILITY_WORKER_IDLE_GC_DELAY_MS = 10_000
