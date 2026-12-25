'use strict'
const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { checkRequirements } = require('../lib/requirements')

const PI5 = 'Raspberry Pi 5 Model B Rev 1.0\0'
const PI4 = 'Raspberry Pi 4 Model B Rev 1.4\0'

function run (t, { files = {}, links = {}, ...options }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maiana-'))
  t.after(() => fs.rmSync(root, { recursive: true }))
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), content)
  }
  for (const [name, target] of Object.entries(links)) fs.symlinkSync(target, path.join(root, name))
  const list = checkRequirements({ root, ...options })
  return Object.fromEntries(list.map((r) => [r.id, r]))
}

const connection = (sub = {}, id = 'maiana') => ({
  id, enabled: true, pipeElements: [{ type: 'providers/simple', options: { type: 'NMEA0183', subOptions: { type: 'serial', device: '/dev/ttyAMA0', baudrate: 38400, ...sub } } }]
})
const settings = (...pipedProviders) => ({ pipedProviders })
const steps = (r) => r.steps.map((s) => `${s.text} ${s.code || ''}`).join('\n')

test('a complete Pi 5 setup passes, the debug console does not matter', (t) => {
  const r = run(t, {
    files: { '/proc/device-tree/model': PI5, '/proc/cmdline': 'console=ttyAMA10,115200 console=tty1 root=x', '/dev/ttyAMA0': '' },
    settings: settings(connection()),
    online: true
  })
  assert.deepEqual(Object.values(r).map((x) => x.status), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok'])
  assert.ok(Object.values(r).every((x) => x.steps.length === 0))
})

test('Pi 5 without UART0 shows the config line, or only a reboot if it is set', (t) => {
  const files = { '/proc/device-tree/model': PI5, '/proc/cmdline': '', '/boot/firmware/config.txt': '#dtparam=uart0=on\n' }
  assert.match(steps(run(t, { files, settings: settings() }).uart), /dtparam=uart0=on/)
  files['/boot/firmware/config.txt'] = '[all]\ndtparam=uart0=on\n'
  const r = run(t, { files, settings: settings() }).uart
  assert.equal(r.status, 'fail')
  assert.deepEqual(r.steps.map((s) => s.code), ['sudo reboot'])
})

test('Pi 4: login console on the port behind serial0 is found', (t) => {
  const r = run(t, {
    files: { '/proc/device-tree/model': PI4, '/proc/cmdline': 'console=ttyS0,115200 console=tty1', '/dev/ttyS0': '' },
    links: { '/dev/serial0': 'ttyS0' },
    settings: settings(connection({ device: '/dev/serial0' }))
  })
  assert.equal(r.uart.status, 'ok')
  assert.equal(r.console.status, 'fail')
  assert.equal(r.maiana.status, 'unknown')
})

test('Pi 5: the debug port is refused', (t) => {
  const r = run(t, {
    files: { '/proc/device-tree/model': PI5, '/proc/cmdline': '', '/dev/ttyAMA0': '', '/dev/ttyAMA10': '' },
    links: { '/dev/serial0': 'ttyAMA10' },
    settings: settings(connection({ device: '/dev/serial0' }))
  })
  assert.match(steps(r.access), /ttyAMA0/)
})

test('Pi 4: the Bluetooth port is refused', (t) => {
  const r = run(t, {
    files: { '/proc/device-tree/model': PI4, '/proc/cmdline': '', '/dev/ttyAMA0': '', '/dev/ttyS0': '' },
    links: { '/dev/serial0': 'ttyS0' },
    settings: settings(connection())
  })
  assert.match(steps(r.access), /serial0/)
})

test('in a container the Pi is found via cpuinfo and the steps name the host', (t) => {
  const files = { '/run/.containerenv': '', '/proc/cpuinfo': 'processor\t: 0\nModel\t\t: Raspberry Pi 5 Model B Rev 1.0\n', '/proc/cmdline': 'console=ttyAMA0,115200' }
  const missing = run(t, { files, settings: settings() })
  assert.equal(missing.uart.status, 'fail')
  assert.match(steps(missing.uart), /dtparam=uart0=on/)
  assert.doesNotMatch(steps(missing.uart), /--device|AddDevice/)
  assert.match(steps(missing.console), /terminal on the Pi/)

  // Enabled on the Pi, only the container does not have it yet
  const enabled = { ...files, '/sys/class/tty/ttyAMA0/dev': '204:64' }
  const s = settings(connection())
  const other = run(t, { files: enabled, settings: s })
  assert.match(steps(other.uart), /--device \/dev\/ttyAMA0/)
  assert.doesNotMatch(steps(other.uart), /raspi-config/)
  assert.equal(other.access, undefined)
  const universal = run(t, { files: { ...enabled, '/var/lib/systemd/linger/pi': '' }, settings: s })
  assert.match(steps(universal.uart), /AddDevice=-\/dev\/ttyAMA0/)
  const passed = run(t, { files: { ...files, '/dev/ttyMAIANA': '' }, settings: settings(connection({ device: '/dev/ttyMAIANA' })) })
  assert.equal(passed.uart, undefined)
  assert.equal(passed.access.status, 'ok')
})

test('connection problems are named', (t) => {
  const check = (s, connectionId) => run(t, { settings: s, connectionId }).connection
  assert.match(steps(check(settings())), /Data -> Connections/)
  assert.match(check(settings(connection({ baudrate: 4800 }))).detail, /4800/)
  assert.match(steps(check(settings(connection({ suppress0183event: true })))), /All sentences/)
  assert.match(steps(check(settings(connection({ nmea0183eventSentences: ['VDM'] })))), /All sentences/)
  assert.match(check(settings(connection({}, 'a'), connection({}, 'b'))).detail, /a, b/)
  assert.equal(check(settings(connection({}, 'a'), connection({}, 'b')), 'b').status, 'ok')
  assert.equal(check(undefined).status, 'unknown')
})

test('other computers and USB adapters skip the Raspberry Pi checks', (t) => {
  const usb = { '/dev/ttyUSB0': '' }
  const s = settings(connection({ device: '/dev/ttyUSB0' }))
  assert.equal(run(t, { files: usb, settings: s }).uart, undefined)
  const r = run(t, { files: { ...usb, '/proc/device-tree/model': PI5 }, settings: s })
  assert.equal(r.uart, undefined)
  assert.equal(r.access.status, 'ok')
})
