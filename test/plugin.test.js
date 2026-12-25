'use strict'
const { test } = require('node:test')
const assert = require('node:assert')
const { EventEmitter } = require('node:events')
const { parse, validateStation, versionWarnings } = require('../lib/protocol')
const { Maiana } = require('../lib/device')
const createPlugin = require('..')
const { fakeMaiana, nmea } = require('./fake')

const boat = { mmsi: '211234567', name: 'Seestern', callsign: 'DA1234', type: 36, length: 11, beam: 4, portOffset: 2, bowOffset: 9 }

function setup (opts) {
  let device
  const fake = fakeMaiana((l) => device.receive(l), opts)
  device = new Maiana({ write: fake.command, timeoutMs: 20, rebootTimeoutMs: 20 })
  return { device, fake }
}

test('parser rejects corrupted, truncated and foreign sentences', () => {
  assert.equal(parse(nmea('PAITXCFG,1,1,0,1,0')).softwareTx, false)
  assert.equal(parse('$PAITXCFG,1,1,0,1,0*00'), null)
  assert.equal(parse(nmea('PAITXCFG,1,1,0')), null)
  assert.equal(parse('!AIVDM,1,1,,A,x,0*00'), null)
})

test('invalid station data is refused before anything is sent', () => {
  const { device, fake } = setup()
  for (const bad of [{ mmsi: '123' }, { name: 'A,B' }, { length: '11.5' }, { type: 99 }, { bowOffset: 12 }, { portOffset: '' }]) {
    assert.throws(() => device.saveStation({ ...boat, ...bad }), { statusCode: 400 })
  }
  assert.equal(validateStation(boat).name, 'SEESTERN')
  assert.deepEqual(fake.log, [])
})

test('first save keeps a factory-new device silent and reboots it', async () => {
  const { device, fake } = setup()
  await device.saveStation(boat)
  assert.ok(fake.log.indexOf('tx off') < fake.log.findIndex((c) => c.startsWith('station ')))
  assert.equal(fake.softTx, false)
  assert.equal(fake.active[1], 'SEESTERN')
})

test('saving keeps TX on when it was on with station data', async () => {
  const { device, fake } = setup({ eeprom: [211234567, 'OLD', '', 36, 11, 4, 2, 9] })
  await device.saveStation(boat)
  assert.equal(fake.softTx, true)
  assert.ok(!fake.log.includes('tx off'))
})

test('survives lost and corrupted answers', async () => {
  const { device, fake } = setup({ drop: (n) => [0, 2, 5, 9, 10, 14].includes(n), corrupt: (n) => [3, 7, 12].includes(n) })
  await device.saveStation(boat)
  await device.setSoftwareTx(true)
  assert.equal(fake.softTx, true)
  assert.equal(fake.active[1], 'SEESTERN')
})

test('unconfirmed restart is reported and leaves a new device silent', async () => {
  const { device, fake } = setup({ drop: (n, body) => body.startsWith('PAISYS') })
  await assert.rejects(device.saveStation(boat), /power-cycle/)
  assert.equal(fake.softTx, false)
})

test('a silent device is an error, never a silent success', async () => {
  const { device } = setup({ drop: () => true })
  await assert.rejects(device.setSoftwareTx(false), /did not confirm/)
})

test('TX cannot be switched on without station data', async () => {
  const { device, fake } = setup()
  await assert.rejects(device.setSoftwareTx(true), { statusCode: 409 })
  assert.ok(!fake.log.includes('tx on'))
})

test('parallel operations run one after another', async () => {
  const { device, fake } = setup({ eeprom: [211234567, 'X', '', 36, 11, 4, 2, 9] })
  await Promise.all([device.setSoftwareTx(false), device.refresh(), device.setSoftwareTx(true), device.setSoftwareTx(false)])
  assert.equal(fake.softTx, false)
})

test('noise history ignores "no measurement" and radio errors are kept', () => {
  const { device } = setup()
  for (const body of ['PAINF,A,0xff', 'PAINF,A,0x28', 'PAINF,A,0x50', 'PAITX,A,18', 'PAIERR,RFIC,1']) device.receive(nmea(body))
  assert.deepEqual(device.state.noiseHistory.A, [40, 80])
  assert.equal(device.state.lastTx.A.messageType, '18')
  assert.equal(device.state.errors[0].detail, 'RFIC,1')
})

test('warns about old hardware and firmware only', () => {
  assert.deepEqual(versionWarnings({ hardwareRevision: '11.3.0', firmwareRevision: '4.4.1' }), [])
  assert.deepEqual(versionWarnings({ hardwareRevision: '11.x', firmwareRevision: '3.3.1' }), [])
  assert.equal(versionWarnings({ hardwareRevision: '10.9', firmwareRevision: '3.3.0' }).length, 2)
})

test('plugin: PUT switches TX over the Signal K serial events', async () => {
  const app = new EventEmitter()
  const published = {}
  let put
  const fake = fakeMaiana((l) => app.emit('nmea0183', l), { eeprom: [211234567, 'X', '', 36, 11, 4, 2, 9] })
  app.on('serial-maiana-toStdout', fake.command)
  Object.assign(app, {
    setPluginStatus () {},
    setPluginError () {},
    handleMessage: (id, d) => d.updates.forEach((u) => (u.values || []).forEach((v) => { published[v.path] = v.value })),
    registerPutHandler: (ctx, path, fn) => { put = fn },
    onPropertyValues: (name, cb) => { cb([undefined, { value: { id: 'gps' } }, { value: { id: 'maiana' } }]); return () => {} }
  })
  const plugin = createPlugin(app)
  plugin.start({})
  const result = await new Promise((resolve) => {
    assert.equal(put('vessels.self', 'sensors.ais.maiana.softwareTx', false, resolve).state, 'PENDING')
  })
  assert.equal(result.statusCode, 200)
  assert.equal(fake.softTx, false)
  assert.equal(published['sensors.ais.maiana.softwareTx'], false)
  assert.equal(published['sensors.ais.maiana.station.mmsi'], '211234567')
  assert.equal(put('', '', 'maybe').statusCode, 400)
  plugin.stop()
  assert.equal(app.listenerCount('nmea0183'), 0)
})
