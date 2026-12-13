import { describe, expect, test } from 'vitest'
import type { Category, SourceResult, Status } from './scan.ts'
import { advice, explainDetection, overall } from './verdict.ts'

const r = (status: Status, detection?: string, category: Category = 'av'): SourceResult => ({
  sourceId: 'x',
  name: 'X',
  category,
  status,
  detection,
  checkedAt: '',
  raw: {},
})
const clean = (n: number) => Array.from({ length: n }, () => r('clean'))

describe('overall', () => {
  test('пороги', () => {
    expect(overall(clean(10))).toBe('clean')
    expect(overall([...clean(9), r('suspicious', 'HEUR/AGEN.1')])).toBe('suspicious')
    expect(overall([...clean(8), r('malicious', 'a'), r('malicious', 'b')])).toBe('suspicious')
    expect(overall([...clean(7), r('malicious', 'a'), r('malicious', 'b'), r('malicious', 'c')])).toBe('danger')
  })
  test('вредоносный вердикт песочницы сразу «опасно»', () => {
    expect(overall([...clean(9), r('malicious', 'Stealer', 'sandbox')])).toBe('danger')
  })
  test('никто не знает файл — «нет данных», а не «чисто»', () => {
    expect(overall([r('unknown'), r('error')])).toBe('unknown')
    expect(advice('unknown', [r('unknown')])?.key).toBe('unknown')
  })
  test('ошибки и «нет данных» не считаются детектами', () => {
    expect(overall([r('error'), r('unknown'), r('clean')])).toBe('clean')
  })
})

describe('explainDetection', () => {
  test.each([
    ['Trojan:Win32/Wacatac.B!ml', 'trojan'],
    ['HEUR:Trojan-PSW.Win32.Stealer.gen', 'stealer'],
    ['not-a-virus:HEUR:AdWare.Win32.Agent', 'pua'],
    ['Ransom:Win32/LockBit.A', 'ransom'],
    ['EICAR-Test-File (not a virus)', 'eicar'],
    ['HEUR/AGEN.1317225', 'heuristic'],
    ['Win32/Virut.NBP', 'virus'],
    ['Xyz.123', 'unknown'],
    [undefined, 'unknown'],
  ])('%s → %s', (name, kind) => {
    expect(explainDetection(name).kind).toBe(kind)
  })
})

describe('advice', () => {
  test('чистый файл без совета', () => {
    expect(advice('clean', clean(5))).toBeNull()
  })
  test('EICAR распознаётся как тест', () => {
    const res = [r('malicious', 'EICAR-Test-File'), r('malicious', 'EICAR-Test-File'), r('malicious', 'Win.Test.EICAR_HDB-1')]
    expect(advice(overall(res), res)?.key).toBe('eicar')
  })
  test('одиночная PUA — вероятно ложное срабатывание', () => {
    const res = [...clean(5), r('suspicious', 'PUA:Win32/Presenoker')]
    expect(advice(overall(res), res)?.key).toBe('falsePositive')
  })
  test('уверенное «вредоносно» без названия — осторожность, а не ложная тревога', () => {
    const res = [r('malicious', 'Known malicious (malshare.com)'), r('suspicious', undefined)]
    expect(advice(overall(res), res)?.key).toBe('caution')
  })
  test('два трояна — осторожность, а не ложная тревога', () => {
    const res = [...clean(5), r('malicious', 'Trojan.A'), r('malicious', 'Trojan.B')]
    expect(advice(overall(res), res)?.key).toBe('caution')
  })
  test('опасно — не открывать', () => {
    const res = [r('malicious', 'Trojan.A'), r('malicious', 'Trojan.B'), r('malicious', 'Trojan.C')]
    expect(advice(overall(res), res)?.key).toBe('danger')
  })
})
