import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

// Only used by these tests
const vapid = {
  kty: 'EC',
  crv: 'P-256',
  x: '_jP0qw3qcZFNtVgj9ztUlI9BMG2SBzLbuaWaUyhkgiA',
  y: 'Dll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
}

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          PEPPER: 'test-pepper',
          VAPID_KEY: JSON.stringify(vapid),
          VAPID_CONTACT: 'mailto:test@example.com',
          ANDROID_KEYS: 'dGVzdC1jZXJ0',
          MIGRATIONS: await readD1Migrations('server/migrations'),
        },
      },
    }),
  ],
  // Loading the WebAuthn library takes a while
  test: { include: ['tests/server/**/*.test.ts'], setupFiles: ['tests/server/setup.ts'], testTimeout: 20_000 },
}))
