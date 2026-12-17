import { ValidationError } from '../../common/errors.js'
import type { ErrorDetail } from '../../common/errors.js'

export interface NoteMark {
  type: string
  attrs?: Record<string, unknown>
}

export interface NoteNode {
  type: string
  attrs?: Record<string, unknown>
  content?: NoteNode[]
  marks?: NoteMark[]
  text?: string
}

export interface NoteDocument {
  type: 'doc'
  content: NoteNode[]
}

// anything outside these lists is rejected before it ever reaches the database
const ALLOWED_NODES = new Set([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'hardBreak',
  'text',
])

const ALLOWED_MARKS = new Set(['bold', 'italic', 'strike', 'code', 'link'])

const ALLOWED_NODE_ATTRS: Record<string, Set<string>> = {
  heading: new Set(['level']),
}

const ALLOWED_LINK_SCHEMES = new Set(['http:', 'https:', 'mailto:'])

const MAX_NODES = 1000
const MAX_DEPTH = 12
const MAX_TOTAL_TEXT = 50_000

interface WalkState {
  details: ErrorDetail[]
  path: string
  nodeCount: number
  textLength: number
}

function sanitizeMarks(input: unknown, state: WalkState): NoteMark[] | undefined {
  if (input === undefined) {
    return undefined
  }
  if (!Array.isArray(input)) {
    state.details.push({ path: `${state.path}.marks`, message: 'marks must be a list' })
    return undefined
  }
  const marks: NoteMark[] = []
  for (const [index, mark] of input.entries()) {
    if (typeof mark !== 'object' || mark === null) {
      state.details.push({ path: `${state.path}.marks[${index}]`, message: 'mark must be an object' })
      continue
    }
    const raw = mark as { type?: unknown; attrs?: unknown }
    if (typeof raw.type !== 'string' || !ALLOWED_MARKS.has(raw.type)) {
      state.details.push({ path: `${state.path}.marks[${index}].type`, message: `mark type is not allowed` })
      continue
    }
    const clean: NoteMark = { type: raw.type }
    if (raw.type === 'link') {
      const attrs = raw.attrs as Record<string, unknown> | undefined
      const href = attrs?.href
      if (typeof href !== 'string') {
        state.details.push({ path: `${state.path}.marks[${index}].href`, message: 'link needs an href' })
        continue
      }
      try {
        const url = new URL(href)
        if (!ALLOWED_LINK_SCHEMES.has(url.protocol)) {
          state.details.push({
            path: `${state.path}.marks[${index}].href`,
            message: 'links may only point at http, https or mailto addresses',
          })
          continue
        }
        clean.attrs = { href }
      } catch {
        state.details.push({ path: `${state.path}.marks[${index}].href`, message: 'link href must be a full url' })
        continue
      }
    }
    marks.push(clean)
  }
  return marks.length > 0 ? marks : undefined
}

function sanitizeNode(input: unknown, depth: number, state: WalkState): NoteNode | null {
  state.nodeCount += 1
  if (state.nodeCount > MAX_NODES) {
    state.details.push({ path: state.path, message: 'the note has too many blocks' })
    return null
  }
  if (depth > MAX_DEPTH) {
    state.details.push({ path: state.path, message: 'the note is nested too deeply' })
    return null
  }
  if (typeof input !== 'object' || input === null) {
    state.details.push({ path: state.path, message: 'blocks must be objects' })
    return null
  }

  const raw = input as { type?: unknown; attrs?: unknown; content?: unknown; marks?: unknown; text?: unknown }
  if (typeof raw.type !== 'string' || !ALLOWED_NODES.has(raw.type)) {
    state.details.push({ path: `${state.path}.type`, message: 'this formatting is not supported' })
    return null
  }

  const node: NoteNode = { type: raw.type }

  const allowedAttrs = ALLOWED_NODE_ATTRS[raw.type]
  if (allowedAttrs) {
    const attrs = raw.attrs as Record<string, unknown> | undefined
    node.attrs = {}
    for (const key of allowedAttrs) {
      const value = attrs?.[key]
      if (value !== undefined) {
        node.attrs[key] = value
      }
    }
    if (raw.type === 'heading') {
      const level = node.attrs['level']
      if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 6) {
        state.details.push({ path: `${state.path}.attrs.level`, message: 'heading level must be between 1 and 6' })
        return null
      }
    }
  }

  const marks = sanitizeMarks(raw.marks, state)
  if (marks) {
    node.marks = marks
  }

  if (raw.type === 'text') {
    if (typeof raw.text !== 'string') {
      state.details.push({ path: `${state.path}.text`, message: 'text blocks need text' })
      return null
    }
    state.textLength += raw.text.length
    if (state.textLength > MAX_TOTAL_TEXT) {
      state.details.push({ path: state.path, message: 'the note is too long' })
      return null
    }
    node.text = raw.text
    return node
  }

  if (raw.content !== undefined) {
    if (!Array.isArray(raw.content)) {
      state.details.push({ path: `${state.path}.content`, message: 'content must be a list' })
      return null
    }
    node.content = []
    for (const [index, child] of raw.content.entries()) {
      const childState: WalkState = { ...state, path: `${state.path}.content[${index}]` }
      const childNode = sanitizeNode(child, depth + 1, childState)
      state.details.push(...childState.details)
      state.nodeCount = childState.nodeCount
      state.textLength = childState.textLength
      if (childNode) {
        node.content.push(childNode)
      }
    }
  }

  return node
}

// parses and sanitizes a rich text document, rejecting anything the editor
// does not produce. throws a ValidationError when the content breaks the rules.
export function parseNoteContent(input: unknown): NoteDocument {
  const state: WalkState = { details: [], path: 'content', nodeCount: 0, textLength: 0 }

  if (typeof input !== 'object' || input === null) {
    throw new ValidationError('the note content is missing', [{ path: 'content', message: 'content is required' }])
  }
  const raw = input as { type?: unknown; content?: unknown }
  if (raw.type !== 'doc' || !Array.isArray(raw.content)) {
    throw new ValidationError('the note content has an unexpected shape', [
      { path: 'content', message: 'content must be a rich text document' },
    ])
  }

  const content: NoteNode[] = []
  for (const [index, child] of raw.content.entries()) {
    const childState: WalkState = { ...state, path: `content[${index}]` }
    const node = sanitizeNode(child, 1, childState)
    state.details.push(...childState.details)
    state.nodeCount = childState.nodeCount
    state.textLength = childState.textLength
    if (node) {
      content.push(node)
    }
  }

  if (state.details.length > 0) {
    throw new ValidationError('the note content uses unsupported formatting', state.details)
  }

  return { type: 'doc', content }
}

// plain text version of the document, used for search and list excerpts
export function contentToPlainText(doc: NoteDocument): string {
  return nodeToText(doc, 0).trim()
}

function nodeToText(node: NoteNode, depth: number): string {
  if (node.type === 'text') {
    return node.text ?? ''
  }
  if (node.type === 'hardBreak') {
    return '\n'
  }
  if (node.type === 'horizontalRule') {
    return '\n\n'
  }
  const inner = (node.content ?? []).map((child) => nodeToText(child, depth + 1)).join('')
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock') {
    return `${inner}\n`
  }
  if (node.type === 'listItem') {
    return `- ${inner.trim()}\n`
  }
  return inner
}
