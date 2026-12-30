import { homedir } from 'node:os'
import { migrateLegacyUserDataDirectory } from '../../../shared/product/migrate-product-data-directory'
import { dropOrcaEnvironment } from '../../../shared/product/product-environment'

/** Runs first at startup: an Orca installed beside Tavro must not reach its profile through links or variables. */
export function separateTavroFromOrca(): void {
  dropOrcaEnvironment(process.env)
  migrateLegacyUserDataDirectory({
    appDataPath: homedir(),
    directoryName: '.tavro',
    retiredAliasNames: ['.orca'],
    platform: process.platform
  })
}
