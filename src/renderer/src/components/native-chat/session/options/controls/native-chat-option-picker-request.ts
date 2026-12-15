/** One opening of the picker from the composer or a recovery action. */
export type NativeChatOptionPickerRequest = {
  id: string
  target?: 'providers'
  /** Drops the request once the picker has seen it, whether or not it could open. */
  consume: () => void
}
