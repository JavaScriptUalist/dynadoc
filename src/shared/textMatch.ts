/**
 * Copyright (C) 2024 Dashmake Inc.
 *
 * This file is part of DDoc Office.
 *
 * DDoc Office is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * DDoc Office is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with DDoc Office.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * Shared text matching utilities for search and find/replace across both
 * main (sidebar search) and renderer (find bar) processes.
 *
 * Key features:
 * - Unicode whole-word matching using \p{L}\p{N}\p{M}_ instead of ASCII \b
 * - NFC normalization for matching composed and decomposed text
 * - Accent folding (ignore accents) with offset mapping back to original text
 * - Case-insensitive search using regex `i` flag (preserves positions)
 * - Graceful fallback for regex patterns invalid with `u` flag
 *
 * This module is used by:
 * - Sidebar search (createSearchRegExp in main process)
 * - Sidebar replace
 * - highlightMatch (sidebar to editor)
 * - Find bar (CustomFindReplaceExtension)
 */

export interface TextMatchOptions {
  caseSensitive?: boolean
  wholeWord?: boolean
  isRegex?: boolean
  ignoreAccents?: boolean
}

export interface TextMatchRange {
  /** Start offset in the original (pre-normalized) text */
  start: number
  /** End offset in the original (pre-normalized) text */
  end: number
  /** The matched text from the original string */
  match: string
}

/**
 * Escape special regex characters in a string.
 */
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Unicode word character class: letters, numbers, marks, and underscore.
 * Used for whole-word matching instead of ASCII-only \b.
 */
const UNICODE_WORD_CHAR = '[\\p{L}\\p{N}\\p{M}_]'

/**
 * Remove combining marks (accents) from text.
 * Uses NFD to decompose, removes \p{M} (combining marks), then NFC.
 */
function removeAccents(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC')
}

/**
 * Build an array where index i gives the original string offset for
 * character i in the transformed string.
 *
 * This handles:
 * - NFD to NFC normalization (combining chars merged)
 * - Accent removal (combining chars removed)
 */
function buildCharToOriginalMap(original: string, transformed: string): number[] {
  // If they're equal, simple identity map
  if (original === transformed) {
    const map: number[] = []
    let offset = 0
    for (const char of original) {
      map.push(offset)
      offset += char.length
    }
    map.push(offset) // End position
    return map
  }

  // Build character arrays
  const origChars = [...original]
  const transChars = [...transformed]

  // Build offset arrays for original
  const origOffsets: number[] = []
  let offset = 0
  for (const char of origChars) {
    origOffsets.push(offset)
    offset += char.length
  }
  origOffsets.push(offset)

  // For each transformed character, find its original position
  // This is a simplified heuristic that works for NFC normalization and accent removal
  const map: number[] = []

  // Use NFC normalized versions for comparison
  const origNfc = original.normalize('NFC')
  const origNfcChars = [...origNfc]

  // For accent removal: match the base characters
  const origNoAccents = removeAccents(original)
  const origNoAccentsChars = [...origNoAccents]

  // Build a map from NFC chars to original offsets
  const nfcToOrigOffset: number[] = []
  if (origNfc === original) {
    // Original was already NFC
    for (let i = 0; i <= origChars.length; i++) {
      nfcToOrigOffset.push(origOffsets[i] ?? origOffsets[origOffsets.length - 1])
    }
  } else {
    // Original was NFD, build mapping
    // Each NFC char corresponds to one or more NFD chars
    let origIdx = 0
    for (let nfcIdx = 0; nfcIdx < origNfcChars.length; nfcIdx++) {
      nfcToOrigOffset.push(origOffsets[origIdx] ?? origOffsets[origOffsets.length - 1])
      const nfcChar = origNfcChars[nfcIdx]
      const nfdExpansion = [...nfcChar.normalize('NFD')].length
      origIdx += nfdExpansion
    }
    nfcToOrigOffset.push(origOffsets[origOffsets.length - 1])
  }

  // Now map transformed to original
  // Transformed is either NFC (from NFD original) or accent-removed
  if (transformed === origNfc) {
    return nfcToOrigOffset
  }

  // Accent-removed case: map through the accent removal process
  // The accent-removed string has fewer chars than NFC
  let nfcIdx = 0
  for (let transIdx = 0; transIdx < transChars.length; transIdx++) {
    // Find the matching NFC char (skipping removed marks)
    while (nfcIdx < origNfcChars.length) {
      const nfcChar = origNfcChars[nfcIdx]
      const nfcNoAccent = removeAccents(nfcChar)
      if (nfcNoAccent === transChars[transIdx]) {
        map.push(nfcToOrigOffset[nfcIdx] ?? 0)
        nfcIdx++
        break
      }
      // This NFC char was entirely an accent, skip it
      nfcIdx++
    }
  }
  map.push(nfcToOrigOffset[nfcToOrigOffset.length - 1] ?? original.length)

  return map
}

/**
 * Convert a character index to a string offset.
 */
function charIndexToOffset(charMap: number[], charIndex: number): number {
  if (charIndex <= 0) return charMap[0] ?? 0
  if (charIndex >= charMap.length) return charMap[charMap.length - 1] ?? 0
  return charMap[charIndex] ?? 0
}

/**
 * Convert a string offset to a character index.
 */
function stringOffsetToCharIndex(text: string, offset: number): number {
  let charIdx = 0
  let strOffset = 0
  for (const char of text) {
    if (strOffset >= offset) return charIdx
    strOffset += char.length
    charIdx++
  }
  return charIdx
}

/**
 * Create a regex pattern for matching, with options for whole-word and case sensitivity.
 * Uses Unicode-aware boundaries for whole-word matching.
 *
 * @param query - The search query (should be NFC normalized)
 * @param options - Match options
 * @returns RegExp or null if the query is empty/invalid
 */
export function createMatchRegex(query: string, options: TextMatchOptions = {}): RegExp | null {
  if (!query) return null

  const { caseSensitive = false, wholeWord = false, isRegex = false } = options

  let source: string
  if (isRegex) {
    source = query
  } else {
    source = escapeRegex(query)
  }

  // Wrap with Unicode word boundaries if whole word is requested
  const pattern = wholeWord
    ? `(?<!${UNICODE_WORD_CHAR})(?:${source})(?!${UNICODE_WORD_CHAR})`
    : source

  const flags = caseSensitive ? 'g' : 'gi'

  // Try with `u` flag for Unicode support
  try {
    return new RegExp(pattern, flags + 'u')
  } catch {
    // Some patterns are invalid with `u` flag (e.g., lone `{` or `\-` outside class)
    // Fall back to non-Unicode mode
    try {
      // For non-Unicode mode, use simpler word boundaries
      const fallbackPattern = wholeWord ? `\\b(?:${source})\\b` : source
      return new RegExp(fallbackPattern, flags)
    } catch {
      return null
    }
  }
}

/**
 * Find all matches of a query in text, returning ranges in the original text.
 *
 * Key behaviors:
 * - Always normalizes both text and query to NFC before matching
 * - When ignoreAccents is true, matches accent-folded text but returns original positions
 * - Uses Unicode word boundaries for whole-word matching
 * - Case-insensitive search uses regex `i` flag, not toLowerCase(), preserving positions
 *
 * @param text - The text to search in (can be NFC or NFD)
 * @param query - The search query (can be NFC or NFD)
 * @param options - Match options
 * @returns Array of match ranges in the original text
 */
export function findTextMatches(
  text: string,
  query: string,
  options: TextMatchOptions = {}
): TextMatchRange[] {
  if (!text || !query) return []

  const { ignoreAccents = false, isRegex = false } = options

  // Normalize both to NFC for consistent matching
  const normalizedText = text.normalize('NFC')
  const normalizedQuery = query.normalize('NFC')

  // Determine search text and query
  let searchText: string
  let searchQuery: string

  if (ignoreAccents && !isRegex) {
    searchText = removeAccents(normalizedText)
    searchQuery = removeAccents(normalizedQuery)
  } else {
    searchText = normalizedText
    searchQuery = normalizedQuery
  }

  // Build offset mapping from search text back to original
  const charMap = buildCharToOriginalMap(text, searchText)

  // Create the regex
  const regex = createMatchRegex(searchQuery, { ...options, ignoreAccents: false })
  if (!regex) return []

  const results: TextMatchRange[] = []
  let match: RegExpExecArray | null

  while ((match = regex.exec(searchText)) !== null) {
    const matchStartOffset = match.index
    const matchEndOffset = matchStartOffset + match[0].length

    // Convert string offsets to character indices in search text
    const startCharIdx = stringOffsetToCharIndex(searchText, matchStartOffset)
    const endCharIdx = stringOffsetToCharIndex(searchText, matchEndOffset)

    // Map to original text offsets
    const start = charIndexToOffset(charMap, startCharIdx)
    const end = charIndexToOffset(charMap, endCharIdx)

    // Extract the actual matched text from the original
    const matchedText = text.slice(start, end)

    results.push({
      start,
      end,
      match: matchedText
    })

    // Prevent infinite loop for zero-length matches
    if (match[0].length === 0) {
      regex.lastIndex++
    }
  }

  return results
}

/**
 * Check if a single position is at a word boundary.
 * Used for whole-word validation in contexts where regex can't be used.
 *
 * @param text - The text
 * @param index - Position to check
 * @param direction - 'before' checks the character before index, 'after' checks at index
 * @returns true if the position is at a word boundary
 */
export function isWordBoundary(
  text: string,
  index: number,
  direction: 'before' | 'after'
): boolean {
  const checkIdx = direction === 'before' ? index - 1 : index
  if (checkIdx < 0 || checkIdx >= text.length) return true

  // Get the character at the position (handle surrogate pairs)
  const char = text[checkIdx]
  if (!char) return true

  // Check if it's a word character using Unicode properties
  return !/[\p{L}\p{N}\p{M}_]/u.test(char)
}

/**
 * Convenience function: check if `query` matches as a whole word at `index` in `text`.
 */
export function isWholeWordMatch(text: string, index: number, queryLength: number): boolean {
  return isWordBoundary(text, index, 'before') && isWordBoundary(text, index + queryLength, 'after')
}
