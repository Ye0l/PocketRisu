import type { Message } from 'src/ts/storage/database.svelte'

export type ChatPage = {
    /** The greeting is shown on this page, above its messages. */
    greeting: boolean
    /** First and last message index. `end < start`: the greeting alone. */
    start: number
    end: number
}

/**
 * Splits a chat into pages for the page view. A page is one turn: what the
 * user wrote and the reply to it. The next message after a reply opens a new
 * page; comments stay with the message they follow. A page keeps its place
 * while its reply is still being written.
 */
export function buildChatPages(
    messages: readonly Pick<Message, 'role' | 'isComment'>[],
    greetingBlank = false
): ChatPage[] {
    let page: ChatPage = { greeting: true, start: 0, end: -1 }
    const pages = [page]
    let replied = !greetingBlank
    for (let i = 0; i < messages.length; i++) {
        const isComment = !!messages[i].isComment
        if (replied && !isComment) {
            page = { greeting: false, start: i, end: i }
            pages.push(page)
            replied = false
        }
        page.end = i
        if (messages[i].role === 'char' && !isComment) {
            replied = true
        }
    }
    return pages
}

/** The page a message is on. */
export function findChatPage(pages: readonly ChatPage[], messageIndex: number): number {
    if (messageIndex < 0) {
        return 0
    }
    return pages.findIndex((page) => messageIndex >= page.start && messageIndex <= page.end)
}
