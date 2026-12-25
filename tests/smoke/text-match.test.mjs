/**
 * Smoke test for the shared textMatch module.
 * Validates Unicode whole-word matching, NFC/NFD normalization, and accent folding.
 *
 * Run: node tests/smoke/text-match.test.mjs
 * Part of test:ci via test:smoke:text-match
 */

import * as esbuild from 'esbuild'
import { strict as assert } from 'node:assert'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')

// Bundle the textMatch module for Node
const result = await esbuild.build({
  entryPoints: [path.join(ROOT, 'src/shared/textMatch.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  target: 'node22'
})

const code = result.outputFiles[0].text
const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
const { findTextMatches, createMatchRegex, isWholeWordMatch } = await import(dataUrl)

// Test data: the sample sentence from the issue
const SAMPLE = 'Société générale, élan, café crème, Ångström, naïve'
const SAMPLE_NFD = SAMPLE.normalize('NFD')
const TURKISH = 'İstanbul İzmir'
const KOREAN = '한국어'
const GERMAN = 'Straße'
const FRENCH_LIGATURE = 'œuvre'

console.log('--- Text Match Smoke Tests ---\n')

let passed = 0
let failed = 0

function test(name, fn) {
  try {
    fn()
    console.log(`✓ ${name}`)
    passed++
  } catch (err) {
    console.error(`✗ ${name}`)
    console.error(`  ${err.message}`)
    failed++
  }
}

// === Whole Word Tests ===

test('whole word: Société found as word in NFC text', () => {
  const matches = findTextMatches(SAMPLE, 'Société', { wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'Société')
})

test('whole word: élan found as word', () => {
  const matches = findTextMatches(SAMPLE, 'élan', { wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'élan')
})

test('whole word: café found as word', () => {
  const matches = findTextMatches(SAMPLE, 'café', { wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'café')
})

test('whole word: naïve found as word', () => {
  const matches = findTextMatches(SAMPLE, 'naïve', { wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'naïve')
})

test('whole word: Ångström found as word', () => {
  const matches = findTextMatches(SAMPLE, 'Ångström', { wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'Ångström')
})

test('whole word: soci NOT found inside Société', () => {
  const matches = findTextMatches(SAMPLE, 'soci', { wholeWord: true })
  assert.equal(matches.length, 0)
})

test('whole word: g NOT found inside générale', () => {
  const matches = findTextMatches(SAMPLE, 'g', { wholeWord: true })
  assert.equal(matches.length, 0)
})

test('whole word: générale found as word', () => {
  const matches = findTextMatches(SAMPLE, 'générale', { wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'générale')
})

// === NFC/NFD Tests ===

test('NFD text found by NFC query', () => {
  const matches = findTextMatches(SAMPLE_NFD, 'Société', { wholeWord: false })
  assert.equal(matches.length, 1)
  // The match should be in the original NFD string's coordinates
  const matchedText = SAMPLE_NFD.slice(matches[0].start, matches[0].end)
  // When normalized, they should be equal
  assert.equal(matchedText.normalize('NFC'), 'Société')
})

test('NFC text found by NFD query', () => {
  const nfdQuery = 'Société'.normalize('NFD')
  const matches = findTextMatches(SAMPLE, nfdQuery, { wholeWord: false })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'Société')
})

test('NFD text, whole word: Société found', () => {
  const matches = findTextMatches(SAMPLE_NFD, 'Société', { wholeWord: true })
  assert.equal(matches.length, 1)
})

test('NFD text, whole word: soci NOT found inside Société', () => {
  const matches = findTextMatches(SAMPLE_NFD, 'soci', { wholeWord: true })
  assert.equal(matches.length, 0)
})

// === Ignore Accents Tests ===

test('ignore accents: societe finds Société', () => {
  const matches = findTextMatches(SAMPLE, 'societe', { ignoreAccents: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'Société')
})

test('ignore accents: generale finds générale', () => {
  const matches = findTextMatches(SAMPLE, 'generale', { ignoreAccents: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'générale')
})

test('ignore accents: elan finds élan', () => {
  const matches = findTextMatches(SAMPLE, 'elan', { ignoreAccents: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'élan')
})

test('ignore accents: cafe finds café', () => {
  const matches = findTextMatches(SAMPLE, 'cafe', { ignoreAccents: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'café')
})

test('ignore accents: naive finds naïve', () => {
  const matches = findTextMatches(SAMPLE, 'naive', { ignoreAccents: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'naïve')
})

test('ignore accents: Angstrom finds Ångström', () => {
  const matches = findTextMatches(SAMPLE, 'Angstrom', { ignoreAccents: true, caseSensitive: false })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'Ångström')
})

test('ignore accents + whole word: societe finds Société as word', () => {
  const matches = findTextMatches(SAMPLE, 'societe', { ignoreAccents: true, wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'Société')
})

test('ignore accents + whole word: soci NOT found inside Société', () => {
  const matches = findTextMatches(SAMPLE, 'soci', { ignoreAccents: true, wholeWord: true })
  assert.equal(matches.length, 0)
})

test('ignore accents: highlight covers original characters', () => {
  const matches = findTextMatches(SAMPLE, 'cafe', { ignoreAccents: true })
  assert.equal(matches.length, 1)
  // The range should cover exactly 'café' in the original
  const slice = SAMPLE.slice(matches[0].start, matches[0].end)
  assert.equal(slice, 'café')
})

test('ignore accents on NFD text: covers original NFD characters', () => {
  const matches = findTextMatches(SAMPLE_NFD, 'cafe', { ignoreAccents: true })
  assert.equal(matches.length, 1)
  const slice = SAMPLE_NFD.slice(matches[0].start, matches[0].end)
  // NFD café has 5 code points (c, a, f, e, combining acute)
  assert.equal(slice.normalize('NFC'), 'café')
})

// === Case Sensitivity Tests ===

test('case insensitive: societe finds Société', () => {
  const matches = findTextMatches(SAMPLE, 'SOCIÉTÉ', { caseSensitive: false })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'Société')
})

test('case sensitive: SOCIÉTÉ does NOT find Société', () => {
  const matches = findTextMatches(SAMPLE, 'SOCIÉTÉ', { caseSensitive: true })
  assert.equal(matches.length, 0)
})

// === Turkish İ Test (lowercase changes length) ===
// The issue's concern: toLowerCase() on İ produces 'i̇' (2 code units), shifting positions.
// Our fix: use regex i flag instead of toLowerCase(), so positions stay correct.

test('Turkish İ: search with same case finds correct range', () => {
  const matches = findTextMatches(TURKISH, 'İstanbul', { caseSensitive: false })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].start, 0)
  assert.equal(matches[0].end, 8)
  assert.equal(matches[0].match, 'İstanbul')
})

test('Turkish İ: case-insensitive with İ in query finds İstanbul', () => {
  // Using İ in both query and text should work
  const matches = findTextMatches(TURKISH, 'İSTANBUL', { caseSensitive: false })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'İstanbul')
})

test('Turkish İ: positions are not shifted after İ', () => {
  // If toLowerCase() was used, positions after İ would be shifted by 1
  // The key test: find the second word and verify its position is correct
  const matches = findTextMatches(TURKISH, 'İzmir', { caseSensitive: false })
  assert.equal(matches.length, 1)
  // İstanbul is chars 0-7, space is 8, İzmir starts at 9
  assert.equal(matches[0].start, 9)
  assert.equal(matches[0].end, 14)
  assert.equal(matches[0].match, 'İzmir')
})

test('Turkish: regular i search does not match İ (JavaScript limitation)', () => {
  // Note: JavaScript regex i flag does not perform Turkish case folding
  // This is expected behavior and documented as a limitation
  const matches = findTextMatches(TURKISH, 'istanbul', { caseSensitive: false })
  // This may or may not match depending on JS engine; we don't require it
  // The important thing is that if we DO match, positions are correct
  if (matches.length > 0) {
    assert.equal(matches[0].start, 0)
    assert.equal(matches[0].end, 8)
  }
})

// === Korean Test (NFD expansion) ===

test('Korean: 한국어 found in NFC text', () => {
  const matches = findTextMatches(KOREAN, '한국어', { wholeWord: false })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, '한국어')
})

test('Korean: NFD 한국어 found in NFD text', () => {
  const koreanNfd = KOREAN.normalize('NFD')
  const matches = findTextMatches(koreanNfd, '한국어', { wholeWord: false })
  assert.equal(matches.length, 1)
  // Match offsets should be in original NFD coordinates
  const slice = koreanNfd.slice(matches[0].start, matches[0].end)
  assert.equal(slice.normalize('NFC'), '한국어')
})

// === German ß Test ===

test('German: Straße found', () => {
  const matches = findTextMatches(GERMAN, 'Straße', { wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'Straße')
})

test('German: strasse does NOT find Straße without special folding', () => {
  // ß does not decompose to ss via NFD, so accent folding won't help
  const matches = findTextMatches(GERMAN, 'strasse', { ignoreAccents: true, caseSensitive: false })
  // This is expected to fail - ß is not an accent
  assert.equal(matches.length, 0)
})

// === French Ligature Test ===

test('French: œuvre found', () => {
  const matches = findTextMatches(FRENCH_LIGATURE, 'œuvre', { wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'œuvre')
})

test('French: oeuvre does NOT find œuvre (ligature, not accent)', () => {
  // œ does not decompose via NFD, so it's not found
  const matches = findTextMatches(FRENCH_LIGATURE, 'oeuvre', { ignoreAccents: true })
  assert.equal(matches.length, 0)
})

// === Regex Mode Tests ===

test('regex mode: pattern works', () => {
  const matches = findTextMatches(SAMPLE, 'caf[eé]', { isRegex: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'café')
})

test('regex mode: invalid pattern with u flag falls back gracefully', () => {
  // A lone { is invalid with u flag but valid without
  const regex = createMatchRegex('test{', { isRegex: true })
  // Should not throw, should create a regex
  assert.ok(regex instanceof RegExp)
})

test('regex mode: whole word with regex', () => {
  const matches = findTextMatches(SAMPLE, 'élan', { isRegex: true, wholeWord: true })
  assert.equal(matches.length, 1)
  assert.equal(matches[0].match, 'élan')
})

// === Word Boundary Helper Tests ===

test('isWholeWordMatch: café is whole word at position', () => {
  const idx = SAMPLE.indexOf('café')
  assert.ok(isWholeWordMatch(SAMPLE, idx, 'café'.length))
})

test('isWholeWordMatch: soci inside Société is NOT whole word', () => {
  const idx = SAMPLE.indexOf('Soci')
  assert.ok(!isWholeWordMatch(SAMPLE, idx, 4))
})

// === Multiple Matches ===

test('multiple matches: finds all occurrences', () => {
  const text = 'café coffee café tea café'
  const matches = findTextMatches(text, 'café', { wholeWord: true })
  assert.equal(matches.length, 3)
  for (const m of matches) {
    assert.equal(m.match, 'café')
  }
})

test('multiple matches with ignore accents', () => {
  const text = 'café coffee cafe tea café'
  const matches = findTextMatches(text, 'cafe', { ignoreAccents: true, wholeWord: true })
  assert.equal(matches.length, 3)
})

// === Empty/Edge Cases ===

test('empty query returns no matches', () => {
  const matches = findTextMatches(SAMPLE, '')
  assert.equal(matches.length, 0)
})

test('empty text returns no matches', () => {
  const matches = findTextMatches('', 'test')
  assert.equal(matches.length, 0)
})

test('query not in text returns no matches', () => {
  const matches = findTextMatches(SAMPLE, 'xyz123')
  assert.equal(matches.length, 0)
})

// === Summary ===
console.log(`\n--- Results: ${passed} passed, ${failed} failed ---`)

if (failed > 0) {
  process.exit(1)
}
