<script lang="ts">
    import { ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon } from "@lucide/svelte";
    import { language } from "src/lang";

    let { index, count, onGo, onTurn, screen = null }: {
        index: number
        count: number
        onGo: (index: number) => void
        onTurn: (direction: 1 | -1) => void
        /** Pages are cut into screens: the one shown. */
        screen?: { index: number, count: number } | null
    } = $props();

    const buttonClass = "w-9 h-9 rounded-full text-textcolor2 hover:text-textcolor hover:bg-primary/20 flex items-center justify-center transition-colors disabled:opacity-30 disabled:pointer-events-none"

    let atStart = $derived(index <= 0 && (!screen || screen.index <= 0))
    let atEnd = $derived(index >= count - 1 && (!screen || screen.index >= screen.count - 1))

    function commit(input: HTMLInputElement) {
        const page = Math.floor(input.valueAsNumber)
        if(Number.isFinite(page) && page !== index + 1){
            onGo(Math.min(Math.max(page, 1), count) - 1)
        }
        // onGo may land on the page already shown.
        input.value = String(index + 1)
    }
</script>

<nav class="chat-page-bar flex items-center justify-center gap-1 text-sm text-textcolor2" aria-label={language.chatPage}>
    <button class={buttonClass} disabled={index <= 0} aria-label={screen ? language.chatTurnPrev : language.chatPageFirst} onclick={() => onGo(screen ? index - 1 : 0)}>
        <ChevronsLeftIcon size={18} />
    </button>
    <button class={buttonClass} disabled={atStart} aria-label={language.chatPagePrev} onclick={() => onTurn(-1)}>
        <ChevronLeftIcon size={18} />
    </button>
    <input
        type="number"
        inputmode="numeric"
        min="1"
        max={count}
        value={index + 1}
        aria-label={language.chatPage}
        class="w-10 text-center text-textcolor bg-transparent rounded-md border border-transparent hover:border-darkborderc focus:border-textcolor outline-hidden"
        onfocus={(e) => e.currentTarget.select()}
        onchange={(e) => commit(e.currentTarget)}
        onkeydown={(e) => {
            if(e.key === 'Enter'){
                e.currentTarget.blur()
            }
        }}
    />
    <span>/ {count}</span>
    {#if screen}
        <span aria-hidden="true">·</span>
        <span class="chat-page-screen tabular-nums"><span class="text-textcolor">{screen.index + 1}</span>{` / ${screen.count}`}</span>
    {/if}
    <button class={buttonClass} disabled={atEnd} aria-label={language.chatPageNext} onclick={() => onTurn(1)}>
        <ChevronRightIcon size={18} />
    </button>
    <button class={buttonClass} disabled={index >= count - 1} aria-label={screen ? language.chatTurnNext : language.chatPageLast} onclick={() => onGo(screen ? index + 1 : count - 1)}>
        <ChevronsRightIcon size={18} />
    </button>
</nav>

<style>
    input {
        appearance: textfield;
    }
    input::-webkit-outer-spin-button,
    input::-webkit-inner-spin-button {
        appearance: none;
        margin: 0;
    }
</style>
