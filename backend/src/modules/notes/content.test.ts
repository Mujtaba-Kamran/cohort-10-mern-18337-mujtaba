import { expect } from 'chai'
import { contentToPlainText, parseNoteContent } from './content.js'
import { ValidationError } from '../../common/errors.js'

function parseOrError(content: unknown): { doc?: ReturnType<typeof parseNoteContent>; error?: ValidationError } {
  try {
    return { doc: parseNoteContent(content) }
  } catch (err) {
    return { error: err as ValidationError }
  }
}

describe('note content sanitizer', () => {
  const simpleDoc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello world' }] }],
  }

  it('accepts a document the editor would produce', () => {
    const doc = parseNoteContent(simpleDoc)
    expect(doc.type).to.equal('doc')
    expect(doc.content).to.have.length(1)
  })

  it('rejects a non document root', () => {
    const { error, doc } = parseOrError({ type: 'blob', content: [] })
    expect(doc).to.equal(undefined)
    expect(error).to.be.instanceOf(ValidationError)
  })

  it('rejects node types outside the allowlist', () => {
    const { error } = parseOrError({
      type: 'doc',
      content: [{ type: 'spoiler', content: [{ type: 'text', text: 'surprise' }] }],
    })
    expect(error).to.be.instanceOf(ValidationError)
    expect((error as ValidationError).details?.some((detail) => detail.message.includes('not supported'))).to.equal(true)
  })

  it('rejects javascript links but allows https and mailto', () => {
    const bad = parseOrError({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'click', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }],
        },
      ],
    })
    expect(bad.error).to.be.instanceOf(ValidationError)

    const https = parseOrError({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'site', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
          ],
        },
      ],
    })
    expect(https.error).to.equal(undefined)

    const mailto = parseOrError({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'me', marks: [{ type: 'link', attrs: { href: 'mailto:a@b.com' } }] }] },
      ],
    })
    expect(mailto.error).to.equal(undefined)
  })

  it('rejects mark types outside the allowlist', () => {
    const { error } = parseOrError({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'rainbow' }] }] }],
    })
    expect(error).to.be.instanceOf(ValidationError)
  })

  it('rejects heading levels outside 1 to 6', () => {
    const { error } = parseOrError({
      type: 'doc',
      content: [{ type: 'heading', attrs: { level: 9 }, content: [{ type: 'text', text: 'big' }] }],
    })
    expect(error).to.be.instanceOf(ValidationError)
  })

  it('rejects documents nested too deeply', () => {
    let node: Record<string, unknown> = { type: 'text', text: 'deep' }
    for (let i = 0; i < 20; i += 1) {
      node = { type: 'blockquote', content: [node] }
    }
    const { error } = parseOrError({ type: 'doc', content: [node] })
    expect(error).to.be.instanceOf(ValidationError)
  })

  it('rejects documents that are too long', () => {
    const longText = 'a'.repeat(60_000)
    const { error } = parseOrError({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: longText }] }],
    })
    expect(error).to.be.instanceOf(ValidationError)
  })

  it('turns the document into plain text with line breaks', () => {
    const text = contentToPlainText(
      parseNoteContent({
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'plan' }] },
          {
            type: 'bulletList',
            content: [
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'buy milk' }] }] },
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'walk dog' }] }] },
            ],
          },
        ],
      }),
    )
    expect(text).to.equal('plan\n- buy milk\n- walk dog')
  })
})
