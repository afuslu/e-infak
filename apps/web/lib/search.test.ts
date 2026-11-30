import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foldTr } from './search'

test('arama: büyük/küçük harf ve Türkçe karakter fark etmez', () => {
  assert.equal(foldTr('MEHMET YILMAZ'), 'mehmet yilmaz')
  assert.equal(foldTr('yılmaz'), foldTr('YILMAZ'))
  assert.equal(foldTr('ŞÜKRÜ ÇİÇEK'), 'sukru cicek')
  assert.ok(foldTr('İSMAİL IŞIK').includes(foldTr('ışık')))
  assert.equal(foldTr(null), '')
})
