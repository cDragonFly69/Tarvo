import { app, BrowserWindow, net, session } from 'electron'
import { writeFile } from 'node:fs/promises'
import { readAntigravityMacOSCredential } from '../../../../src/main/antigravity/native-macos-credentials'
import { fetchGoogleIdentity } from '../../../../src/main/antigravity/google-userinfo-identity'
import { setMainHttpClient } from '../../../../src/main/network/http-client'

export async function verifyLiveProfile(output: string, dependencyCheckOnly: boolean) {
  const receipt: Record<string, unknown> = {
    readOnly: true,
    realGoogleRequest: false,
    credentialRead: false,
    dependencyCheckOnly
  }
  try {
    await app.whenReady()
    receipt.dependenciesLoaded = true
    if (dependencyCheckOnly) {
      receipt.windowCount = BrowserWindow.getAllWindows().length
      receipt.passed = receipt.windowCount === 0
      return
    }
    setMainHttpClient({
      fetch: (url, init) => net.fetch(url, init),
      proxySession: () => session.defaultSession
    })
    receipt.credentialRead = true
    const credential = await readAntigravityMacOSCredential()
    receipt.signedIn = credential !== null
    if (!credential) {
      throw new Error('No current Antigravity credential')
    }
    receipt.tokenHasPhoto = Boolean(credential.identity?.avatarUrl)
    receipt.realGoogleRequest = true
    const identity = await fetchGoogleIdentity(credential.accessToken)
    receipt.hasAvatar = Boolean(identity.avatarUrl)
    receipt.subjectMatchesToken = credential.identity
      ? credential.identity.subject === identity.subject
      : null
    if (identity.avatarUrl) {
      receipt.avatarHost = new URL(identity.avatarUrl).hostname
      const image = await net.fetch(identity.avatarUrl, {
        redirect: 'error',
        signal: AbortSignal.timeout(10_000)
      })
      receipt.imageStatus = image.status
      receipt.imageType = image.headers.get('content-type')
      await image.body?.cancel()
    }
    receipt.passed = Boolean(identity.avatarUrl) && receipt.imageStatus === 200
  } catch (cause) {
    receipt.passed = false
    receipt.error = cause instanceof Error ? cause.message : 'Profile verification failed'
  } finally {
    setMainHttpClient(null)
    await writeFile(output, `${JSON.stringify(receipt, null, 2)}\n`)
    console.log(JSON.stringify(receipt))
    app.exit(receipt.passed ? 0 : 1)
  }
}
