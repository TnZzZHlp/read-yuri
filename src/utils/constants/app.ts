import { browser } from "#imports"

export const APP_NAME = "Read Yuri"
const manifest = browser.runtime.getManifest()
export const EXTENSION_VERSION = manifest.version

/** The address the popup and the options page both send users to. */
export const SUPPORT_EMAIL = "support@readfrog.app"
