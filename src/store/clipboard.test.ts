import { afterEach, describe, expect, it, vi } from 'vitest'
import { cutSelectionToClipboard, parseClipboard } from './clipboard'
import { useDoc } from './document'
import { useDocuments } from './documents'

// Mirrors the marker in clipboard.ts. If the prefix there ever changes, this fails on purpose:
// clipboards written by deployed versions would silently stop pasting.
const PREFIX = 'kg-clip/v1:'

describe('parseClipboard', () => {
  it('ignores anything that is not our payload', () => {
    expect(parseClipboard(null)).toBeNull()
    expect(parseClipboard(undefined)).toBeNull()
    expect(parseClipboard('')).toBeNull()
    expect(parseClipboard('some ordinary text')).toBeNull()
    expect(parseClipboard('{"looks":"like json"}')).toBeNull()
  })

  it('never throws on a corrupt payload', () => {
    expect(parseClipboard(PREFIX + 'not json at all')).toBeNull()
    expect(parseClipboard(PREFIX + '{"not":"an array"}')).toBeNull()
    expect(parseClipboard(PREFIX + '[]')).toBeNull()
    expect(parseClipboard(PREFIX + '[{"type":"from-the-future"}]')).toBeNull()
  })

  it('parses and sanitizes a valid payload', () => {
    const els = parseClipboard(
      PREFIX + JSON.stringify([{ id: 'r1', type: 'rect', params: { width: 10, height: 5 }, pen: 2 }]),
    )
    expect(els).toHaveLength(1)
    expect(els![0]).toMatchObject({ id: 'r1', type: 'rect', pen: 2 })
    expect(els![0].transform).toBeDefined() // backfilled by the sanitizer
  })
})

describe('cutSelectionToClipboard', () => {
  afterEach(() => {
    useDoc.setState(useDoc.getInitialState())
    useDocuments.setState(useDocuments.getInitialState())
    vi.unstubAllGlobals()
  })

  it('keeps the selection when writing to the clipboard is denied', async () => {
    const id = useDoc.getState().addElement('rect', { width: 10, height: 5 })
    const writeText = vi.fn().mockRejectedValue(new DOMException('Clipboard denied', 'NotAllowedError'))
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await cutSelectionToClipboard()

    expect(writeText).toHaveBeenCalledOnce()
    expect(useDoc.getState().elements.map((el) => el.id)).toEqual([id])
    expect(useDoc.getState().selectedIds).toEqual([id])
  })

  it('removes the selection after a successful write', async () => {
    const id = useDoc.getState().addElement('rect', { width: 10, height: 5 })
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await cutSelectionToClipboard()

    expect(parseClipboard(writeText.mock.calls[0][0])?.map((el) => el.id)).toEqual([id])
    expect(useDoc.getState().elements).toEqual([])
  })

  it('keeps both elements if the selection changes while writing', async () => {
    const firstId = useDoc.getState().addElement('rect', { width: 10, height: 5 })
    const secondId = useDoc.getState().addElement('rect', { width: 10, height: 5 })
    useDoc.getState().selectMany([firstId])
    let finishWrite!: () => void
    const pendingWrite = new Promise<void>((resolve) => {
      finishWrite = resolve
    })
    vi.stubGlobal('navigator', { clipboard: { writeText: () => pendingWrite } })

    const cut = cutSelectionToClipboard()
    useDoc.getState().selectMany([secondId])
    finishWrite()
    await cut

    expect(useDoc.getState().elements.map((el) => el.id)).toEqual([firstId, secondId])
    expect(useDoc.getState().selectedIds).toEqual([secondId])
  })

  it('keeps the elements if the active document changes while writing', async () => {
    const id = useDoc.getState().addElement('rect', { width: 10, height: 5 })
    useDocuments.setState({ activeId: 'original' })
    let finishWrite!: () => void
    const pendingWrite = new Promise<void>((resolve) => {
      finishWrite = resolve
    })
    vi.stubGlobal('navigator', { clipboard: { writeText: () => pendingWrite } })

    const cut = cutSelectionToClipboard()
    // Duplicating a document switches its ID while leaving its canvas state intact.
    useDocuments.setState({ activeId: 'duplicate' })
    finishWrite()
    await cut

    expect(useDoc.getState().elements.map((el) => el.id)).toEqual([id])
  })
})
