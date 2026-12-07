export function sessionKeyBytes(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value) < 32) {
    throw new Error('AUTH_SESSION_KEY must contain at least 32 bytes')
  }
  return Buffer.from(value)
}
