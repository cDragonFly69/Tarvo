import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadRustInprocessModule } from '../../../../src/main/rust-runtime/rust-inprocess-module'

// Production entries load this before any synchronous Rust call; suites skip those entries.
const modulePath = join(process.cwd(), 'native/tavro-rust/.build/wasm/tavro-rust-inprocess.wasm')
if (existsSync(modulePath)) {
  await loadRustInprocessModule(modulePath)
}
