'use client'

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Copy, Eye, EyeOff, Search, Settings } from 'lucide-react'
import LanguageSelector from '@/components/LanguageSelector'
import type { TranslationGlossary } from '@/components/TranslationGlossary'
import type { TextChunkMapping } from '@/components/useMangaTranslator'

type TextTranslatePanelProps = {
  inputText: string
  outputText: string
  textChunkMappings: TextChunkMapping[]
  isTranslating: boolean
  translationProgress: { completed: number; total: number }
  targetLanguage: string
  translationModel: 'google' | 'hachimi'
  theme: 'dark' | 'light'
  textUrl: string
  chapterTitle: string
  isFetchingUrl: boolean
  onTextUrlChange: (value: string) => void
  onOutputChange: (value: string) => void
  onFetchUrl: () => void
  onTargetLanguageChange: (value: string) => void
  onTranslationModelChange: (value: 'google' | 'hachimi') => void
  onTranslate: () => void
  glossary: TranslationGlossary
  onGlossarySave: (entries: TranslationGlossary) => void
  onGlossaryClear: () => void
  onGlossaryAdd: (source: string, replacement: string) => void
  onOpenGlossary: () => void
}

const targetLanguageOptions = [
  { value: 'en', label: 'Tiếng Anh' },
  { value: 'ja', label: 'Tiếng Nhật' },
  { value: 'ko', label: 'Tiếng Hàn' },
  { value: 'zh-CN', label: 'Tiếng Trung' },
  { value: 'es', label: 'Tiếng Tây Ban Nha' },
  { value: 'fr', label: 'Tiếng Pháp' },
  { value: 'de', label: 'Tiếng Đức' },
  { value: 'it', label: 'Tiếng Ý' },
  { value: 'pt', label: 'Tiếng Bồ Đào Nha' },
  { value: 'ru', label: 'Tiếng Nga' },
  { value: 'vi', label: 'Tiếng Việt' },
]

export default function TextTranslatePanel({
  inputText = '', outputText = '', textChunkMappings = [], isTranslating = false, targetLanguage = 'vi',
  theme = 'dark', textUrl, chapterTitle, isFetchingUrl, onTextUrlChange,
  onOutputChange, onFetchUrl, onTargetLanguageChange, onTranslationModelChange, onTranslate, translationProgress,
  translationModel = 'google',
  glossary, onGlossarySave, onGlossaryClear, onGlossaryAdd, onOpenGlossary,
}: TextTranslatePanelProps) {
  const editorRef = useRef<HTMLDivElement>(null)
  const editorShellRef = useRef<HTMLDivElement>(null)
  const lastTextRef = useRef(outputText)
  const [selectedPhrase, setSelectedPhrase] = useState('')
  const [sourceDraft, setSourceDraft] = useState('')
  const [replacementDraft, setReplacementDraft] = useState('')
  const [selectionPosition, setSelectionPosition] = useState({ top: 0, left: 0 })
  const [showOriginal, setShowOriginal] = useState(false)
  const autoOriginalRef = useRef(false)
  const displayText = showOriginal ? inputText : outputText

  useEffect(() => {
    if (inputText.trim() && !outputText.trim()) {
      autoOriginalRef.current = true
      setShowOriginal(true)
    } else if (outputText.trim() && autoOriginalRef.current) {
      autoOriginalRef.current = false
      setShowOriginal(false)
    }
  }, [inputText, outputText])

  useLayoutEffect(() => {
    const editor = editorRef.current
    if (!editor || document.activeElement === editor) return
    const pageScrollY = window.scrollY
    const editorScrollTop = editor.scrollTop
    if (editor.innerText !== displayText) editor.innerText = displayText
    editor.scrollTop = editorScrollTop
    // Thay chunk có thể làm chiều cao nội dung thay đổi; giữ nguyên vị trí
    // người dùng đang đọc để phần gốc chưa dịch không bị nhìn như biến mất.
    window.scrollTo({ top: pageScrollY, left: window.scrollX, behavior: 'auto' })
    lastTextRef.current = displayText
  }, [displayText])

  const handleEditorInput = () => {
    const editor = editorRef.current
    if (!editor) return

    const previousText = lastTextRef.current
    const nextText = editor.innerText
    let prefixLength = 0
    while (
      prefixLength < previousText.length &&
      prefixLength < nextText.length &&
      previousText[prefixLength] === nextText[prefixLength]
    ) prefixLength += 1

    let suffixLength = 0
    while (
      suffixLength < previousText.length - prefixLength &&
      suffixLength < nextText.length - prefixLength &&
      previousText[previousText.length - 1 - suffixLength] === nextText[nextText.length - 1 - suffixLength]
    ) suffixLength += 1

    const oldValue = previousText.slice(prefixLength, previousText.length - suffixLength)
    const newValue = nextText.slice(prefixLength, nextText.length - suffixLength)

    // Đây là editor thay thế, không phải textarea: không cho xóa hoặc chèn
    // tự do. Phần mới phải thay thế một phần đã có trong bản dịch.
    if (!oldValue || !newValue.trim()) {
      editor.innerText = previousText
      return
    }

    const replacedText = previousText.split(oldValue).join(newValue)
    editor.innerText = replacedText
    lastTextRef.current = replacedText
    onOutputChange(replacedText)
  }

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Backspace' || event.key === 'Delete') event.preventDefault()
  }

  const getOriginalSelection = (start: number, end: number, selectedText: string) => {
    if (!inputText.trim()) return ''
    const matchingChunk = textChunkMappings.find((mapping) => (
      mapping.translated.trim() && selectedText.trim() && mapping.translated.includes(selectedText.trim())
    ))
    if (matchingChunk?.source.trim()) {
      const sourceChars = [...matchingChunk.source]
      const translatedChars = [...matchingChunk.translated]
      const selectedStart = matchingChunk.translated.indexOf(selectedText.trim())
      const selectedCenter = Math.max(0, selectedStart + Math.floor(selectedText.trim().length / 2))
      const sourceCenter = Math.round((selectedCenter / Math.max(1, translatedChars.length)) * sourceChars.length)
      const cjkIndexes = sourceChars
        .map((character, index) => /[\u3400-\u9fff]/u.test(character) ? index : -1)
        .filter((index) => index >= 0)
      if (cjkIndexes.length > 0) {
        const nearest = cjkIndexes.reduce((best, index) => (
          Math.abs(index - sourceCenter) < Math.abs(best - sourceCenter) ? index : best
        ), cjkIndexes[0])
        const estimatedLength = Math.max(1, Math.min(8, Math.round((selectedText.trim().length / Math.max(1, translatedChars.length)) * cjkIndexes.length)))
        const half = Math.floor(estimatedLength / 2)
        const startIndex = Math.max(0, nearest - half)
        const candidate = sourceChars.slice(startIndex, startIndex + estimatedLength).join('')
        if (candidate && [...candidate].every((character) => /[\u3400-\u9fff]/u.test(character))) return candidate
      }
      return ''
    }
    const sourceLines = inputText.split('\n')
    const outputLines = lastTextRef.current.split('\n')
    let outputOffset = 0
    for (let index = 0; index < outputLines.length; index += 1) {
      const outputLine = outputLines[index]
      const lineStart = outputOffset
      const lineEnd = lineStart + outputLine.length
      if (start <= lineEnd && end >= lineStart) {
        const sourceLine = sourceLines[index] || inputText
        const localStart = Math.max(0, start - lineStart)
        const outputParts = outputLine.split(/(?<=[。！？!?…\.])\s+/).filter(Boolean)
        const sourceParts = sourceLine.split(/(?<=[。！？!?…\.])\s+/).filter(Boolean)
        let partOffset = 0
        for (let partIndex = 0; partIndex < outputParts.length; partIndex += 1) {
          const part = outputParts[partIndex]
          if (localStart <= partOffset + part.length) {
            return sourceParts.length === outputParts.length ? (sourceParts[partIndex] || '').trim() : ''
          }
          partOffset += part.length + 1
        }
        return ''
      }
      outputOffset += outputLine.length + 1
    }
    return ''
  }

  const handleEditorSelection = () => {
    const selection = window.getSelection()
    const editor = editorRef.current
    if (!selection || !editor || selection.isCollapsed || !selection.toString().trim()) return
    if (!editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return
    const range = selection.getRangeAt(0)
    const beforeRange = document.createRange()
    beforeRange.selectNodeContents(editor)
    beforeRange.setEnd(range.startContainer, range.startOffset)
    const start = beforeRange.toString().length
    const end = start + selection.toString().length
    setSelectedPhrase(selection.toString())
    setSourceDraft(getOriginalSelection(start, end, selection.toString()))
    setReplacementDraft(selection.toString())
    const rect = selection.getRangeAt(0).getBoundingClientRect()
    const shellRect = editorShellRef.current?.getBoundingClientRect()
    if (!shellRect) return
    const toolbarWidth = Math.min(430, shellRect.width - 24)
    const belowTop = rect.bottom - shellRect.top + 8
    const top = belowTop + 76 <= shellRect.height
      ? belowTop
      : Math.max(8, rect.top - shellRect.top - 84)
    setSelectionPosition({
      top,
      left: Math.max(12, Math.min(shellRect.width - toolbarWidth - 12, rect.left - shellRect.left)),
    })
  }

  const applySelectedPhrase = () => {
    const source = sourceDraft.trim()
    const replacement = replacementDraft.trim()
    if (!selectedPhrase.trim() || !source || !replacement) return
    const nextText = lastTextRef.current.split(selectedPhrase).join(replacement)
    if (editorRef.current) editorRef.current.innerText = nextText
    lastTextRef.current = nextText
    onOutputChange(nextText)
    onGlossaryAdd(source, replacement)
    setSelectedPhrase('')
    setSourceDraft('')
    setReplacementDraft('')
    setSelectionPosition({ top: 0, left: 0 })
    window.getSelection()?.removeAllRanges()
  }

  const dark = theme === 'dark'

  return (
    <div className="block">
      <aside className={`hidden self-start rounded-3xl border p-4 shadow-2xl backdrop-blur sm:p-6 lg:sticky lg:top-6 lg:h-fit ${dark ? 'border-zinc-800 bg-zinc-900/70 shadow-black/30' : 'border-zinc-200 bg-white/85 shadow-zinc-300/40'}`}>
        <div className="space-y-4">
          <div>
            <div className="mb-2 text-sm font-semibold">Lấy nội dung chương</div>
            <p className={`mb-3 text-xs leading-relaxed ${dark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              Dán URL chương truyện rồi lấy nội dung.
            </p>
            <label className="mb-3 block">
              <span className={`mb-2 block text-sm font-medium ${dark ? 'text-zinc-300' : 'text-zinc-700'}`}>Model dịch</span>
              <select value={translationModel} onChange={(event) => onTranslationModelChange(event.target.value as 'google' | 'hachimi')} className={`w-full rounded-xl border px-4 py-3 text-sm outline-none ${dark ? 'border-zinc-700 bg-black/40 text-zinc-200' : 'border-zinc-300 bg-white text-zinc-900'}`}>
                <option value="google">Google Translate</option>
                <option value="hachimi">HachimiMT (ONNX/WebGPU)</option>
              </select>
            </label>
            <input type="url" value={textUrl} onChange={(event) => onTextUrlChange(event.target.value)} placeholder="Nhập URL chương truyện" className={`mb-3 w-full rounded-xl border px-4 py-3 text-sm outline-none ${dark ? 'border-zinc-700 bg-black/40 text-zinc-200 placeholder:text-zinc-500' : 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400'}`} />
            <button type="button" onClick={onFetchUrl} disabled={isFetchingUrl || isTranslating || !textUrl.trim()} className={`w-full rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50 ${dark ? 'bg-white text-black' : 'bg-zinc-900 text-white'}`}>
              {isFetchingUrl ? 'Đang lấy...' : 'Lấy nội dung'}
            </button>
            {chapterTitle && <div className={`mt-3 rounded-xl px-3 py-2 text-xs font-semibold leading-relaxed ${dark ? 'bg-zinc-800 text-zinc-200' : 'bg-zinc-100 text-zinc-800'}`}>{chapterTitle}</div>}
          </div>

          <div className={`h-px ${dark ? 'bg-zinc-800' : 'bg-zinc-200'}`} />
          <LanguageSelector label="Dịch sang" value={targetLanguage} options={targetLanguageOptions} theme={theme} onChange={onTargetLanguageChange} />
          <button type="button" onClick={onTranslate} disabled={isTranslating || !inputText.trim()} className={`w-full rounded-2xl px-4 py-3 text-sm font-semibold disabled:opacity-50 ${dark ? 'bg-white text-black' : 'bg-zinc-900 text-white'}`}>
            {isTranslating ? 'Đang dịch...' : 'Dịch'}
          </button>
        </div>
      </aside>

      <section className="min-w-0">
        <div className={`rounded-3xl border p-4 backdrop-blur sm:p-6 ${dark ? 'border-zinc-800 bg-zinc-900/70' : 'border-zinc-200 bg-white/85'}`}>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold">{showOriginal ? 'Văn bản gốc' : 'Bản dịch'}</h2>
              <p className="mt-1 text-xs text-zinc-500">{isTranslating ? `Đang dịch từng đoạn${translationProgress.total ? ` (${translationProgress.completed}/${translationProgress.total})` : '...'}` : showOriginal ? 'Nội dung gốc của chương.' : 'Nhấn giữ để bôi đen rồi sửa trực tiếp trên bản dịch.'}</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <select value={translationModel} onChange={(event) => onTranslationModelChange(event.target.value as 'google' | 'hachimi')} className={`h-10 rounded-xl border px-3 text-xs font-semibold outline-none ${dark ? 'border-zinc-700 bg-zinc-900 text-zinc-200' : 'border-zinc-300 bg-white text-zinc-700'}`} aria-label="Model dịch">
                <option value="google">Google Translate</option>
                <option value="hachimi">HachimiMT (ONNX/WebGPU)</option>
              </select>
              <button type="button" onClick={() => setShowOriginal((value) => !value)} className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition ${dark ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800' : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100'}`} aria-pressed={showOriginal}>
              {showOriginal ? <EyeOff size={15} /> : <Eye size={15} />}
              Văn bản gốc
              </button>
            </div>
          </div>
          <div className="mb-4 flex items-end justify-end gap-3">
            <div className="w-48"><LanguageSelector label="Dịch sang" value={targetLanguage} options={targetLanguageOptions} theme={theme} onChange={onTargetLanguageChange} /></div>
            <button type="button" onClick={onTranslate} disabled={isTranslating || !inputText.trim()} className={`h-10 rounded-xl px-4 text-sm font-semibold disabled:opacity-50 ${dark ? 'bg-white text-black' : 'bg-zinc-900 text-white'}`}>
              {isTranslating ? 'Đang dịch...' : 'Dịch'}
            </button>
          </div>
          <div ref={editorShellRef} className="relative isolate">
          <div ref={editorRef} contentEditable={!showOriginal} suppressContentEditableWarning role="textbox" aria-label={showOriginal ? 'Văn bản gốc' : 'Nội dung bản dịch có thể chỉnh sửa'} data-placeholder="Bản dịch sẽ xuất hiện ở đây." spellCheck={false} onInput={handleEditorInput} onKeyDown={handleEditorKeyDown} onMouseUp={() => window.setTimeout(handleEditorSelection, 0)} onKeyUp={() => window.setTimeout(handleEditorSelection, 0)} onSelect={() => window.setTimeout(handleEditorSelection, 0)} className={`min-h-[520px] whitespace-pre-wrap rounded-2xl border p-5 text-base leading-8 outline-none empty:before:text-zinc-500 empty:before:content-[attr(data-placeholder)] focus:ring-2 ${showOriginal ? 'cursor-default' : ''} ${dark ? 'border-zinc-700 bg-black/40 text-zinc-100 focus:ring-zinc-500' : 'border-zinc-300 bg-white text-zinc-900 focus:ring-zinc-400'}`} />
          {selectedPhrase && (
            <>
              <div className="pointer-events-none absolute inset-0 z-10 rounded-2xl bg-black/20 backdrop-blur-[1px]" />
              <div style={{ top: selectionPosition.top, left: selectionPosition.left, zIndex: 9999 }} className={`absolute w-[min(370px,calc(100%-24px))] rounded-xl border p-2.5 shadow-2xl ${dark ? 'border-zinc-700 bg-zinc-950 text-zinc-100' : 'border-zinc-300 bg-white text-zinc-900'}`}>
                <div className="mb-2 flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 text-[10px] text-zinc-500">Văn bản gốc</div>
                    <div className="truncate text-sm" title={sourceDraft}>{sourceDraft || 'Chưa xác định được cụm gốc'}</div>
                  </div>
                  <button type="button" onClick={() => navigator.clipboard?.writeText(sourceDraft || selectedPhrase)} aria-label="Sao chép văn bản gốc" title="Sao chép" className="rounded-lg border p-1.5"><Copy size={15} /></button>
                  <button type="button" onClick={() => window.open(`https://www.google.com/search?q=${encodeURIComponent(sourceDraft || selectedPhrase)}`, '_blank', 'noopener,noreferrer')} aria-label="Tìm văn bản gốc trên Google" title="Tìm kiếm" className="rounded-lg border p-1.5"><Search size={15} /></button>
                  <button type="button" onClick={onOpenGlossary} aria-label="Mở quản lý từ dịch" title="Mở quản lý" className="rounded-lg border p-2"><Settings size={16} /></button>
                  <button type="button" onClick={() => { setSelectedPhrase(''); setSourceDraft('') }} aria-label="Đóng khung sửa" title="Đóng" className="rounded-lg border px-2 py-1 text-lg font-bold leading-none">X</button>
                </div>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 text-[10px] text-zinc-500">Bản dịch / bản sửa</div>
                    <input value={replacementDraft} onChange={(event) => setReplacementDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') applySelectedPhrase(); if (event.key === 'Escape') setSelectedPhrase('') }} className={`h-9 w-full min-w-0 rounded-lg border px-3 text-sm outline-none ${dark ? 'border-zinc-600 bg-black/30 focus:border-zinc-400' : 'border-zinc-300 bg-white focus:border-zinc-500'}`} aria-label="Bản dịch cần sửa" />
                  </div>
                  <button type="button" onClick={applySelectedPhrase} disabled={!replacementDraft.trim() || replacementDraft.trim() === selectedPhrase.trim()} className="h-10 rounded-lg border px-3 text-xs font-semibold disabled:opacity-50">Đổi</button>
                </div>
              </div>
            </>
          )}
          </div>
        </div>
      </section>
    </div>
  )
}
