<script lang="ts">
    import { onDestroy } from 'svelte'
    import { language } from 'src/lang'
    import { DynamicGUI } from 'src/ts/stores.svelte'
    import { limitSideBarWidth, saveSideBarWidth, sideBarWidth } from 'src/ts/gui/sideBarWidth'

    // The panel that gets the width, and the width of the whole sidebar, whose
    // right edge this sits on.
    let { panel, slotWidth }: { panel: HTMLElement | undefined, slotWidth: number } = $props()

    let dragging = $state(false)
    let startX = 0
    let startWidth = 0
    let frame = 0
    let next: number | null = null

    const limit = (width: number) => limitSideBarWidth(width, panel.getBoundingClientRect().left, window.innerWidth, !$DynamicGUI)

    function onpointerdown(e: PointerEvent & { currentTarget: HTMLElement }) {
        if (e.button !== 0 || !panel || dragging) {
            return
        }
        e.currentTarget.setPointerCapture(e.pointerId)
        dragging = true
        startX = e.clientX
        startWidth = panel.getBoundingClientRect().width
        next = null
    }

    function onpointermove(e: PointerEvent) {
        if (!dragging) {
            return
        }
        next = limit(startWidth + e.clientX - startX)
        // The chat is laid out again for each width, so at most once a frame.
        frame ||= requestAnimationFrame(() => {
            frame = 0
            $sideBarWidth = next
        })
    }

    function stop() {
        if (!dragging) {
            return
        }
        dragging = false
        cancelAnimationFrame(frame)
        frame = 0
        if (next !== null) {
            saveSideBarWidth(next)
        }
    }

    function onkeydown(e: KeyboardEvent) {
        const step = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0
        if (step && panel) {
            e.preventDefault()
            e.stopPropagation()
            saveSideBarWidth(limit(panel.getBoundingClientRect().width + step))
        }
    }

    onDestroy(() => cancelAnimationFrame(frame))
</script>

<!-- Outside the panel, which scrolls and has its scrollbar at this edge. -->
<div class="{$DynamicGUI ? 'absolute top-0' : 'relative'} w-0 h-full shrink-0 z-20" style:left={$DynamicGUI ? `${slotWidth}px` : undefined}>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
        class="group absolute inset-y-0 left-0 flex items-center cursor-col-resize touch-none select-none outline-hidden {$DynamicGUI ? 'w-5' : 'w-2'}"
        role="separator"
        aria-orientation="vertical"
        aria-label={language.sideBarResize}
        aria-valuenow={$sideBarWidth ?? undefined}
        title={language.sideBarResize}
        tabindex="0"
        {onpointerdown}
        {onpointermove}
        onpointerup={stop}
        onpointercancel={stop}
        ondblclick={() => saveSideBarWidth(null)}
        {onkeydown}
    >
        <div class="absolute inset-y-0 left-0 w-0.5 transition-colors group-hover:bg-primary group-focus-visible:bg-primary" class:bg-primary={dragging}></div>
        {#if $DynamicGUI}
            <!-- There is no hover on a touch screen to find the edge with. -->
            <div class="ml-1.5 h-10 w-1 rounded-full bg-textcolor2" class:bg-primary={dragging}></div>
        {/if}
    </div>
</div>
