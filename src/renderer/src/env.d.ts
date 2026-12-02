import type { InhouseApi } from '../../shared/types'

declare global {
  interface Window {
    /** Exposed by the preload script. */
    inhouse: InhouseApi
  }
}
