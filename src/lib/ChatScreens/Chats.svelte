<script module lang="ts">
    // Remember loaded image aspect ratios and rendered heights across chat
    // switches so repeated <img> tags reserve their actual layout box even
    // when styled with `max-height: 30vh!important` and no width/height attrs.
    const imgLayoutCache = new Map<string, { ratio: string; height: number }>();

    function imgCacheKey(src: string, containerWidth: number) {
        const bucket = containerWidth > 0 ? Math.round(containerWidth / 32) * 32 : 0;
        return `${bucket}|${src}`;
    }

    function rememberImgAspect(img: HTMLImageElement, containerWidth = 0) {
        if (img.dataset.cachedAspect) {
            img.style.aspectRatio = '';
            img.style.removeProperty('--image-reserved');
            delete img.dataset.cachedAspect;
        }
        if (img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
        const ratio = `${img.naturalWidth} / ${img.naturalHeight}`;
        const renderedHeight = Math.round(img.getBoundingClientRect().height);
        const src = img.getAttribute('src');
        const current = img.currentSrc;
        if (imgLayoutCache.size > 2000) {
            imgLayoutCache.clear();
        }
        const entry = { ratio, height: renderedHeight > 0 ? renderedHeight : 0 };
        if (src) imgLayoutCache.set(imgCacheKey(src, containerWidth), entry);
        if (current && current !== src) imgLayoutCache.set(imgCacheKey(current, containerWidth), entry);
    }

    function applyCachedImgAspect(img: HTMLImageElement, containerWidth = 0) {
        if (img.hasAttribute('width') || img.hasAttribute('height')) {
            return;
        }
        if ((img.style.aspectRatio || img.style.minHeight) && !img.dataset.cachedAspect) {
            return;
        }
        const current = img.currentSrc;
        const src = img.getAttribute('src');
        const cached = (current && imgLayoutCache.get(imgCacheKey(current, containerWidth)))
            || (src && imgLayoutCache.get(imgCacheKey(src, containerWidth)));
        if (cached) {
            img.style.aspectRatio = cached.ratio;
            if (cached.height > 0) {
                // Not as an inline height: that is how the image size rules in
                // styles.css tell a size the author chose.
                img.style.setProperty('--image-reserved', `${cached.height}px`);
            }
            img.dataset.cachedAspect = '1';
        } else if (img.dataset.cachedAspect) {
            img.style.aspectRatio = '';
            img.style.removeProperty('--image-reserved');
            delete img.dataset.cachedAspect;
        }
    }
</script>

<script lang="ts">
    import type { character, Message, MessageGenerationInfo, StreamingDisplayOptimizationMode } from 'src/ts/storage/database.svelte';
    import { mount, onDestroy, unmount } from 'svelte';
    import Chat from './Chat.svelte';
    import { getCharImage } from 'src/ts/characters';
    import { createSimpleCharacter, DBState, selectedCharID, ReloadChatPointer } from 'src/ts/stores.svelte';
    import { chatFoldedStateMessageIndex } from 'src/ts/globalApi.svelte';
    import { get } from 'svelte/store';
    import { lastScrollRequestAt, scrollWithinContainer } from './scrollWithin';
    import { captureScrollAnchor, restoreScrollAnchor, settleUserScroll, wasPulledUp, type ScrollAnchor } from './scrollAnchor';
    
    const getCurrentChatRoomId = () => {
        const charId = get(selectedCharID);
        if (charId < 0) return null;
        const char = DBState.db.characters[charId];
        if (!char) return null;
        return char.chats?.[char.chatPage]?.id ?? null;
    };

    let {
        messages,
        currentCharacter,
        onReroll,
        onNextSwipe = () => {},
        unReroll,
        onDeleteSwipe = () => {},
        currentUsername,
        userIcon,
        loadPages,
        userIconPortrait,
        progressive = false,
        pageIndex = -1,
        pageStart = 0,
        pageEnd = -1,
        pageFollow = false,
        pageFit = false,
        onShowLatest = () => {},
        hasNewUnreadMessage = $bindable(false)
    }:{
        messages: Message[]
        currentCharacter: character
        onReroll: () => void
        onNextSwipe?: () => void
        unReroll: () => void
        onDeleteSwipe?: () => void
        currentUsername: string
        userIcon: string
        loadPages: number
        userIconPortrait?: boolean
        /**
         * Mount new messages a few per frame instead of all at once, and skip
         * rendering work for messages far outside the view. Messages are never
         * unmounted for it, so what scripts did to them stays.
         */
        progressive?: boolean
        /** Page view: only the messages of this page are shown. -1: off. */
        pageIndex?: number
        pageStart?: number
        pageEnd?: number
        /** The page was opened to follow new text, so it opens at its bottom. */
        pageFollow?: boolean
        /** The page is cut to the screen (ChatFitView), which places it. */
        pageFit?: boolean
        onShowLatest?: () => void
        hasNewUnreadMessage?: boolean
    } = $props();

    let chatBody: HTMLDivElement;
    let hashes: Set<number> = new Set();
    type ChatInstance = {
        updateStreamingDisplay?: (state: {
            isOptimizedStreamingMessage: boolean
            streamingOptimizationMode: StreamingDisplayOptimizationMode
            rawStreamingText: string
            message?: string
            messageGenerationInfo?: MessageGenerationInfo | null
            isStreaming: boolean
        }) => void
        updateRerollTarget?: (state: {
            rerollIcon: boolean|'dynamic'|'force'
            onNextSwipe: () => void
            onDeleteSwipe: () => void
            currentPage: number
            totalPages: number
        }) => void
    }
    let mountInstances: Map<number, ChatInstance> = new Map();
    let mountElements: Map<number, HTMLDivElement> = new Map();
    let activeStreamingMount: {
        hash: number
        baseKey: string
        idx: number
        chatRoomId: string | null
    } | null = null;

    // ─── Progressive rendering ──────────────────────────────────────────────
    // Mounting a message runs its whole display pipeline (scripts, markdown,
    // assets). Loading a page of older messages did all of them in one task,
    // which stalls scrolling; with `progressive` they are spread over frames,
    // newest first. Older messages are added above the view; scroll anchoring
    // keeps it in place (see scrollAnchor.ts).
    // A mount's own time is only part of its cost: its display pipeline and
    // the style and layout for its DOM follow in the same task. So besides
    // the time budget, a frame takes at most a couple of new messages.
    const MOUNT_BUDGET_MS = 6
    const MOUNTS_PER_FRAME = 2
    let pendingFrame = 0
    let hasDeferredMounts = false

    // Nothing is added while the chat is being scrolled (a finger on it, or
    // a fling still moving it): content inserted above the view mid-fling can
    // knock the fling off course on mobile, and the work would compete with
    // scrolling frames. Pending messages mount once it has come to rest.
    const SCROLL_IDLE_MS = 150
    let lastScrollAt = 0
    let touchActive = false
    let scrollWatchTarget: HTMLElement | null = null
    const trackedTouchTargets = new Set<EventTarget>()
    let currentAnchor: ScrollAnchor | null = null
    let isAdjustingScroll = false
    let expectedScrollTop: number | null = null
    let userScrolledSinceNewMessage = false
    let autoScrollTimer: ReturnType<typeof setTimeout> | null = null

    // A wheel turned up at the bottom: the scroll animation is about to start,
    // and following new text now would cancel it.
    const LEAVE_BOTTOM_MS = 300
    let leavingBottomTimer: ReturnType<typeof setTimeout> | null = null

    function setLeavingBottom(on: boolean) {
        if(leavingBottomTimer !== null){
            clearTimeout(leavingBottomTimer)
            leavingBottomTimer = null
        }
        if(on){
            leavingBottomTimer = setTimeout(() => {
                leavingBottomTimer = null
                refreshScrollAnchor()
            }, LEAVE_BOTTOM_MS)
        }
    }

    // A page that was turned to opens at its top and stays there while its
    // messages render, until something scrolls it.
    let pageTopHeld = false

    function holdPageTop() {
        if(pageTopHeld && scrollWatchTarget && scrollWatchTarget.scrollTop > 1){
            pageTopHeld = false
        }
        return pageTopHeld
    }

    function openPageAtTop() {
        const target = chatBody?.parentElement
        if(!target){
            return
        }
        currentAnchor = null
        target.scrollTop = 0
        pageTopHeld = true
    }

    function refreshScrollAnchor() {
        if(!progressive || !scrollWatchTarget || !chatBody || holdPageTop()){
            return
        }
        notePulledUp()
        const previous = currentAnchor
        let movingUp = false
        if(previous?.mode === 'bottom'){
            // Growth alone leaves the view short of the new bottom: keep
            // following it unless the user moved up.
            movingUp = leftBottom(scrollWatchTarget, previous)
            if(!movingUp && leavingBottomTimer === null){
                compensateScrollAnchor()
                return
            }
        }
        else if(previous && !scrolledOnPurpose()){
            // Keep holding the same place until the content is back.
            compensateScrollAnchor(null, true)
            return
        }
        else {
            // Content may have changed size since the last anchor without
            // having been compensated yet: settle that first, or the new
            // anchor would accept the shift.
            compensateScrollAnchor()
            movingUp = !!previous && previous.userStep < 0
        }
        currentAnchor = captureScrollAnchor(scrollWatchTarget, chatBody,
            leavingBottomTimer !== null && scrollWatchTarget.scrollTop > 0 ? -1
            : touchActive || movingUp ? 1
            : undefined)
        if(previous){
            currentAnchor.userStep = previous.userStep
            currentAnchor.userStepAt = previous.userStepAt
        }
    }

    function followBottom() {
        if(!progressive || !scrollWatchTarget || !chatBody){
            return
        }
        pageTopHeld = false
        currentAnchor = captureScrollAnchor(scrollWatchTarget, chatBody, Infinity)
        compensateScrollAnchor()
    }

    const nativeScrollAnchoring = typeof CSS !== 'undefined' && !!CSS.supports?.('overflow-anchor', 'auto')

    // Content gets shorter for a moment when it is replaced: a finished reply,
    // a script redrawing every message, a message turning into its editor. The
    // browser then pulls scrollTop up, just like a user scrolling. It is taken
    // as the user's only after an input that scrolls, or if nothing changed.
    const INPUT_TTL_MS = 1500
    const CONTENT_CHANGE_TTL_MS = 300
    const INPUT_EVENTS = ['wheel', 'touchmove', 'keydown', 'input', 'pointerdown'] as const
    let lastInputAt = -Infinity
    let lastContentChangeAt = -Infinity
    const onInput = (e: Event) => {
        // A press scrolls only on the scrollbar, which belongs to the scroller itself.
        // The middle button starts autoscroll anywhere.
        if(e.type !== 'pointerdown' || e.target === scrollWatchTarget || (e as PointerEvent).button === 1){
            lastInputAt = performance.now()
        }
    }

    // Content can also be replaced while the user is scrolling. Their input
    // then does not count until it had time to come back.
    const PULLED_UP_HOLD_MS = 400
    let pulledUpUntil = -Infinity

    function notePulledUp() {
        const now = performance.now()
        if(
            scrollWatchTarget && currentAnchor
            && now - lastContentChangeAt <= CONTENT_CHANGE_TTL_MS
            && now - lastScrollRequestAt() >= INPUT_TTL_MS
            && wasPulledUp(scrollWatchTarget, currentAnchor)
        ){
            pulledUpUntil = now + PULLED_UP_HOLD_MS
            lastInputAt = -Infinity
        }
    }

    function scrolledOnPurpose() {
        const now = performance.now()
        if(now < pulledUpUntil){
            return false
        }
        return now - Math.max(lastInputAt, lastScrollRequestAt()) < INPUT_TTL_MS
            || now - lastContentChangeAt > CONTENT_CHANGE_TTL_MS
    }

    /** The user scrolled up from where the view followed the bottom. */
    function leftBottom(target: HTMLElement, anchor: ScrollAnchor) {
        return scrolledOnPurpose()
            && target.scrollTop < anchor.scrollTop - 1
            && target.scrollHeight - target.clientHeight - target.scrollTop > 1
    }

    // Runs while the chat is being scrolled too: the anchor knows the scroll
    // position it was taken at, so the user's own movement is never undone.
    // The browser's scroll anchoring acts once layout has run (`laidOut`, as
    // in a resize observer). Correcting a pinned view before that would move
    // it twice, and cut the running scroll animation short.
    function compensateScrollAnchor(anchorOverride?: ScrollAnchor | null, laidOut = false) {
        const anchor = anchorOverride ?? currentAnchor
        if(!progressive || !scrollWatchTarget || !chatBody || !anchor || holdPageTop()){
            return
        }
        notePulledUp()
        if(anchor.mode === 'bottom' && leftBottom(scrollWatchTarget, anchor)){
            // Scrolled up already, with the scroll event yet to be handled.
            if(anchor === currentAnchor){
                currentAnchor = captureScrollAnchor(scrollWatchTarget, chatBody, 1)
            }
            return
        }
        if(nativeScrollAnchoring && !laidOut && anchor.mode === 'pinned'){
            settleUserScroll(scrollWatchTarget, anchor, scrolledOnPurpose())
            return
        }
        isAdjustingScroll = true
        const delta = restoreScrollAnchor(scrollWatchTarget, chatBody, anchor, scrolledOnPurpose())
        if(delta !== 0){
            expectedScrollTop = scrollWatchTarget.scrollTop
            requestAnimationFrame(() => {
                isAdjustingScroll = false
                expectedScrollTop = null
            })
        } else {
            isAdjustingScroll = false
            expectedScrollTop = null
        }
    }

    const onWatchedScroll = () => {
        if(isAdjustingScroll){
            // The scroll event of our own correction.
            const currentTop = scrollWatchTarget?.scrollTop
            if(expectedScrollTop !== null && currentTop !== undefined && Math.abs(currentTop - expectedScrollTop) <= 1){
                isAdjustingScroll = false
                expectedScrollTop = null
                return
            }
            isAdjustingScroll = false
            expectedScrollTop = null
        }
        const now = performance.now()
        const wasFollowing = currentAnchor?.mode === 'bottom'
        refreshScrollAnchor()
        // Scroll anchoring moves scrollTop too, whenever something above the
        // view changes size. That must not hold back pending messages.
        if(!currentAnchor || (wasFollowing ? currentAnchor.mode === 'pinned' : currentAnchor.userStepAt >= now)){
            lastScrollAt = now
            userScrolledSinceNewMessage = true
            if(now - lastInputAt < INPUT_TTL_MS){
                lastInputAt = now // a fling outlasts the touch that started it
            }
        }
    }
    const onWheel = (e: WheelEvent) => {
        if(e.deltaY !== 0){
            setLeavingBottom(e.deltaY < 0)
        }
        lastScrollAt = performance.now()
        userScrolledSinceNewMessage = true
        refreshScrollAnchor()
    }
    const clearTrackedTouchTargets = () => {
        for(const t of trackedTouchTargets){
            t.removeEventListener('touchmove', onInput)
            t.removeEventListener('touchend', onTrackedTouchEnd)
            t.removeEventListener('touchcancel', onTrackedTouchEnd)
        }
        trackedTouchTargets.clear()
    }
    const onTrackedTouchEnd = (e: Event) => {
        if(typeof TouchEvent !== 'undefined' && e instanceof TouchEvent && e.touches.length > 0){
            return
        }
        clearTrackedTouchTargets()
        touchActive = false
        lastScrollAt = performance.now()
        refreshScrollAnchor()
    }
    const onTouchStart = (e: TouchEvent) => {
        touchActive = true
        userScrolledSinceNewMessage = true
        // Touch Events dispatch touchmove/touchend/touchcancel to the original touchstart
        // target even after that node is detached from the DOM (e.g. during
        // streaming updates), in which case it never bubbles to scrollWatchTarget.
        for(const touch of Array.from(e.changedTouches)){
            const t = touch.target
            if(t && t !== scrollWatchTarget && !trackedTouchTargets.has(t)){
                trackedTouchTargets.add(t)
                t.addEventListener('touchmove', onInput, { passive: true })
                t.addEventListener('touchend', onTrackedTouchEnd, { passive: true })
                t.addEventListener('touchcancel', onTrackedTouchEnd, { passive: true })
            }
        }
        refreshScrollAnchor()
    }
    const onTouchEnd = (e: TouchEvent) => {
        if(e.touches.length > 0){
            return
        }
        clearTrackedTouchTargets()
        touchActive = false
        lastScrollAt = performance.now()
        refreshScrollAnchor()
    }
    const clearTouchActive = () => {
        if(touchActive){
            clearTrackedTouchTargets()
            touchActive = false
            lastScrollAt = performance.now()
            refreshScrollAnchor()
        }
    }

    function scrollBusy() {
        return touchActive || performance.now() - lastScrollAt < SCROLL_IDLE_MS
    }

    // The list shares its scroller with the composer, panels and the greeting,
    // and the scroller itself shrinks when a phone keyboard opens.
    let boxObserver: ResizeObserver | null = null
    let boxChildObserver: MutationObserver | null = null

    function watchBoxes(target: HTMLElement) {
        let height = target.clientHeight
        boxObserver = new ResizeObserver(() => {
            const lost = height - target.clientHeight
            height = target.clientHeight
            if(lost !== 0 && currentAnchor?.mode === 'pinned'){
                // Keep the lower edge of the view in place, so the text above
                // the composer stays visible when the keyboard opens.
                target.scrollTop += lost
                currentAnchor = captureScrollAnchor(target, chatBody)
                return
            }
            compensateScrollAnchor(null, true)
        })
        const observeAll = () => {
            boxObserver?.observe(target)
            for(const child of target.children){
                boxObserver?.observe(child)
            }
        }
        observeAll()
        boxChildObserver = new MutationObserver(observeAll)
        boxChildObserver.observe(target, { childList: true })
    }

    function setScrollWatching(on: boolean) {
        const target = on ? chatBody?.parentElement ?? null : null
        if(target === scrollWatchTarget){
            return
        }
        if(scrollWatchTarget){
            boxObserver?.disconnect()
            boxObserver = null
            boxChildObserver?.disconnect()
            boxChildObserver = null
            setLeavingBottom(false)
            scrollWatchTarget.removeEventListener('scroll', onWatchedScroll)
            scrollWatchTarget.removeEventListener('wheel', onWheel)
            scrollWatchTarget.removeEventListener('touchstart', onTouchStart)
            scrollWatchTarget.removeEventListener('touchend', onTouchEnd)
            scrollWatchTarget.removeEventListener('touchcancel', onTouchEnd)
            for(const type of INPUT_EVENTS){
                window.removeEventListener(type, onInput, true)
            }
            window.removeEventListener('blur', clearTouchActive)
            document.removeEventListener('visibilitychange', clearTouchActive)
        }
        clearTrackedTouchTargets()
        scrollWatchTarget = target
        touchActive = false
        currentAnchor = null
        if(target){
            target.addEventListener('scroll', onWatchedScroll, { passive: true })
            target.addEventListener('wheel', onWheel, { passive: true })
            target.addEventListener('touchstart', onTouchStart, { passive: true })
            target.addEventListener('touchend', onTouchEnd, { passive: true })
            target.addEventListener('touchcancel', onTouchEnd, { passive: true })
            for(const type of INPUT_EVENTS){
                window.addEventListener(type, onInput, { capture: true, passive: true })
            }
            window.addEventListener('blur', clearTouchActive)
            document.addEventListener('visibilitychange', clearTouchActive)
            watchBoxes(target)
            refreshScrollAnchor()
        }
    }

    function schedulePendingMounts() {
        if(pendingFrame){
            return
        }
        pendingFrame = requestAnimationFrame(() => {
            pendingFrame = 0
            if(scrollBusy()){
                // Check again next frame without walking the messages.
                schedulePendingMounts()
                return
            }
            updateChatBody()
        })
    }

    // Hashing every loaded message's text on each pass adds up while pending
    // messages mount over many frames; the text hash is kept per string.
    const dataHashCache = new Map<string, number>()

    function dataHashOf(data: string) {
        let hash = dataHashCache.get(data)
        if(hash === undefined){
            if(dataHashCache.size > 5000){
                dataHashCache.clear()
            }
            hash = hashCode(data)
            dataHashCache.set(data, hash)
        }
        return hash
    }

    // Messages far outside the view get `content-visibility: auto`, so the
    // browser skips their style, layout and paint work, keeping the size they
    // last rendered at. Near the view it is removed again: its paint
    // containment would clip content that spills out of a message (an image
    // enlarged on hover) and would anchor `position: fixed` inside it.
    // Find-in-page still reaches skipped messages.
    // Only a message that has finished rendering is skipped: one mounted far
    // away (an older page) is still parsing and loading images, and while
    // skipped those would not change its size, so the growth would land
    // once it scrolls into view and push what the user is reading.
    const SETTLE_MS = 1000
    let farObserver: IntersectionObserver | null = null
    let farResizeObserver: ResizeObserver | null = null
    let itemResizeObserver: ResizeObserver | null = null
    let imgMutationObserver: MutationObserver | null = null
    let mediaLoadTarget: HTMLElement | null = null
    let lastContainerWidth = 0
    let skipTimer: ReturnType<typeof setTimeout> | null = null
    const farElements = new Set<HTMLElement>()
    const pendingSkip = new Set<HTMLElement>()
    const lastChangedAt = new WeakMap<HTMLElement, number>()

    function onMediaLoad(e: Event) {
        const target = e.target
        if(!(target instanceof HTMLImageElement)){
            return
        }
        const cw = scrollWatchTarget?.clientWidth ?? lastContainerWidth
        rememberImgAspect(target, cw)
        const msgEl = target.closest('.chat-message-container') as HTMLElement | null
        if(!msgEl){
            return
        }
        lastChangedAt.set(msgEl, performance.now())
        if(msgEl.style.contentVisibility === 'auto'){
            msgEl.style.contentVisibility = ''
            msgEl.style.containIntrinsicSize = ''
            if(farElements.has(msgEl)){
                pendingSkip.add(msgEl)
                scheduleSkipFlush(SETTLE_MS)
            }
        }
        compensateScrollAnchor()
    }

    function setMediaWatching(on: boolean) {
        const target = on ? chatBody ?? null : null
        if(target === mediaLoadTarget){
            return
        }
        if(mediaLoadTarget){
            mediaLoadTarget.removeEventListener('load', onMediaLoad, true)
        }
        imgMutationObserver?.disconnect()
        imgMutationObserver = null
        mediaLoadTarget = target
        if(target){
            target.addEventListener('load', onMediaLoad, true)
            if(typeof MutationObserver !== 'undefined'){
                imgMutationObserver = new MutationObserver((records) => {
                    if(records.some((record) => record.type === 'childList')){
                        lastContentChangeAt = performance.now()
                    }
                    const cw = scrollWatchTarget?.clientWidth ?? lastContainerWidth
                    for(const record of records){
                        if(record.type === 'attributes'){
                            if(record.target instanceof HTMLImageElement){
                                applyCachedImgAspect(record.target, cw)
                            }
                            continue
                        }
                        for(const node of record.addedNodes){
                            if(node instanceof HTMLImageElement){
                                applyCachedImgAspect(node, cw)
                            }
                            else if(node instanceof Element){
                                for(const img of node.querySelectorAll('img')){
                                    applyCachedImgAspect(img, cw)
                                }
                            }
                        }
                    }
                })
                imgMutationObserver.observe(target, {
                    childList: true,
                    subtree: true,
                    attributes: true,
                    attributeFilter: ['src'],
                })
            }
        }
    }

    function hasSettled(el: HTMLElement) {
        const lastChange = lastChangedAt.get(el) ?? Number(el.dataset.mountedAt ?? 0)
        if(performance.now() - lastChange < SETTLE_MS){
            return false
        }
        if(el.querySelector('[data-inlay-id], img[data-inlay-pending]')){
            return false
        }
        for(const img of el.querySelectorAll('img')){
            if(!img.complete){
                return false
            }
        }
        return true
    }

    function scheduleSkipFlush(delay: number) {
        if(skipTimer !== null || pendingSkip.size === 0 || !farObserver){
            return
        }
        skipTimer = setTimeout(() => {
            skipTimer = null
            flushPendingSkips()
        }, delay)
    }

    function flushPendingSkips() {
        if(!farObserver || pendingSkip.size === 0){
            return
        }
        if(scrollBusy()){
            scheduleSkipFlush(SCROLL_IDLE_MS)
            return
        }
        let hasUnsettled = false
        for(const el of Array.from(pendingSkip)){
            if(!farElements.has(el) || !el.isConnected){
                pendingSkip.delete(el)
                continue
            }
            if(!hasSettled(el)){
                hasUnsettled = true
                continue
            }
            const height = el.getBoundingClientRect().height
            if(height > 0){
                el.style.containIntrinsicSize = `auto ${height}px`
                el.style.contentVisibility = 'auto'
            }
            pendingSkip.delete(el)
        }
        if(hasUnsettled && pendingSkip.size > 0){
            scheduleSkipFlush(SETTLE_MS)
        }
    }

    function onFarChange(entries: IntersectionObserverEntry[]) {
        let added = false
        let revealed = false
        const snapAnchor = (scrollWatchTarget && chatBody)
            ? (currentAnchor ?? captureScrollAnchor(scrollWatchTarget, chatBody))
            : null
        for(const entry of entries){
            const el = entry.target as HTMLElement
            if(entry.isIntersecting){
                farElements.delete(el)
                pendingSkip.delete(el)
                if(el.style.contentVisibility === 'auto'){
                    el.style.contentVisibility = ''
                    el.style.containIntrinsicSize = ''
                    revealed = true
                }
            }
            else{
                farElements.add(el)
                if(el.style.contentVisibility !== 'auto'){
                    pendingSkip.add(el)
                    added = true
                }
            }
        }
        if(revealed && snapAnchor){
            compensateScrollAnchor(snapAnchor)
        }
        if(added){
            scheduleSkipFlush(SCROLL_IDLE_MS)
        }
    }

    function setFarObserving(on: boolean) {
        if(on && !farObserver && chatBody?.parentElement){
            const root = chatBody.parentElement
            farObserver = new IntersectionObserver(onFarChange, {
                root,
                rootMargin: '150% 0px',
            })
            for(const el of mountElements.values()){
                farObserver.observe(el)
            }
            lastContainerWidth = root.clientWidth
            if(typeof ResizeObserver !== 'undefined'){
                itemResizeObserver = new ResizeObserver((entries) => {
                    const now = performance.now()
                    let resizedVisible = false
                    for(const entry of entries){
                        const el = entry.target as HTMLElement
                        if(el.style.contentVisibility !== 'auto'){
                            lastChangedAt.set(el, now)
                            resizedVisible = true
                        }
                    }
                    if(resizedVisible){
                        lastContentChangeAt = now
                        compensateScrollAnchor(null, true)
                    }
                })
                for(const el of mountElements.values()){
                    itemResizeObserver.observe(el)
                }
                farResizeObserver = new ResizeObserver(() => {
                    const width = root.clientWidth
                    if(Math.abs(width - lastContainerWidth) <= 0.5){
                        return
                    }
                    lastContainerWidth = width
                    for(const el of mountElements.values()){
                        el.style.contentVisibility = ''
                        el.style.containIntrinsicSize = ''
                    }
                    for(const el of farElements){
                        pendingSkip.add(el)
                    }
                    scheduleSkipFlush(SCROLL_IDLE_MS)
                })
                farResizeObserver.observe(root)
            }
        }
        else if(!on && farObserver){
            if(skipTimer !== null){
                clearTimeout(skipTimer)
                skipTimer = null
            }
            farObserver.disconnect()
            farObserver = null
            farResizeObserver?.disconnect()
            farResizeObserver = null
            itemResizeObserver?.disconnect()
            itemResizeObserver = null
            farElements.clear()
            pendingSkip.clear()
            for(const el of mountElements.values()){
                el.style.contentVisibility = ''
                el.style.containIntrinsicSize = ''
            }
        }
    }

    //Non-cryptographic hash function to generate a unique hash for each message
    function hashCode(str:string):number {
        let hash = 0;
        for (let i = 0, len = str.length; i < len; i++) {
            let chr = str.charCodeAt(i);
            hash = (hash << 5) - hash + chr;
            hash |= 0; // Convert to 32bit integer
        }
        if(hash == 0){
            hash = 1; // Ensure hash is not zero
        }
        return hash;
    }

    const rerollTargetState = (message: Message, isRerollTarget: boolean) => isRerollTarget ? {
        rerollIcon: 'force' as const,
        onNextSwipe,
        onDeleteSwipe,
        currentPage: (message.swipeId ?? 0) + 1,
        totalPages: message.swipes?.length ?? 1,
    } : {
        rerollIcon: false as const,
        onNextSwipe: () => {},
        onDeleteSwipe: () => {},
        currentPage: 1,
        totalPages: 1,
    };

    const updateChatBody = () => {
        if(!chatBody){
            return
        }

        setFarObserving(progressive)
        setScrollWatching(progressive)
        setMediaWatching(true)
        if(progressive && scrollWatchTarget && currentAnchor && scrollWatchTarget.scrollTop !== currentAnchor.scrollTop){
            // This pass may come from a scroll event we have not handled yet:
            // take the new position before anything is added.
            onWatchedScroll()
        }
        const prePassAnchor = (progressive && scrollWatchTarget && chatBody)
            ? (currentAnchor ?? captureScrollAnchor(scrollWatchTarget, chatBody))
            : null
        // A page is turned to at once, whatever the last touch was doing.
        const spread = progressive && pageIndex < 0
        const busy = spread && scrollBusy()
        const passStart = performance.now()
        let mountedThisPass = 0
        let deferred = false

        let nextHash = 0;
        let currentHashes: Set<number> = new Set();
        const charImage = getCharImage(currentCharacter.image, 'css')
        const userImage = getCharImage(userIcon, 'css')
        const simpleChar = createSimpleCharacter(currentCharacter);
        let loadStart = messages.length - 1
        let loadEnd = messages.length - loadPages
        const currentChat = currentCharacter.chats?.[currentCharacter.chatPage]
        const currentChatRoomId = getCurrentChatRoomId();
        const configuredPerformanceMode = DBState.db.streamingDisplayOptimizationMode ?? 'off';
        const performanceMode = currentChat?.isStreaming
            ? currentChat.activeStreamingDisplayOptimizationMode ?? configuredPerformanceMode
            : configuredPerformanceMode
        const activeStreamingIndex = performanceMode !== 'off' && currentChat?.isStreaming
            ? messages.length - 1
            : -1
        const liveStreamingIndex = currentChat?.isStreaming
            ? messages.length - 1
            : -1

        // Find the last real (non-comment, non-disabled) char message index
        // Only show reroll if it's the actual last non-disabled message
        let lastRealCharIdx = -1;
        let lastNonDisabledIdx = -1;
        for (let i = messages.length - 1; i >= 0; i--) {
            if (!messages[i].isComment && !messages[i].disabled) {
                lastNonDisabledIdx = i;
                break;
            }
        }
        if (lastNonDisabledIdx >= 0 && messages[lastNonDisabledIdx].role === 'char') {
            lastRealCharIdx = lastNonDisabledIdx;
        }

        if(chatFoldedStateMessageIndex.index !== -1){
            loadStart = chatFoldedStateMessageIndex.index
            loadEnd = Math.max(0, chatFoldedStateMessageIndex.index - loadPages)
        }

        if(pageIndex >= 0){
            loadStart = pageEnd
            loadEnd = pageStart
        }

        const reloadPointerMap = get(ReloadChatPointer);

        for(let i=loadStart ; i >= loadEnd; i--){
            if(i < 0) break; // Prevent out of bounds
            const message = messages[i];
            const messageLargePortrait = message.role === 'user' ? (userIconPortrait ?? false) : ((currentCharacter as character).largePortrait ?? false);
            const reloadPointer = reloadPointerMap[i] ?? 0;
            const isRerollTarget = i === lastRealCharIdx;
            const isStreaming = i === liveStreamingIndex && message.role === 'char';
            const activeStreamingMessage = i === activeStreamingIndex && message.role === 'char';
            const baseKey = (message.chatId ?? '') + '|' + i.toString() + messageLargePortrait.toString() + message.disabled?.toString() + reloadPointer.toString() + (message.swipeId ?? 0).toString() + (message.swipes?.length ?? 0).toString();
            const hashMessageData = activeStreamingMessage ? 0 : dataHashOf(message.data);
            let hashd = hashMessageData + '|' + baseKey;
            const currentHash = hashCode(hashd);
            // Reuse the mounted Chat instance while a message is streaming and
            // when it transitions to its finalized hash so ChatBody keeps its
            // lastParsed HTML instead of unmounting, collapsing to 0px, and
            // shifting the scroll position.
            if(
                !hashes.has(currentHash)
                && activeStreamingMount
                && activeStreamingMount.chatRoomId === currentChatRoomId
                && (activeStreamingMount.baseKey === baseKey || activeStreamingMount.idx === i)
                && hashes.has(activeStreamingMount.hash)
            ){
                const oldHash = activeStreamingMount.hash;
                const inst = mountInstances.get(oldHash);
                const el = mountElements.get(oldHash);
                if(inst && el){
                    hashes.delete(oldHash);
                    hashes.add(currentHash);
                    mountInstances.delete(oldHash);
                    mountInstances.set(currentHash, inst);
                    mountElements.delete(oldHash);
                    mountElements.set(currentHash, el);
                    el.setAttribute('x-hashed', currentHash.toString());
                    el.dataset.msgIdx = String(i);
                }
            }
            const isLatestMessage = i === loadStart;
            if(!hashes.has(currentHash) && spread && !isLatestMessage && (busy || (mountedThisPass > 0 && (mountedThisPass >= MOUNTS_PER_FRAME || performance.now() - passStart > MOUNT_BUDGET_MS)))){
                // Scrolling, or out of time for this frame: the rest mounts
                // on the next ones.
                deferred = true
                continue
            }
            currentHashes.add(currentHash);
            if(!hashes.has(currentHash)){
                mountedThisPass++
                const b = document.createElement('div');
                b.setAttribute('x-hashed', currentHash.toString());
                b.classList.add('chat-message-container');
                b.dataset.mountedAt = String(performance.now());
                b.dataset.msgIdx = String(i);
                const inst = mount(Chat, {
                    target: b,
                    props: {
                        message: message.data,
                        isLastMemory: false,
                        idx: i,
                        totalLength: messages.length,
                        img: message.role === 'user' ? userImage : charImage,
                        onReroll: onReroll,
                        unReroll: unReroll,
                        ...rerollTargetState(message, isRerollTarget),
                        character: simpleChar,
                        largePortrait: messageLargePortrait,
                        messageGenerationInfo: message.generationInfo,
                        role: message.role,
                        isStreaming,
                        name: message.role === 'user' ? currentUsername : currentCharacter.name,
                        isComment: message.isComment ?? false,
                        disabled: message.disabled ?? false,
                        isOptimizedStreamingMessage: activeStreamingMessage,
                        streamingOptimizationMode: performanceMode,
                        rawStreamingText: message.data,
                    },

                })
                mountInstances.set(currentHash, inst);
                mountElements.set(currentHash, b);
                farObserver?.observe(b);
                itemResizeObserver?.observe(b);
                const nextElement = nextHash === 0 ? null : mountElements.get(nextHash);
                if(nextElement){
                    chatBody.insertBefore(b, nextElement?.nextSibling);
                }
                else{
                    chatBody.prepend(b);
                }
            }
            else{
                const inst = mountInstances.get(currentHash)
                inst?.updateStreamingDisplay?.({
                    isOptimizedStreamingMessage: activeStreamingMessage,
                    streamingOptimizationMode: performanceMode,
                    rawStreamingText: message.data,
                    message: message.data,
                    messageGenerationInfo: message.generationInfo ?? null,
                    isStreaming,
                })
                // A message that stopped being the reroll target must also drop its
                // swipe-delete control: onDeleteSwipe acts on the current last message.
                inst?.updateRerollTarget?.(rerollTargetState(message, isRerollTarget))
            }
            if(isStreaming){
                activeStreamingMount = {
                    hash: currentHash,
                    baseKey,
                    idx: i,
                    chatRoomId: currentChatRoomId,
                };
            }
            else if(activeStreamingMount && activeStreamingMount.chatRoomId === currentChatRoomId && (activeStreamingMount.baseKey === baseKey || activeStreamingMount.idx === i)){
                activeStreamingMount = null;
            }
            nextHash = currentHash;

        }

        //@ts-expect-error Set<T> requires type arg, and Set.difference needs 'esnext' lib (polyfilled by Core-js)
        const toRemove:Set = hashes.difference(currentHashes);
        toRemove.forEach((hash) => {
            const inst = mountInstances.get(hash);
            if(inst){
                unmount(inst);
                mountInstances.delete(hash);
            }
            const element = mountElements.get(hash);
            if(element){
                farObserver?.unobserve(element);
                itemResizeObserver?.unobserve(element);
                farElements.delete(element);
                pendingSkip.delete(element);
                element.remove();
            }
            mountElements.delete(hash);
        });

        hashes = currentHashes;
        if(activeStreamingMount && !hashes.has(activeStreamingMount.hash)){
            activeStreamingMount = null;
        }
        hasDeferredMounts = deferred;

        if(mountedThisPass > 0 || toRemove.size > 0){
            // The mutation observer only reports this after the pass.
            lastContentChangeAt = performance.now()
        }
        if(prePassAnchor){
            compensateScrollAnchor(prePassAnchor)
        }

        if(deferred){
            schedulePendingMounts()
        }
    };

    onDestroy(() => {
        console.log('Unmounting Chats');
        if(pendingFrame){
            cancelAnimationFrame(pendingFrame);
            pendingFrame = 0;
        }
        if(skipTimer !== null){
            clearTimeout(skipTimer);
            skipTimer = null;
        }
        if(autoScrollTimer !== null){
            clearTimeout(autoScrollTimer);
            autoScrollTimer = null;
        }
        hasDeferredMounts = false;
        farObserver?.disconnect();
        farObserver = null;
        farResizeObserver?.disconnect();
        farResizeObserver = null;
        itemResizeObserver?.disconnect();
        itemResizeObserver = null;
        farElements.clear();
        pendingSkip.clear();
        setScrollWatching(false);
        setMediaWatching(false);
        hashes.clear();
        activeStreamingMount = null;
        mountInstances.forEach((inst) => {
            unmount(inst);
        });
        mountInstances.clear();
        mountElements.clear();
    })

    function checkIfAtBottom() {
        if (!chatBody || !chatBody.parentElement) return true;
        const sc = chatBody.parentElement;
        const lastEl = chatBody.firstElementChild;
        if (!lastEl) return true;
        const rect = lastEl.getBoundingClientRect();
        const scRect = sc.getBoundingClientRect();
        return rect.top <= scRect.bottom + 100;
    }

    function scrollLatestIntoChatScreen() {
        if(!chatBody) return;
        const element = chatBody.firstElementChild as HTMLElement | null;
        const chatScreen = chatBody.parentElement;
        if(!element || !chatScreen) return;
        scrollWithinContainer(element, chatScreen, { block: 'start', behavior: 'instant' });
    }

    export const hasPendingMounts = () => hasDeferredMounts;

    export const scrollToLatestMessage = () => {
        if(!chatBody) return;
        hasNewUnreadMessage = false;
        scrollLatestIntoChatScreen();
    }

    let previousLength = 0;
    let previousChatRoomId: string | null = null;
    let previousPageIndex = -1;

    $effect(() => {
        void $ReloadChatPointer; // Make $effect track ReloadChatPointer changes
        const wasAtBottom = checkIfAtBottom();
        // A page that fits the screen is at its top and its bottom at once.
        const heldAtBottom = pageTopHeld && !!scrollWatchTarget
            && scrollWatchTarget.scrollHeight - scrollWatchTarget.clientHeight <= 1;
        updateChatBody()

        const currentChatRoomId = getCurrentChatRoomId();
        const isSameChat = currentChatRoomId === previousChatRoomId;
        const pageTurned = isSameChat && pageIndex !== previousPageIndex;
        if(pageTurned && autoScrollTimer !== null){
            clearTimeout(autoScrollTimer);
            autoScrollTimer = null;
        }
        if(pageTurned && pageIndex >= 0 && !pageFollow){
            openPageAtTop();
        }
        else if(!isSameChat || pageTurned || (heldAtBottom && messages.length !== previousLength)){
            followBottom();
        }

        // Only auto-scroll if it's the same chat and new messages were added
        if(isSameChat && messages.length > previousLength){
            const lastMsg = messages[messages.length - 1];
            const onOtherPage = pageIndex >= 0 && pageEnd < messages.length - 1;
            if(lastMsg && lastMsg.role === 'char' && DBState.db.autoScrollToNewMessage){
                if(onOtherPage){
                    if(DBState.db.alwaysScrollToNewMessage){
                        onShowLatest();
                    } else {
                        hasNewUnreadMessage = true;
                    }
                } else if(pageFit){
                    // The reply starts on the screen that is already open.
                } else if(wasAtBottom || DBState.db.alwaysScrollToNewMessage){
                    if(autoScrollTimer !== null){
                        clearTimeout(autoScrollTimer);
                    }
                    userScrolledSinceNewMessage = false;
                    autoScrollTimer = setTimeout(() => {
                        autoScrollTimer = null;
                        if(!userScrolledSinceNewMessage){
                            scrollLatestIntoChatScreen();
                            refreshScrollAnchor();
                        }
                    }, 700);
                } else {
                    hasNewUnreadMessage = true;
                }
            }
        }
        previousLength = messages.length;
        previousChatRoomId = currentChatRoomId;
        previousPageIndex = pageIndex;
    })

</script>

<div class="chat-message-list flex flex-col-reverse" bind:this={chatBody}></div>
