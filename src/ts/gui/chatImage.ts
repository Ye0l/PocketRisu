import type { Database } from '../storage/database.svelte'

/**
 * How large images in messages are shown.
 * auto: large, but never more than about half the screen high.
 * percent / height / rem: at most that much of the chat's width, of the
 * screen's height, or that many rem. none: as wide as the chat allows.
 */
export type ChatImageSize = 'auto' | 'percent' | 'height' | 'rem' | 'none'
export type ChatImageAlign = 'left' | 'center' | 'right'

export const DEFAULT_IMAGE_REM = 24

/** The size mode for settings saved when `assetWidth` was the only option. */
export function imageSizeFromAssetWidth(assetWidth: number | undefined): ChatImageSize {
    return assetWidth !== undefined && assetWidth !== null && assetWidth >= 0 ? 'rem' : 'auto'
}

type ImageSettings = Pick<Database, 'chatImageSize' | 'chatImagePercent' | 'chatImageHeight' | 'assetWidth'>

/** The limits styles.css applies, or null to leave the images as they are. */
export function chatImageLimits(db: ImageSettings): { width: string; height: string } | null {
    switch (db.chatImageSize) {
        case 'auto':
            return { width: '36rem', height: 'min(60svh, 36rem)' }
        case 'percent':
            return { width: `${db.chatImagePercent}%`, height: '100000px' }
        case 'height':
            return { width: '100%', height: `${db.chatImageHeight}svh` }
        case 'rem':
            // 0 hides the assets, which the parser does.
            return db.assetWidth > 0 ? { width: `${db.assetWidth}rem`, height: '100000px' } : null
        default:
            return null
    }
}
