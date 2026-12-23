/**
 * A background color as '#rrggbb', for the bars the system draws around the
 * app; null if it is not a hex color.
 */
export function systemBarColor(background: string): string | null {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(background?.trim() ?? '')?.[1].toLowerCase()
    if (!hex) {
        return null
    }
    return '#' + (hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex)
}
