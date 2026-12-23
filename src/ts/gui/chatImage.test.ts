import { describe, expect, it } from 'vitest'
import { chatImageLimits, imageSizeFromAssetWidth } from './chatImage'

describe('imageSizeFromAssetWidth', () => {
    it('keeps a chosen width and turns the old default into auto', () => {
        expect(imageSizeFromAssetWidth(20)).toBe('rem')
        expect(imageSizeFromAssetWidth(0)).toBe('rem')
        expect(imageSizeFromAssetWidth(-1)).toBe('auto')
        expect(imageSizeFromAssetWidth(undefined)).toBe('auto')
    })
})

describe('chatImageLimits', () => {
    const base = { chatImagePercent: 70, chatImageHeight: 50, assetWidth: 20 }

    it('limits the side the mode is about', () => {
        expect(chatImageLimits({ ...base, chatImageSize: 'percent' })?.width).toBe('70%')
        expect(chatImageLimits({ ...base, chatImageSize: 'height' })?.height).toBe('50svh')
        expect(chatImageLimits({ ...base, chatImageSize: 'rem' })?.width).toBe('20rem')
    })

    it('leaves images alone without a limit', () => {
        expect(chatImageLimits({ ...base, chatImageSize: 'none' })).toBeNull()
        expect(chatImageLimits({ ...base, chatImageSize: 'rem', assetWidth: 0 })).toBeNull()
    })
})
