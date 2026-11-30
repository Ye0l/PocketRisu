<script lang="ts">
    import type { character, Message, StreamingDisplayOptimizationMode } from 'src/ts/storage/database.svelte';
    import { mount, onDestroy, unmount } from 'svelte';
    import Chat from './Chat.svelte';
    import { getCharImage } from 'src/ts/characters';
    import { createSimpleCharacter, DBState, selectedCharID, ReloadChatPointer } from 'src/ts/stores.svelte';
    import { chatFoldedStateMessageIndex } from 'src/ts/globalApi.svelte';
    import { get } from 'svelte/store';
    import { scrollWithinContainer } from './scrollWithin';
    import { computeChatWindow, sumSizes, topOf, type WindowRange } from 'src/ts/chatWindowing';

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
        virtualize = false,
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
        /** Mount only the messages near the viewport (windowed list). */
        virtualize?: boolean
        hasNewUnreadMessage?: boolean
    } = $props();

    let chatBody: HTMLDivElement;
    let hashes: Set<number> = new Set();
    type ChatInstance = {
        updateStreamingDisplay?: (state: {
            isOptimizedStreamingMessage: boolean
            streamingOptimizationMode: StreamingDisplayOptimizationMode
            rawStreamingText: string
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

    // ─── Windowing ──────────────────────────────────────────────────────────
    // With `virtualize`, only messages within ~1 viewport of the visible area
    // are mounted. The unmounted ones are stood in for by padding on the list
    // (sized from measured heights, or an estimate), so the scroll extent stays
    // roughly right. The list is bottom-anchored (col-reverse): a change below
    // what the user is reading would push it up, so mounting, unmounting and
    // late size changes (async rendering) are compensated by adjusting
    // scrollTop, except while the end of the newest message is in view.

    const DEFAULT_ESTIMATE = 200
    // Floor for sizes used in range math, so messages hidden by CSS (0px)
    // cannot make the window swallow the whole chat.
    const MIN_SIZE = 24
    const sizeCache = new Map<string, number>()
    let sizeSum = 0
    // The estimate places every never-measured message, so it must not drift
    // as messages get measured: the same scroll position would then map to a
    // different message on every update. It is frozen once a few are measured.
    const ESTIMATE_SAMPLE = 10
    let frozenEstimate: number | null = null
    /** Mounted message indices (inclusive), when windowing. */
    let mountedRange: { lo: number, hi: number } | null = null
    /** Whether the newest message is mounted (always true without windowing). */
    let latestMounted = true
    let windowingActive = false
    let resizeObserver: ResizeObserver | null = null
    let viewportObserver: ResizeObserver | null = null
    let scrollListenerTarget: HTMLElement | null = null
    let updateFrame = 0
    let sizesDirty = false
    let sizeCacheRoomId: string | null = null
    // Messages being edited are kept mounted when they leave the window, so
    // the edit is not thrown away; out of the window they wait here, hidden.
    let parkingLot: HTMLDivElement | null = null

    function park(el: HTMLDivElement) {
        if(!parkingLot){
            parkingLot = document.createElement('div')
            parkingLot.hidden = true
            parkingLot.setAttribute('aria-hidden', 'true')
            document.body.appendChild(parkingLot)
        }
        resizeObserver?.unobserve(el)
        parkingLot.appendChild(el)
    }

    function setSize(key: string, size: number) {
        const prev = sizeCache.get(key)
        if(prev !== undefined){
            sizeSum -= prev
        }
        sizeCache.set(key, size)
        sizeSum += size
    }

    function clearSizes() {
        sizeCache.clear()
        sizeSum = 0
        frozenEstimate = null
    }

    function estimateSize() {
        if(frozenEstimate !== null){
            return frozenEstimate
        }
        if(sizeCache.size === 0){
            return DEFAULT_ESTIMATE
        }
        const average = sizeSum / sizeCache.size
        if(sizeCache.size >= ESTIMATE_SAMPLE){
            frozenEstimate = average
        }
        return average
    }

    function sizeKeyOf(i: number) {
        const id = messages[i]?.chatId
        return id ? 'c:' + id : 'i:' + i
    }

    function lastIndex() {
        if(chatFoldedStateMessageIndex.index !== -1){
            return Math.min(chatFoldedStateMessageIndex.index, messages.length - 1)
        }
        return messages.length - 1
    }

    function sizeOfFor(last: number) {
        const est = estimateSize()
        return (k: number) => Math.max(MIN_SIZE, sizeCache.get(sizeKeyOf(last - k)) ?? est)
    }

    function getScroller() {
        return chatBody?.parentElement ?? null
    }

    function viewGeometry() {
        const scroller = getScroller()
        if(!scroller || !chatBody){
            return null
        }
        const sr = scroller.getBoundingClientRect()
        const br = chatBody.getBoundingClientRect()
        const height = scroller.clientHeight || window.innerHeight
        const viewTop = sr.top + scroller.clientTop
        const viewBottom = viewTop + height
        return {
            scroller,
            height,
            viewTop,
            viewBottom,
            // Positions upward from the list's bottom edge.
            viewStart: br.bottom - viewBottom,
            viewEnd: br.bottom - viewTop,
        }
    }

    function setPadding(bottom: number, top: number) {
        if(!chatBody){
            return
        }
        chatBody.style.paddingBottom = bottom > 0 ? `${bottom}px` : ''
        chatBody.style.paddingTop = top > 0 ? `${top}px` : ''
    }

    // Part of a correction the browser clamped away (no room to scroll at the
    // top of the chat). It is applied once there is room, unless the user
    // scrolls by hand first.
    let scrollDebt = 0
    const USER_SCROLL_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

    function adjustScroll(scroller: HTMLElement, delta: number) {
        const target = scroller.scrollTop + delta + scrollDebt
        scroller.scrollTop = target
        const remainder = target - scroller.scrollTop
        scrollDebt = Math.abs(remainder) >= 1 ? remainder : 0
    }

    function forgiveScrollDebt() {
        scrollDebt = 0
    }

    /** Whether the end of the newest message is in view: the list then stays bottom-anchored. */
    function latestEndInView(viewBottom: number) {
        if(!latestMounted || !chatBody){
            return false
        }
        const newest = chatBody.firstElementChild
        return !newest || newest.getBoundingClientRect().bottom <= viewBottom + 1
    }

    /** A message being edited (or holding focus) is parked instead of unmounted. */
    function isPinned(el: HTMLElement) {
        if(el.querySelector('[data-chat-editing]')){
            return true
        }
        const active = document.activeElement
        return !!active && active !== document.body && el.contains(active)
    }

    /**
     * Window to mount, in k-space (k = 0 is message `last`), including
     * `keepIndex` (the message the view is anchored to).
     */
    function computeWindowRange(last: number, keepIndex = -1): WindowRange {
        const sizeOf = sizeOfFor(last)
        const geo = viewGeometry()
        const height = Math.max(geo?.height ?? window.innerHeight, 200)
        const viewStart = geo?.viewStart ?? 0
        const viewEnd = geo?.viewEnd ?? height

        let current: WindowRange | null = null
        if(mountedRange && mountedRange.lo <= last){
            current = {
                lo: last - Math.min(mountedRange.hi, last),
                hi: last - mountedRange.lo,
            }
        }

        const range = computeChatWindow({
            count: last + 1,
            sizeOf,
            viewStart,
            viewEnd,
            overscan: height,
            keep: height * 2.5,
            current,
        })!

        if(Number.isInteger(keepIndex) && keepIndex >= 0 && keepIndex <= last){
            const k = last - keepIndex
            range.lo = Math.min(range.lo, k)
            range.hi = Math.max(range.hi, k)
        }
        return range
    }

    function windowIndices(keepIndex = -1): number[] {
        const last = lastIndex()
        if(last < 0){
            mountedRange = null
            latestMounted = true
            setPadding(0, 0)
            return []
        }
        const range = computeWindowRange(last, keepIndex)
        const sizeOf = sizeOfFor(last)
        setPadding(sumSizes(sizeOf, 0, range.lo - 1), sumSizes(sizeOf, range.hi + 1, last))
        mountedRange = { lo: last - range.hi, hi: last - range.lo }
        latestMounted = range.lo === 0

        const indices: number[] = []
        for(let k = range.lo; k <= range.hi; k++){
            indices.push(last - k)
        }
        return indices
    }

    function legacyIndices(): number[] {
        let loadStart = messages.length - 1
        let loadEnd = messages.length - loadPages
        if(chatFoldedStateMessageIndex.index !== -1){
            loadStart = chatFoldedStateMessageIndex.index
            loadEnd = Math.max(0, chatFoldedStateMessageIndex.index - loadPages)
        }
        const indices: number[] = []
        for(let i = loadStart; i >= loadEnd; i--){
            if(i < 0) break; // Prevent out of bounds
            indices.push(i)
        }
        return indices
    }

    function findVisibleAnchor(viewTop: number, viewBottom: number) {
        for(const el of mountElements.values()){
            const rect = el.getBoundingClientRect()
            if(rect.height > 0 && rect.bottom > viewTop && rect.top < viewBottom){
                return { el, top: rect.top }
            }
        }
        return null
    }

    function onItemsResized(entries: ResizeObserverEntry[]) {
        if(!windowingActive){
            return
        }
        const geo = viewGeometry()
        // At the bottom the list stays bottom-anchored (a streaming reply grows
        // upward into view), so nothing is compensated there.
        const atBottom = !geo || latestEndInView(geo.viewBottom)
        const changes: { el: HTMLElement, key: string, size: number, prev: number | undefined, idx: number }[] = []
        for(const entry of entries){
            const el = entry.target as HTMLElement
            const key = el.dataset.sizeKey
            if(!key || el.parentElement !== chatBody){
                continue
            }
            const size = entry.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height
            const prev = sizeCache.get(key)
            // 0 means not laid out (e.g. the chat screen is hidden): keep the last size.
            if(size <= 0 || prev === size){
                continue
            }
            changes.push({ el, key, size, prev, idx: Number(el.dataset.chatIdx) })
        }

        // In the bottom-anchored list a message that grows pushes everything
        // above it up. If it started at or below the top of the view, that
        // moves what the user is reading: compensate, so it grows downward.
        // To find where a message started, add back its own growth and that of
        // the messages below it (newer ones), which pushed it up as well.
        changes.sort((a, b) => b.idx - a.idx)
        let correction = 0
        let grownBelow = 0
        for(const change of changes){
            const delta = change.prev === undefined ? 0 : change.size - change.prev
            if(geo && !atBottom && delta !== 0){
                const topBefore = change.el.getBoundingClientRect().top + delta + grownBelow
                if(topBefore >= geo.viewTop - 1){
                    correction += delta
                }
            }
            grownBelow += delta
            setSize(change.key, change.size)
            sizesDirty = true
        }
        if(geo && (correction !== 0 || scrollDebt !== 0)){
            adjustScroll(geo.scroller, -correction)
        }
        scheduleWindowUpdate()
    }

    function scheduleWindowUpdate() {
        if(!windowingActive || updateFrame){
            return
        }
        updateFrame = requestAnimationFrame(() => {
            updateFrame = 0
            if(!windowingActive){
                return
            }
            // Scrolling within the mounted range needs no work.
            const last = lastIndex()
            if(!sizesDirty && mountedRange && last >= 0){
                const range = computeWindowRange(last)
                if(mountedRange.lo === last - range.hi && mountedRange.hi === last - range.lo){
                    return
                }
            }
            sizesDirty = false
            updateChatBody()
        })
    }

    function startWindowing() {
        if(windowingActive){
            return
        }
        windowingActive = true
        resizeObserver = new ResizeObserver(onItemsResized)
        for(const el of mountElements.values()){
            resizeObserver.observe(el)
        }
        const scroller = getScroller()
        if(scroller){
            scrollListenerTarget = scroller
            scroller.addEventListener('scroll', scheduleWindowUpdate, { passive: true })
            for(const type of USER_SCROLL_EVENTS){
                scroller.addEventListener(type, forgiveScrollDebt, { passive: true })
            }
            viewportObserver = new ResizeObserver(() => scheduleWindowUpdate())
            viewportObserver.observe(scroller)
            // Corrections are applied by hand. The browser's own scroll
            // anchoring would apply them a second time, or anchor to content
            // outside the list (e.g. the greeting) and drift as padding changes.
            scroller.style.overflowAnchor = 'none'
        }
    }

    function stopWindowing() {
        if(!windowingActive){
            return
        }
        windowingActive = false
        if(updateFrame){
            cancelAnimationFrame(updateFrame)
            updateFrame = 0
        }
        resizeObserver?.disconnect()
        resizeObserver = null
        viewportObserver?.disconnect()
        viewportObserver = null
        if(scrollListenerTarget){
            scrollListenerTarget.removeEventListener('scroll', scheduleWindowUpdate)
            for(const type of USER_SCROLL_EVENTS){
                scrollListenerTarget.removeEventListener(type, forgiveScrollDebt)
            }
            scrollListenerTarget.style.overflowAnchor = ''
        }
        scrollListenerTarget = null
        mountedRange = null
        latestMounted = true
        setPadding(0, 0)
    }

    const updateChatBody = () => {
        if(!chatBody){
            return
        }

        const roomId = getCurrentChatRoomId()
        if(roomId !== sizeCacheRoomId){
            sizeCacheRoomId = roomId
            clearSizes()
            mountedRange = null
        }

        if(virtualize){
            startWindowing()
        }
        else{
            stopWindowing()
        }

        // Keep what the user is reading in place while messages around it
        // are mounted, unmounted or replaced by padding.
        const geo = windowingActive ? viewGeometry() : null
        const atBottom = !geo || latestEndInView(geo.viewBottom)
        const anchor = geo && !atBottom ? findVisibleAnchor(geo.viewTop, geo.viewBottom) : null

        let nextHash = 0;
        let currentHashes: Set<number> = new Set();
        const charImage = getCharImage(currentCharacter.image, 'css')
        const userImage = getCharImage(userIcon, 'css')
        const simpleChar = createSimpleCharacter(currentCharacter);
        const currentChat = currentCharacter.chats?.[currentCharacter.chatPage]
        const configuredPerformanceMode = DBState.db.streamingDisplayOptimizationMode ?? 'off';
        const performanceMode = currentChat?.isStreaming
            ? currentChat.activeStreamingDisplayOptimizationMode ?? configuredPerformanceMode
            : configuredPerformanceMode
        const activeStreamingIndex = performanceMode !== 'off' && currentChat?.isStreaming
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

        // The anchor stays mounted, so the correction below can always apply.
        const indices = windowingActive
            ? windowIndices(anchor ? Number(anchor.el.dataset.chatIdx) : -1)
            : legacyIndices()
        const reloadPointerMap = get(ReloadChatPointer);
        const newlyMounted: HTMLDivElement[] = []

        const largePortraitOf = (message: Message) => message.role === 'user' ? (userIconPortrait ?? false) : ((currentCharacter as character).largePortrait ?? false);
        const hashOf = (i: number) => {
            const message = messages[i];
            const activeStreamingMessage = i === activeStreamingIndex && message.role === 'char';
            const hashMessageData = activeStreamingMessage ? '' : message.data;
            let hashd = hashMessageData + (message.chatId ?? '') + i.toString() + largePortraitOf(message).toString() + message.disabled?.toString() + (reloadPointerMap[i] ?? 0).toString() + (message.swipeId ?? 0).toString() + (message.swipes?.length ?? 0).toString();
            return hashCode(hashd);
        }

        // Indices run from newest to oldest; DOM order follows (col-reverse).
        for(const i of indices){
            const message = messages[i];
            if(!message) continue;
            const messageLargePortrait = largePortraitOf(message);
            const isRerollTarget = i === lastRealCharIdx;
            const activeStreamingMessage = i === activeStreamingIndex && message.role === 'char';
            const currentHash = hashOf(i);
            currentHashes.add(currentHash);
            if(!hashes.has(currentHash)){
                const b = document.createElement('div');
                b.setAttribute('x-hashed', currentHash.toString());
                b.classList.add('chat-message-container');
                b.dataset.chatIdx = i.toString();
                b.dataset.sizeKey = sizeKeyOf(i);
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
                const nextElement = nextHash === 0 ? null : mountElements.get(nextHash);
                if(nextElement){
                    chatBody.insertBefore(b, nextElement.nextSibling);
                }
                else{
                    chatBody.prepend(b);
                }
                newlyMounted.push(b)
            }
            else{
                const parked = mountElements.get(currentHash)
                if(parked && parked.parentElement !== chatBody){
                    // Back from the parking lot: put it in its place again.
                    const nextElement = nextHash === 0 ? null : mountElements.get(nextHash);
                    if(nextElement){
                        chatBody.insertBefore(parked, nextElement.nextSibling);
                    }
                    else{
                        chatBody.prepend(parked);
                    }
                    newlyMounted.push(parked)
                }
                const inst = mountInstances.get(currentHash)
                inst?.updateStreamingDisplay?.({
                    isOptimizedStreamingMessage: activeStreamingMessage,
                    streamingOptimizationMode: performanceMode,
                    rawStreamingText: message.data,
                })
                // A message that stopped being the reroll target must also drop its
                // swipe-delete control: onDeleteSwipe acts on the current last message.
                inst?.updateRerollTarget?.(rerollTargetState(message, isRerollTarget))
            }
            nextHash = currentHash;

        }

        //@ts-expect-error Set<T> requires type arg, and Set.difference needs 'esnext' lib (polyfilled by Core-js)
        const toRemove:Set<number> = hashes.difference(currentHashes);
        toRemove.forEach((hash) => {
            const element = mountElements.get(hash);
            if(element && windowingActive && isPinned(element)){
                const i = Number(element.dataset.chatIdx)
                if(Number.isInteger(i) && i >= 0 && i < messages.length && hashOf(i) === hash){
                    if(element.parentElement === chatBody && element.dataset.sizeKey){
                        const height = element.getBoundingClientRect().height
                        if(height > 0){
                            setSize(element.dataset.sizeKey, height)
                        }
                    }
                    park(element)
                    currentHashes.add(hash)
                    return
                }
            }
            if(element && windowingActive && element.dataset.sizeKey && element.parentElement === chatBody){
                // Remember the final height so the padding that replaces it is exact.
                const height = element.getBoundingClientRect().height
                if(height > 0){
                    setSize(element.dataset.sizeKey, height)
                }
            }
            const inst = mountInstances.get(hash);
            if(inst){
                unmount(inst);
                mountInstances.delete(hash);
            }
            if(element){
                resizeObserver?.unobserve(element)
                element.remove();
            }
            mountElements.delete(hash);
        });

        hashes = currentHashes;

        if(!windowingActive){
            return
        }

        // Unmounting may have measured sizes the padding was computed without;
        // recompute it so the padding matches the cache exactly.
        if(toRemove.size > 0){
            const last = lastIndex()
            if(mountedRange && last >= 0){
                const sizeOf = sizeOfFor(last)
                setPadding(sumSizes(sizeOf, 0, last - mountedRange.hi - 1), sumSizes(sizeOf, last - mountedRange.lo + 1, last))
            }
        }

        for(const el of newlyMounted){
            const height = el.getBoundingClientRect().height
            if(height > 0 && el.dataset.sizeKey){
                setSize(el.dataset.sizeKey, height)
            }
            resizeObserver?.observe(el)
        }

        if(anchor && anchor.el.isConnected && geo){
            const shift = anchor.el.getBoundingClientRect().top - anchor.top
            if(Math.abs(shift) >= 0.5 || scrollDebt !== 0){
                adjustScroll(geo.scroller, shift)
            }
        }
        else if(geo && scrollDebt !== 0){
            adjustScroll(geo.scroller, 0)
        }

        if(newlyMounted.length > 0){
            // Real heights may differ from the estimates: re-check the window.
            scheduleWindowUpdate()
        }
    };

    onDestroy(() => {
        console.log('Unmounting Chats');
        stopWindowing()
        hashes.clear();
        mountInstances.forEach((inst) => {
            unmount(inst);
        });
        mountInstances.clear();
        mountElements.clear();
        parkingLot?.remove();
        parkingLot = null;
    })

    function checkIfAtBottom() {
        if (!chatBody || !chatBody.parentElement) return true;
        if (!latestMounted) return false;
        const sc = chatBody.parentElement;
        const lastEl = chatBody.firstElementChild;
        if (!lastEl) return true;
        const rect = lastEl.getBoundingClientRect();
        const scRect = sc.getBoundingClientRect();
        return rect.top <= scRect.bottom + 100;
    }

    /** Whether the newest message is (nearly) in view. */
    export const isNearLatest = () => checkIfAtBottom()

    /**
     * Scrolls so that message `index` is mounted and roughly at the top of the
     * view. Without windowing every loaded message is mounted already.
     */
    export const revealMessage = (index: number) => {
        if(!windowingActive || !chatBody) return;
        const last = lastIndex()
        if(last < 0) return;
        const i = Math.max(0, Math.min(index, last))
        const el = Array.from(mountElements.values()).find((e) => Number(e.dataset.chatIdx) === i)
        const geo = viewGeometry()
        if(!geo) return;
        forgiveScrollDebt()
        if(!el){
            const sizeOf = sizeOfFor(last)
            const itemTop = topOf(sizeOf, last - i)
            // Moving scrollTop by +d moves the list up by d (viewEnd drops by d).
            geo.scroller.scrollTop += geo.viewEnd - itemTop
        }
        updateChatBody()
    }

    function scrollLatestIntoChatScreen() {
        if(!chatBody) return;
        const chatScreen = chatBody.parentElement;
        if(!chatScreen) return;
        forgiveScrollDebt()
        if(windowingActive && !latestMounted){
            chatScreen.scrollTop = 0
            updateChatBody()
        }
        const element = chatBody.firstElementChild as HTMLElement | null;
        if(!element) return;
        scrollWithinContainer(element, chatScreen, { block: 'start', behavior: 'instant' });
    }

    export const scrollToLatestMessage = () => {
        if(!chatBody) return;
        hasNewUnreadMessage = false;
        scrollLatestIntoChatScreen();
    }

    let previousLength = 0;
    let previousChatRoomId: string | null = null;

    $effect(() => {
        void $ReloadChatPointer; // Make $effect track ReloadChatPointer changes
        const wasAtBottom = checkIfAtBottom();
        updateChatBody()

        const currentChatRoomId = getCurrentChatRoomId();
        const isSameChat = currentChatRoomId === previousChatRoomId;

        // Only auto-scroll if it's the same chat and new messages were added
        if(isSameChat && messages.length > previousLength){
            const lastMsg = messages[messages.length - 1];
            if(lastMsg && lastMsg.role === 'char' && DBState.db.autoScrollToNewMessage){
                if(wasAtBottom || DBState.db.alwaysScrollToNewMessage){
                    setTimeout(() => {
                        scrollLatestIntoChatScreen();
                    }, 700);
                } else {
                    hasNewUnreadMessage = true;
                }
            }
        }
        previousLength = messages.length;
        previousChatRoomId = currentChatRoomId;
    })

</script>

<div class="flex flex-col-reverse" bind:this={chatBody}></div>
