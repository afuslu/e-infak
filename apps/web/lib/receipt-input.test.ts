import assert from 'node:assert/strict'
import test from 'node:test'
import { parseCents } from './receipt-input'
import { desktopMessage, setPreview, telHref, type Reminder } from './reminders'

test('Makbuz tutarları yanlış ölçeklenmez', () => {
  for (const s of ['1.250,50', '1250.50', '1,250.50']) assert.equal(parseCents(s), 125050)
  assert.equal(parseCents('12.50'), 1250)
  assert.equal(parseCents('1.250'), 125000)
  for (const s of ['12.3.4,56', '1e3', '-1', '1,234', '0.0.0', '1 2', '']) assert.equal(parseCents(s), null)
})

test('Hatırlatıcı önizlemesi ve telefonlar', () => {
  const r = {content:'Özel', donor:{name:'Ada',phone:'05321112233'}} as Reminder
  assert.doesNotMatch(JSON.stringify(desktopMessage(r)), /Ada|Özel|532/)
  setPreview(true)
  assert.match(desktopMessage(r).body, /532/)
  setPreview(false)
  assert.equal(telHref('0532 *** 22 33'), null)
  assert.equal(telHref('+44 20 7123 4567'), 'tel:+442071234567')
  assert.equal(telHref('05321112233'), 'tel:+905321112233')
  assert.equal(telHref('12'), null)
})
