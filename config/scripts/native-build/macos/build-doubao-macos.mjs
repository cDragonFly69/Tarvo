import { buildSwiftCliHelper } from './swift-cli-helper-macos.mjs'

buildSwiftCliHelper({
  nativeDir: 'doubao-macos',
  executable: 'tavro-doubao-bridge',
  minimumMacOS: '13.0',
  argv: process.argv.slice(2)
})
