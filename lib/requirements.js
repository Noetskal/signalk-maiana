#!/usr/bin/env node
'use strict'
// Checks what the plugin needs. Only reads, never changes the system.
// Used by the plugin panel; also runs on its own: node lib/requirements.js
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const BAUD = 38400
const CONFIG_FILES = ['/boot/firmware/config.txt', '/boot/config.txt']

/** The connection the plugin uses: the configured one, else one named "maiana", else the only one. */
function chooseConnection (ids, wanted) {
  if (wanted) return ids.includes(wanted) ? wanted : null
  const named = ids.filter((id) => /maiana/i.test(id))
  if (named.length === 1) return named[0]
  return ids.length === 1 ? ids[0] : null
}

function serialConnections (settings) {
  return (settings.pipedProviders || []).filter((p) => p.enabled !== false).flatMap((p) => {
    const options = p.pipeElements?.[0]?.options
    const sub = options?.subOptions
    return options?.type === 'NMEA0183' && sub?.type === 'serial' ? [{ id: p.id, ...sub }] : []
  })
}

/**
 * Returns a list of { id, label, status, detail, steps }.
 * status: ok, fail or unknown. A step is { text, code? }.
 *   settings      Signal K settings, null if not readable
 *   connectionId  connection ID from the plugin settings
 *   online        true/false if known, undefined if the plugin is not running
 */
function checkRequirements ({ settings, connectionId, online, root = '/', nodeVersion = process.versions.node } = {}) {
  const at = (p) => path.join(root, p)
  const read = (p) => {
    try {
      return fs.readFileSync(at(p), 'utf8').replace(/\0/g, '')
    } catch (e) {
      return null
    }
  }
  const exists = (p) => fs.existsSync(at(p))
  const results = []
  const add = (id, label, status, detail, steps = []) => results.push({ id, label, status, detail, steps: status === 'ok' ? [] : steps })

  add('node', 'Node.js 20 or newer', parseInt(nodeVersion) >= 20 ? 'ok' : 'fail', `Version ${nodeVersion}`,
    [{ text: 'Install Node.js 20 or newer, then restart Signal K.' }])

  // Containers hide the device tree, but not the model line in cpuinfo.
  const model = (read('/proc/device-tree/model') || /^Model\s*:\s*(.+)$/m.exec(read('/proc/cpuinfo') || '')?.[1] || '').trim()
  const isPi = /Raspberry Pi/i.test(model)
  const isPi5 = /Raspberry Pi (5|500|Compute Module 5)\b/i.test(model)
  const container = exists('/.dockerenv') || exists('/run/.containerenv')
  // The Signal K Universal Installer mounts this folder into its container.
  const universalInstaller = container && exists('/var/lib/systemd/linger')
  const defaultPort = isPi5 ? '/dev/ttyAMA0' : '/dev/serial0'

  const connections = settings ? serialConnections(settings) : []
  const chosen = chooseConnection(connections.map((c) => c.id), connectionId)
  const connection = connections.find((c) => c.id === chosen)
  const port = connection?.device || defaultPort
  let device = path.basename(port)
  try {
    device = path.basename(fs.realpathSync(at(port)))
  } catch (e) {}
  let serial0 = null
  try {
    serial0 = path.basename(fs.realpathSync(at('/dev/serial0')))
  } catch (e) {}
  const usesPiPort = /^(serial\d|ttyAMA\d+|ttyS\d+)$/.test(device) || (!exists(port) && !/usb|acm|by-id/i.test(port))

  const onHost = container ? 'In a terminal on the Pi, ' : ''
  const reboot = { text: 'Reboot the Pi.', code: 'sudo reboot' }
  const raspiConfig = [
    { text: `${onHost}open the Raspberry Pi configuration.`.replace(/^o/, 'O'), code: 'sudo raspi-config' },
    { text: 'Interface Options -> Serial Port: login shell "No", serial port hardware "Yes".' }
  ]

  const passThrough = (p) => universalInstaller
    ? [
        { text: 'In a terminal on the Pi, open the container file of the Universal Installer.', code: 'nano ~/.config/containers/systemd/signalk-server.container' },
        { text: 'Find the line "=== END USER ADDITIONS ===" (Ctrl+W searches) and insert this line directly above it.', code: `AddDevice=-${p}` },
        { text: 'Save with Ctrl+O and Enter, then close with Ctrl+X.' },
        { text: 'Reboot the Pi. Signal K then starts with the port. Your data and plugins stay.', code: 'sudo reboot' }
      ]
    : [{ text: 'Recreate the container with this additional option. A restart alone is not enough.', code: `--device ${p}` }]
  let uartMissing = false

  if (isPi && usesPiPort) {
    const uartOn = exists(defaultPort) || (container && exists(port))
    const configFile = CONFIG_FILES.find(exists)
    const configured = isPi5 && configFile && /^\s*dtparam=uart0(=on)?\s*$/m.test(read(configFile) || '')
    let steps = [...raspiConfig, reboot]
    if (configured) steps = [reboot]
    else if (isPi5) {
      const file = configFile || CONFIG_FILES[0]
      steps = [...raspiConfig, { text: 'Open the boot configuration.', code: `sudo nano ${file}` }, { text: 'Add this line at the very end, below [all]. Save with Ctrl+O and Enter, then close with Ctrl+X.', code: 'dtparam=uart0=on' }, reboot]
    }
    let detail = `${defaultPort} is missing on this ${model}${configured ? ' (already configured, reboot pending)' : ''}`
    let label = 'Serial port enabled'
    if (container) {
      // The kernel lists its ports here even if the container may not use them.
      const onPi = isPi5 ? exists('/sys/class/tty/ttyAMA0') : null
      if (onPi) {
        label = 'Serial port passed to the container'
        detail = `The Pi has ${defaultPort}, but Signal K runs in a container, which only sees devices that are passed to it`
        steps = passThrough(defaultPort)
      } else if (onPi === false) {
        label = 'Serial port enabled on the Pi'
        steps.push({ text: 'Open this page and check again. The next step is then shown here.' })
      } else {
        steps = [
          { text: 'In a terminal on the Pi, check whether the port exists. If it does, skip the steps up to the reboot.', code: `ls -l ${defaultPort}` },
          ...steps,
          ...passThrough(defaultPort)
        ]
      }
    }
    add('uart', label, uartOn ? 'ok' : 'fail', uartOn ? `${model}: ${exists(defaultPort) ? defaultPort : port}` : detail, steps)
    uartMissing = !uartOn

    const cmdline = read('/proc/cmdline')
    const consoles = [...(cmdline || '').matchAll(/(?:^|\s)console=([^\s,]+)/g)].map((m) => m[1])
    const own = exists(port) ? ['serial0', device] : isPi5 ? ['ttyAMA0'] : ['serial0', 'ttyS0', 'ttyAMA0']
    const blocking = consoles.find((c) => own.includes(c))
    add('console', 'No login console on the serial port', cmdline === null ? 'unknown' : blocking ? 'fail' : 'ok',
      cmdline === null ? 'Could not be checked' : blocking ? `The system console uses ${blocking}` : 'Port is free', [...raspiConfig, reboot])
  }

  if ((connection || exists(port)) && !(uartMissing && !exists(port))) {
    let status = 'ok'
    let detail = `${port} can be read and written`
    let steps = []
    if (!exists(port)) {
      status = 'fail'
      detail = `${port} does not exist`
      steps = [{ text: `Select the right serial port in the Signal K data connection${isPi ? `, on this Pi ${defaultPort}` : ''}.` }]
      if (container) steps.push(...passThrough(port))
    } else if (isPi5 && device === 'ttyAMA10') {
      status = 'fail'
      detail = `${port} is the debug connector of the Pi 5, not the MacArthur HAT`
      steps = [{ text: 'Select /dev/ttyAMA0 in the Signal K data connection.' }]
    } else if (isPi && !isPi5 && device === 'ttyAMA0' && serial0 === 'ttyS0') {
      status = 'fail'
      detail = `${port} belongs to Bluetooth on this Pi, not to the MacArthur HAT`
      steps = [{ text: 'Select /dev/serial0 in the Signal K data connection.' }]
    } else {
      try {
        fs.accessSync(at(port), fs.constants.R_OK | fs.constants.W_OK)
      } catch (e) {
        let user = '$USER'
        try { user = os.userInfo().username } catch (err) {}
        status = 'fail'
        detail = `User ${user} may not use ${port}`
        steps = container
          ? [{ text: 'Give the container access to the serial port. For rootless Podman: the host user must be in the group dialout, and the container needs this option.', code: '--group-add keep-groups' }]
          : [{ text: 'Add the user to the group dialout.', code: `sudo usermod -aG dialout ${user}` }, reboot]
      }
    }
    add('access', 'Access to the serial port', status, detail, steps)
  }

  const label = 'Signal K data connection'
  if (!settings) {
    add('connection', label, 'unknown', 'Signal K settings could not be read')
  } else if (!connection) {
    const ids = connections.map((c) => c.id).join(', ')
    add('connection', label, 'fail',
      connectionId ? `No active serial connection with the ID "${connectionId}"` : ids ? `Several serial connections: ${ids}` : 'No serial NMEA 0183 connection found',
      ids
        ? [{ text: `Enter the ID of the MAIANA connection in the plugin settings. Available: ${ids}` }]
        : [
            { text: 'Open Data -> Connections and add a connection.' },
            { text: `Type NMEA 0183, source Serial, port ${defaultPort}, ${BAUD} baud, ID maiana.` },
            { text: 'Save it and restart Signal K.' }
          ])
  } else {
    const steps = []
    const problems = []
    if (Number(connection.baudrate) !== BAUD) {
      problems.push(`baud rate is ${connection.baudrate || 'not set'}`)
      steps.push({ text: `Set the baud rate to ${BAUD}.` })
    }
    if (connection.suppress0183event === true || Array.isArray(connection.nmea0183eventSentences)) {
      problems.push('the plugin does not receive all sentences')
      steps.push({ text: 'Set "Send nmea0183 event for" to "All sentences".' })
    }
    if (steps.length) {
      steps.unshift({ text: `Open Data -> Connections -> ${connection.id}.` })
      steps.push({ text: 'Save it and restart Signal K.' })
    }
    add('connection', label, problems.length ? 'fail' : 'ok', `"${connection.id}"${problems.length ? ': ' + problems.join(', ') : ` on ${port}, ${BAUD} baud`}`, steps)
  }

  add('maiana', 'MAIANA answers', online === undefined ? 'unknown' : online ? 'ok' : 'fail',
    online === undefined ? 'Only checked while the plugin is enabled' : online ? 'Receiving data' : 'No data received', online === false
      ? [
          { text: 'Fix the points above first.' },
          { text: 'Check that 12V SW is connected to the MacArthur HAT. The MAIANA does not run without it.' },
          { text: 'Check the cable between the MAIANA and the HAT.' },
          { text: 'Wait a minute, then check again.' }
        ]
      : [])
  return results
}

function main () {
  const json = (file) => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (e) {
      return null
    }
  }
  const dir = process.env.SIGNALK_NODE_CONFIG_DIR || path.join(os.homedir(), '.signalk')
  const results = checkRequirements({
    settings: json(process.env.SIGNALK_NODE_SETTINGS || path.join(dir, 'settings.json')),
    connectionId: json(path.join(dir, 'plugin-config-data', 'signalk-maiana.json'))?.configuration?.connectionId
  })
  const mark = { ok: '[ OK ]', fail: '[FAIL]', unknown: '[ ?? ]' }
  for (const r of results) {
    console.log(`${mark[r.status]} ${r.label}: ${r.detail}`)
    r.steps.forEach((s, i) => console.log(`         ${i + 1}. ${s.text}${s.code ? `\n            ${s.code}` : ''}`))
  }
  process.exitCode = results.some((r) => r.status === 'fail') ? 1 : 0
}

if (require.main === module) main()

module.exports = { checkRequirements, chooseConnection }
