export const AGENT_SESSION_QUOTA_PROTECTION_COPY = {
  usageReserveReached:
    '{{agent}} quota protection is active: 5-hour or weekly remaining usage is 1% or less. Continue after usage resets or switch accounts.',
  usageCheckFailed: "Couldn't verify {{agent}} account usage. Refresh account usage and try again."
} as const
