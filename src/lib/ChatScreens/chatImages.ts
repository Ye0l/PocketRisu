// Default behaviour of images in messages: a click opens them large, and they
// cannot be dragged. It works from the chat screen and leaves the images'
// markup, classes and attributes alone, which characters' scripts and styles
// rely on.

// Images that already do something when clicked. Keep in step with the cursor
// rule in styles.css.
const INTERACTIVE = 'a, button, label, summary, [risu-btn], [risu-trigger], [onclick], [tabindex], [role="button"]'

export type OpenedImage = { src: string; alt: string; width: number; height: number }

function messageImage(target: EventTarget | null): HTMLImageElement | null {
    return target instanceof HTMLImageElement && target.closest('.chattext, .chattext2') ? target : null
}

/** The image a click asks to see large, or null if the click is not for that. */
export function imageToOpen(e: MouseEvent): OpenedImage | null {
    const img = messageImage(e.target)
    // The placeholder of a hidden image shows nothing more when large.
    if (!img || img.hasAttribute('data-risu-hidden-image') || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
        return null
    }
    const src = img.currentSrc || img.src
    if (!src || !img.complete || img.naturalWidth === 0) {
        return null
    }
    // Up to the message only: what surrounds it is not the character's.
    const owner = img.closest(INTERACTIVE)
    if (owner && owner.closest('.chattext, .chattext2')) {
        return null
    }
    return { src, alt: img.alt, width: img.naturalWidth, height: img.naturalHeight }
}

/** Svelte action for the element that holds the messages. */
export function chatImages(node: HTMLElement, onOpen: (image: OpenedImage) => void) {
    const onClick = (e: MouseEvent) => {
        const image = imageToOpen(e)
        if (image) {
            onOpen(image)
        }
    }
    const onDragStart = (e: DragEvent) => {
        const img = messageImage(e.target)
        // `draggable="true"` was set on purpose.
        if (img && img.getAttribute('draggable') !== 'true') {
            e.preventDefault()
        }
    }
    node.addEventListener('click', onClick)
    node.addEventListener('dragstart', onDragStart)
    return {
        update(next: typeof onOpen) {
            onOpen = next
        },
        destroy() {
            node.removeEventListener('click', onClick)
            node.removeEventListener('dragstart', onDragStart)
        },
    }
}
