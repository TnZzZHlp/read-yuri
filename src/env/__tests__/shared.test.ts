import { describe, expect, it } from "vitest"
import { z } from "zod"
import {
  createExtensionClientEnvSchema,
  LOCAL_EXTENSION_ENV_DEFAULTS,
  PRODUCTION_EXTENSION_ENV_DEFAULTS,
  resolveExtensionEnv,
} from "../shared"

const PRODUCTION_REQUIRED_ENV = {
  WXT_GOOGLE_CLIENT_ID: "test-google-client-id",
} as const

function parseResolvedExtensionEnv(
  rawEnv: Record<string, string | boolean | undefined>,
  isProd = false,
  skipRequiredProductionEnv = false,
) {
  return z
    .object(createExtensionClientEnvSchema(isProd, skipRequiredProductionEnv))
    .parse(resolveExtensionEnv(rawEnv))
}

describe("extension env resolution", () => {
  it("uses production defaults when local packages are disabled", () => {
    expect(resolveExtensionEnv({})).toEqual(PRODUCTION_EXTENSION_ENV_DEFAULTS)
    expect(
      resolveExtensionEnv({
        WXT_USE_LOCAL_PACKAGES: "false",
      }),
    ).toMatchObject({
      ...PRODUCTION_EXTENSION_ENV_DEFAULTS,
      WXT_USE_LOCAL_PACKAGES: "false",
    })
  })

  it("uses localhost defaults when local packages are enabled", () => {
    expect(
      resolveExtensionEnv({
        WXT_USE_LOCAL_PACKAGES: "true",
      }),
    ).toMatchObject({
      ...LOCAL_EXTENSION_ENV_DEFAULTS,
      WXT_USE_LOCAL_PACKAGES: "true",
    })
  })

  it("lets explicit env vars override the selected defaults", () => {
    expect(
      resolveExtensionEnv({
        WXT_USE_LOCAL_PACKAGES: "true",
        WXT_WEBSITE_URL: "https://preview.readfrog.app",
      }),
    ).toMatchObject({
      ...LOCAL_EXTENSION_ENV_DEFAULTS,
      WXT_USE_LOCAL_PACKAGES: "true",
      WXT_WEBSITE_URL: "https://preview.readfrog.app",
    })
  })

  it("passes through unrelated env vars untouched", () => {
    expect(
      resolveExtensionEnv({
        WXT_GOOGLE_CLIENT_ID: "test-google-client-id",
      }),
    ).toMatchObject({
      ...PRODUCTION_EXTENSION_ENV_DEFAULTS,
      WXT_GOOGLE_CLIENT_ID: "test-google-client-id",
    })
  })
})

describe("extension env parsing", () => {
  it("accepts canonical urls and origins", () => {
    expect(
      parseResolvedExtensionEnv({
        WXT_WEBSITE_URL: "https://www.readfrog.app",
        WXT_OFFICIAL_SITE_ORIGINS: "https://readfrog.app,https://www.readfrog.app",
      }),
    ).toEqual({
      WXT_WEBSITE_URL: "https://www.readfrog.app",
      WXT_OFFICIAL_SITE_ORIGINS: ["https://readfrog.app", "https://www.readfrog.app"],
      WXT_GOOGLE_CLIENT_ID: undefined,
    })
  })

  it("rejects urls with trailing slashes", () => {
    expect(() =>
      parseResolvedExtensionEnv({
        WXT_WEBSITE_URL: "https://www.readfrog.app/",
      }),
    ).toThrowError("must not end with a trailing slash")
  })

  it("requires Google env var when PROD is true", () => {
    expect(() => parseResolvedExtensionEnv({}, true)).toThrowError(
      "expected string, received undefined",
    )
  })

  it("accepts Google env var when PROD is true", () => {
    expect(
      parseResolvedExtensionEnv(
        {
          ...PRODUCTION_REQUIRED_ENV,
        },
        true,
      ),
    ).toEqual({
      WXT_WEBSITE_URL: PRODUCTION_EXTENSION_ENV_DEFAULTS.WXT_WEBSITE_URL,
      WXT_OFFICIAL_SITE_ORIGINS: ["https://readfrog.app", "https://www.readfrog.app"],
      WXT_GOOGLE_CLIENT_ID: PRODUCTION_REQUIRED_ENV.WXT_GOOGLE_CLIENT_ID,
    })
  })

  it("lets production parsing skip only the required Google env var", () => {
    expect(
      parseResolvedExtensionEnv(
        {
          WXT_OFFICIAL_SITE_ORIGINS: "https://readfrog.app,https://www.readfrog.app",
        },
        true,
        true,
      ),
    ).toEqual({
      WXT_WEBSITE_URL: PRODUCTION_EXTENSION_ENV_DEFAULTS.WXT_WEBSITE_URL,
      WXT_OFFICIAL_SITE_ORIGINS: ["https://readfrog.app", "https://www.readfrog.app"],
      WXT_GOOGLE_CLIENT_ID: undefined,
    })
  })

  it("parses WXT_USE_LOCAL_PACKAGES strictly with zod stringbool", () => {
    expect(
      resolveExtensionEnv({
        WXT_USE_LOCAL_PACKAGES: true,
      }),
    ).toMatchObject({
      ...LOCAL_EXTENSION_ENV_DEFAULTS,
      WXT_USE_LOCAL_PACKAGES: true,
    })

    expect(() =>
      resolveExtensionEnv({
        WXT_USE_LOCAL_PACKAGES: "yes",
      }),
    ).toThrowError(/Invalid/)
  })
})
