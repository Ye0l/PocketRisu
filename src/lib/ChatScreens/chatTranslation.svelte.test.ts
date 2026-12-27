import { expect, test, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import ChatBody from './ChatBody.svelte'
import { translateHTML, getLLMCache } from 'src/ts/translator/translator'

vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { autoTranslate: true, translator: 'en', translatorType: 'llm',
        autoTranslateCachedOnly: true, translateBeforeHTMLFormatting: true } },
}))
vi.mock('src/ts/translator/translator', () => ({
    getLLMCache: vi.fn(async () => 'cached'),
    translateHTML: vi.fn(async (text: string) => 'translated ' + text),
}))
vi.mock('src/ts/parser/parser.svelte', () => ({
    ParseMarkdown: async (s: string) => s,
    addMetadataToElement: (s: string) => s,
    trimMarkdown: (s: string) => s,
    resolveInlayPlaceholders: vi.fn(),
}))
vi.mock('src/ts/util', () => ({ sleep: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn() }))
vi.mock('src/ts/process/modules', () => ({}))
vi.mock('src/ts/storage/database.svelte', () => ({}))
vi.mock('src/ts/globalApi.svelte', () => ({}))
vi.mock('src/ts/process/generationState', () => ({ doingChat: {} }))

test.each([false, true])('only translates the finished reply once (raw streaming %s)', async raw => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    const target = document.createElement('div')
    const props = { character: 'character', msgDisplay: 'partial', role: 'char', translated: false,
        retranslate: false, translating: false, modelShortName: '' }
    let view = mount(ChatBody, { target, props: { ...props, isStreaming: true, renderRawStreaming: raw, rawStreamingText: 'partial' } })
    try {
        await tick()
        await vi.runAllTimersAsync()
        expect(target.textContent).toBe('partial')
        expect(getLLMCache).not.toHaveBeenCalled()
        expect(translateHTML).not.toHaveBeenCalled()
        // A fresh mount after the stream (the chat was reopened), even
        // if the final frame repeats the last partial text.
        await unmount(view)
        view = mount(ChatBody, { target, props: { ...props, isStreaming: false } })
        await tick()
        await vi.runAllTimersAsync()
        await tick()
        expect(getLLMCache).toHaveBeenCalledOnce()
        expect(translateHTML).toHaveBeenCalledOnce()
        expect(target.textContent).toBe('translated partial')
    } finally {
        await unmount(view)
        vi.useRealTimers()
    }
})

test.each([false, true])('translates once when the stream ends in place (raw streaming %s)', async raw => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    const target = document.createElement('div')
    const props = $state({ character: 'character', msgDisplay: 'partial', role: 'char', translated: false,
        retranslate: false, translating: false, modelShortName: '', isStreaming: true, renderRawStreaming: raw, rawStreamingText: 'partial' })
    const view = mount(ChatBody, { target, props })
    const settle = async () => { await tick(); await vi.runAllTimersAsync(); await tick() }
    try {
        await settle()
        props.msgDisplay = props.rawStreamingText = 'partial text'
        await settle()
        expect(target.textContent).toBe('partial text')
        expect(translateHTML).not.toHaveBeenCalled()
        // The way Chats ends a stream: same instance, last text unchanged.
        props.isStreaming = props.renderRawStreaming = false
        await settle()
        expect(getLLMCache).toHaveBeenCalledOnce()
        expect(translateHTML).toHaveBeenCalledOnce()
        expect(target.textContent).toBe('translated partial text')
    } finally {
        await unmount(view)
        vi.useRealTimers()
    }
})
