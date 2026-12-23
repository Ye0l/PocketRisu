import type { ColorScheme } from './colorscheme'

function parseHex(color: string): number[] | null {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color?.trim() ?? '')?.[1]
    if (!hex) {
        return null
    }
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16))
}

/**
 * The background at the edges of the chat as '#rrggbb', for the bars the
 * system draws around it. The standard theme mixes it from two colors
 * (nodeonly-standard.css); the others use the background color.
 */
export function systemBarColor(scheme: Pick<ColorScheme, 'bgcolor' | 'darkbg'>, theme: string): string | null {
    const bg = parseHex(scheme.bgcolor)
    const dark = parseHex(scheme.darkbg)
    if (!bg) {
        return null
    }
    const mixed = theme === '' && dark ? bg.map((v, i) => Math.round(v * 0.25 + dark[i] * 0.75)) : bg
    return '#' + mixed.map((v) => v.toString(16).padStart(2, '0')).join('')
}
