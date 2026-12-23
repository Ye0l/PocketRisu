<script lang="ts">
    import { ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon } from "@lucide/svelte";
    import { language } from "src/lang";

    let { index, count, onGo }: {
        index: number
        count: number
        onGo: (index: number) => void
    } = $props();

    const buttonClass = "w-9 h-9 rounded-full text-textcolor2 hover:text-textcolor hover:bg-primary/20 flex items-center justify-center transition-colors disabled:opacity-30 disabled:pointer-events-none"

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
    <button class={buttonClass} disabled={index <= 0} aria-label={language.chatPageFirst} onclick={() => onGo(0)}>
        <ChevronsLeftIcon size={18} />
    </button>
    <button class={buttonClass} disabled={index <= 0} aria-label={language.chatPagePrev} onclick={() => onGo(index - 1)}>
        <ChevronLeftIcon size={18} />
    </button>
    <input
        type="number"
        inputmode="numeric"
        min="1"
        max={count}
        value={index + 1}
        aria-label={language.chatPage}
        class="w-12 text-center text-textcolor bg-transparent rounded-md border border-transparent hover:border-darkborderc focus:border-textcolor outline-hidden"
        onfocus={(e) => e.currentTarget.select()}
        onchange={(e) => commit(e.currentTarget)}
        onkeydown={(e) => {
            if(e.key === 'Enter'){
                e.currentTarget.blur()
            }
        }}
    />
    <span>/ {count}</span>
    <button class={buttonClass} disabled={index >= count - 1} aria-label={language.chatPageNext} onclick={() => onGo(index + 1)}>
        <ChevronRightIcon size={18} />
    </button>
    <button class={buttonClass} disabled={index >= count - 1} aria-label={language.chatPageLast} onclick={() => onGo(count - 1)}>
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
