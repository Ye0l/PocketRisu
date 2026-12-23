import { describe, expect, it } from 'vitest'
import { systemBarColor } from './systemBarColor'

describe('systemBarColor', () => {
    const scheme = { bgcolor: '#282a36', darkbg: '#21222c' }

    it('matches the chat background of each theme', () => {
        expect(systemBarColor(scheme, '')).toBe('#23242f')
        expect(systemBarColor(scheme, 'waifu')).toBe('#282a36')
        expect(systemBarColor({ bgcolor: '#FFF', darkbg: 'gray' }, '')).toBe('#ffffff')
    })

    it('has no color for one that is not hex', () => {
        expect(systemBarColor({ bgcolor: 'rgb(0,0,0)', darkbg: '#000000' }, '')).toBeNull()
    })
})
