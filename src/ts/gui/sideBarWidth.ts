import { writable } from "svelte/store";

const STORAGE_KEY = 'risu-sidebar-width'

export const MIN_SIDEBAR_WIDTH = 220
/** What a docked sidebar leaves for the icon bar and the chat, in px. */
const DOCKED_REST = 440
/** What an overlaid sidebar leaves of the area that closes it, in px. */
const OVERLAY_REST = 32

function load(): number | null {
    try {
        const width = Number(localStorage.getItem(STORAGE_KEY))
        return width >= MIN_SIDEBAR_WIDTH ? width : null
    } catch {
        return null
    }
}

/**
 * The width the sidebar was dragged to, in px; null while it has the width of
 * the sidebar size setting. Kept per device, since a width that suits a
 * desktop does not suit a phone.
 */
export const sideBarWidth = writable<number | null>(load())

/** For the end of a drag; until then only the store is set. */
export function saveSideBarWidth(width: number | null) {
    sideBarWidth.set(width)
    try {
        if (width === null) {
            localStorage.removeItem(STORAGE_KEY)
        } else {
            localStorage.setItem(STORAGE_KEY, String(width))
        }
    } catch { }
}

/** `left` is where the sidebar starts, right of the icon bar. */
export function limitSideBarWidth(width: number, left: number, windowWidth: number, docked: boolean): number {
    const max = docked ? windowWidth - DOCKED_REST : windowWidth - left - OVERLAY_REST
    return Math.round(Math.max(MIN_SIDEBAR_WIDTH, Math.min(max, width)))
}

/** The CSS width, which also fits a window that became smaller since the drag. */
export function sideBarCssWidth(width: number, docked: boolean): string {
    return docked ? `max(${MIN_SIDEBAR_WIDTH}px, min(${width}px, 100vw - ${DOCKED_REST}px))` : `${width}px`
}
