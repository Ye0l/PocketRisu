import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { themedManifest } = require('./web-manifest.cjs')

const json = JSON.stringify({ name: 'PocketRisu', theme_color: '#282a36' })

describe('themedManifest', () => {
    it('uses the color the app left in the cookie', () => {
        const result = JSON.parse(themedManifest(json, 'risu-session=abc; risu-theme-color=0D0D0D'))
        expect(result).toEqual({ name: 'PocketRisu', theme_color: '#0d0d0d', background_color: '#0d0d0d' })
    })

    it('leaves the manifest as it is without a valid color', () => {
        for (const cookie of [undefined, '', 'risu-session=abc', 'risu-theme-color=', 'risu-theme-color=red"}', 'x-risu-theme-color=0d0d0d']) {
            expect(themedManifest(json, cookie)).toBe(json)
        }
    })
})
