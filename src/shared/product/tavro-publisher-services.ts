// Dravion does not use Tavro's telemetry or support uploads; GitHub app updates are enabled for Tarvo.
export const TAVRO_PUBLISHER_SERVICES_ENABLED: boolean = false
export const TAVRO_APP_UPDATES_ENABLED: boolean = true

export function requireTavroPublisherService(
  service: 'feedback' | 'diagnostics' | 'updates'
): void {
  if (service === 'updates') {
    if (!TAVRO_APP_UPDATES_ENABLED) {
      throw new Error(`Publisher ${service} service is disabled in Tavro.`)
    }
    return
  }
  if (!TAVRO_PUBLISHER_SERVICES_ENABLED) {
    throw new Error(`Publisher ${service} service is disabled in Tavro.`)
  }
}
