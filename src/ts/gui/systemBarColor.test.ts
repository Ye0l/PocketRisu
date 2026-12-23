import { describe, expect, it } from 'vitest'
import { systemBarColor } from './systemBarColor'

describe('systemBarColor', () => {
    it('writes a hex color with six digits', () => {
        expect(systemBarColor('#0D0D0D')).toBe('#0d0d0d')
        expect(systemBarColor('#FfF')).toBe('#ffffff')
    })

    it('has no color for one that is not hex', () => {
        for (const color of ['rgb(0,0,0)', 'gray', '#12345', '', undefined]) {
            expect(systemBarColor(color as string)).toBeNull()
        }
    })
})
