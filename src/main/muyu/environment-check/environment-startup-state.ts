/**
 * 复刻 Muyu 的启动确认门禁（A.P / A.I）：确认进入的时间与"下次启动不再检测"。
 * 落盘在 ~/.tavro/environment-check/startup-confirm.json。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export type MuyuStartupConfirmState = { confirmedAt: number | null; skipNextLaunch: boolean }

function confirmFile(): string {
  const root = process.env.TAVRO_ENVIRONMENT_CHECK_STATE_DIR?.trim()
    ? process.env.TAVRO_ENVIRONMENT_CHECK_STATE_DIR.trim()
    : join(homedir(), '.tavro', 'environment-check')
  return join(root, 'startup-confirm.json')
}

export async function readStartupConfirmState(): Promise<MuyuStartupConfirmState> {
  try {
    const raw = await readFile(confirmFile(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<MuyuStartupConfirmState>
    return {
      confirmedAt: typeof parsed.confirmedAt === 'number' ? parsed.confirmedAt : null,
      skipNextLaunch: parsed.skipNextLaunch === true
    }
  } catch {
    return { confirmedAt: null, skipNextLaunch: false }
  }
}

export async function writeStartupConfirmState(state: MuyuStartupConfirmState): Promise<void> {
  try {
    await mkdir(dirname(confirmFile()), { recursive: true })
    await writeFile(confirmFile(), JSON.stringify(state), 'utf8')
  } catch {
    // 落盘失败不阻塞启动流程。
  }
}

export async function confirmEnvironmentCheck(): Promise<boolean> {
  const state = await readStartupConfirmState()
  await writeStartupConfirmState({ ...state, confirmedAt: Date.now() })
  return true
}

export async function isEnvironmentCheckConfirmed(): Promise<boolean> {
  return (await readStartupConfirmState()).confirmedAt !== null
}

export async function setSkipNextLaunch(skip: boolean): Promise<void> {
  const state = await readStartupConfirmState()
  await writeStartupConfirmState({ ...state, skipNextLaunch: skip })
}
