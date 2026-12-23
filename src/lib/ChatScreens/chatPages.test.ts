import { describe, expect, it } from 'vitest'
import { buildChatPages, findChatPage } from './chatPages'

const chat = (roles: string) => [...roles].map((c) => ({
    role: c === 'u' ? 'user' as const : 'char' as const,
    isComment: c === '#',
}))
const ranges = (roles: string, greetingBlank = false) =>
    buildChatPages(chat(roles), greetingBlank).map((p) => [p.start, p.end])

describe('buildChatPages', () => {
    it('gives the greeting its own page', () => {
        expect(buildChatPages([])).toEqual([{ greeting: true, start: 0, end: -1 }])
        expect(ranges('uc')).toEqual([[0, -1], [0, 1]])
    })

    it('does not spend a page on a blank greeting', () => {
        expect(ranges('ucuc', true)).toEqual([[0, 1], [2, 3]])
    })

    it('keeps a turn together and starts a page after each reply', () => {
        expect(ranges('ucuuccu')).toEqual([[0, -1], [0, 1], [2, 4], [5, 5], [6, 6]])
    })

    it('adds the reply to the page of the message it answers', () => {
        expect(ranges('ucu').length).toBe(ranges('ucuc').length)
    })

    it('leaves comments on the page they follow', () => {
        expect(ranges('uc#uc')).toEqual([[0, -1], [0, 2], [3, 4]])
    })
})

describe('findChatPage', () => {
    it('finds the page of a message', () => {
        const pages = buildChatPages(chat('ucuc'))
        expect([-1, 0, 1, 2, 3, 4].map((i) => findChatPage(pages, i))).toEqual([0, 1, 1, 2, 2, -1])
    })
})
