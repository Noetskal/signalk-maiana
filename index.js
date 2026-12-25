'use strict'
const { Maiana } = require('./lib/device')
const { NOISE_LIMIT, NOISE_NONE, versionWarnings } = require('./lib/protocol')
const { checkRequirements, chooseConnection } = require('./lib/requirements')

const BASE = 'sensors.ais.maiana'
const TX_PATH = `${BASE}.softwareTx`
const STALE_MS = 90000
const POLL_MS = 30000

function toBoolean (v) {
  if (v === true || v === 1 || v === 'on' || v === 'true') return true
  if (v === false || v === 0 || v === 'off' || v === 'false') return false
  return null
}

module.exports = function (app) {
  const plugin = { id: 'signalk-maiana', name: 'MAIANA AIS', description: 'MAIANA AIS transponder configuration and TX control' }
  let device = null
  let cleanup = []
  let connectionId = null
  let serialIds = []
  let online = false
  let notified = {}
  let lastError = null
  let starting = true // the server may open its connections after the plugin starts

  plugin.schema = {
    type: 'object',
    properties: {
      connectionId: {
        type: 'string',
        title: 'ID of the Signal K serial connection to the MAIANA (NMEA 0183, 38400 baud)',
        description: 'Leave empty if the ID contains "maiana" or there is only one serial connection.'
      },
      noiseAlert: { type: 'boolean', title: 'Warn about radio interference near the antenna', default: true }
    }
  }

  function publish (values) {
    app.handleMessage(plugin.id, {
      updates: [{ values: Object.entries(values).map(([k, value]) => ({ path: k.startsWith('notifications.') ? k : `${BASE}.${k}`, value })) }]
    })
  }

  function notify (key, message) {
    if (notified[key] === message) return
    notified[key] = message
    publish({ [`notifications.${BASE}.${key}`]: { state: message ? 'alert' : 'normal', method: message ? ['visual'] : [], message: message || 'OK' } })
  }

  function status () {
    if (!connectionId && starting && !serialIds.length) return app.setPluginStatus('Waiting for the serial connection')
    if (!connectionId) return app.setPluginError(`Serial connection not found or ambiguous. Available: ${serialIds.join(', ') || 'none'}`)
    if (!online && !lastError && !device.state.lastSeen) return app.setPluginStatus('Waiting for data from the MAIANA')
    if (!online) return app.setPluginError(`No data from MAIANA on "${connectionId}" (power, 12V SW, baud rate 38400?)`)
    if (lastError) return app.setPluginError(lastError)
    const tx = device.state.tx
    app.setPluginStatus(tx ? (tx.transmitting ? 'Connected, transmitting' : 'Connected, receive only') : 'Connected')
  }

  function publishSentence (s, options) {
    if (!online) {
      online = true
      publish({ connected: true })
      notify('connection', null)
    }
    if (s.type === 'PAISYS') {
      // A boot report: an earlier radio chip error no longer applies.
      if (notified.error) notify('error', null)
      publish({ hardwareRevision: s.hardwareRevision, firmwareRevision: s.firmwareRevision, serialNumber: s.serialNumber, mcu: s.mcu })
    } else if (s.type === 'PAISTN') {
      publish(Object.fromEntries(['mmsi', 'name', 'callsign', 'vesselType', 'length', 'beam', 'portOffset', 'bowOffset']
        .map((k) => [`station.${k}`, k === 'mmsi' ? String(s[k]) : s[k]])))
    } else if (s.type === 'PAITXCFG') {
      publish({ softwareTx: s.softwareTx, hardwareSwitch: s.hardwareSwitch, hardwarePresent: s.hardwarePresent, stationDataProvided: s.stationDataProvided, transmitting: s.transmitting })
    } else if (s.type === 'PAINF') {
      publish({ [`noiseFloor.${s.channel}`]: s.noiseFloor === NOISE_NONE ? null : s.noiseFloor })
      if (options.noiseAlert !== false) {
        notify(`noise${s.channel}`, s.noiseFloor > NOISE_LIMIT && s.noiseFloor !== NOISE_NONE ? `Possible interference near AIS antenna (channel ${s.channel})` : null)
      }
    } else if (s.type === 'PAITX') {
      publish({ [`lastTransmission.${s.channel}`]: s.messageType })
    } else if (s.type === 'PAIERR') {
      notify('error', `MAIANA hardware error: ${s.detail}`)
    }
    status()
  }

  // Only remembered for the status line; callers still receive the error.
  async function track (promise) {
    try {
      const result = await promise
      lastError = null
      return result
    } catch (e) {
      lastError = e.message
      throw e
    } finally {
      if (device) status()
    }
  }

  function txPut (context, path, value, callback) {
    const on = toBoolean(value)
    if (on === null) return { state: 'COMPLETED', statusCode: 400, message: 'Value must be true or false' }
    if (!device || !connectionId) return { state: 'COMPLETED', statusCode: 503, message: 'MAIANA connection not available' }
    track(device.setSoftwareTx(on)).then(
      () => callback({ state: 'COMPLETED', statusCode: 200 }),
      (e) => callback({ state: 'COMPLETED', statusCode: e.statusCode || 502, message: e.message })
    )
    return { state: 'PENDING' }
  }

  plugin.start = function (options = {}) {
    cleanup = []
    connectionId = null
    serialIds = []
    online = false
    notified = {}
    lastError = null
    starting = true
    device = new Maiana({
      write: (cmd) => app.emit(`serial-${connectionId}-toStdout`, cmd),
      onSentence: (s) => publishSentence(s, options)
    })

    const onLine = (line) => {
      if (connectionId) device.receive(line)
    }
    app.on('nmea0183', onLine)
    cleanup.push(() => app.removeListener('nmea0183', onLine))

    app.registerPutHandler('vessels.self', TX_PATH, txPut)
    app.handleMessage(plugin.id, {
      updates: [{ meta: [{ path: TX_PATH, value: { displayName: 'AIS software TX switch', description: 'PUT true/false' } }] }]
    })

    const unsubscribe = app.onPropertyValues('serialport', (values) => {
      serialIds = [...new Set(values.filter((v) => v && v.value).map((v) => v.value.id))]
      const chosen = chooseConnection(serialIds, options.connectionId)
      const changed = chosen !== connectionId
      connectionId = chosen
      status()
      if (chosen && changed) track(device.refresh()).catch(() => {})
    })
    if (typeof unsubscribe === 'function') cleanup.push(unsubscribe)

    const timer = setInterval(() => {
      starting = false
      if (!connectionId) return status()
      if (online && Date.now() - device.state.lastSeen > STALE_MS) {
        online = false
        // Never leave an outdated "transmitting" on screen.
        publish({ connected: false, softwareTx: null, transmitting: null, hardwareSwitch: null })
        notify('connection', 'No data from MAIANA AIS transponder')
        status()
      }
      if (device.busy) return
      const complete = device.state.system && device.state.station
      track(complete ? device.poll() : device.refresh()).catch(() => {})
    }, POLL_MS)
    cleanup.push(() => clearInterval(timer))
  }

  plugin.stop = function () {
    if (device) device.stop()
    device = null
    cleanup.forEach((fn) => fn())
    cleanup = []
  }

  plugin.registerWithRouter = function (router) {
    const snapshot = () => ({
      online,
      noiseLimit: NOISE_LIMIT,
      dataAge: device.state.lastSeen ? Math.round((Date.now() - device.state.lastSeen) / 1000) : null,
      versionWarnings: versionWarnings(device.state.system),
      ...device.state
    })
    const route = (method, path, action) => router[method](path, async (req, res) => {
      if (!device) return res.status(503).json({ message: 'Plugin is not enabled' })
      // Requiring JSON keeps other websites from posting forms to these routes.
      if (method === 'post' && !req.is('application/json')) return res.status(415).json({ message: 'JSON required' })
      if (method === 'post' && !connectionId) return res.status(503).json({ message: 'MAIANA connection not available' })
      try {
        await action(req.body || {})
        res.json(snapshot())
      } catch (e) {
        res.status(e.statusCode || 500).json({ message: e.message })
      }
    })
    // Also answers while the plugin is disabled, so the setup can be checked first.
    router.get('/requirements', (req, res) => {
      res.json(checkRequirements({ settings: app.config?.settings, connectionId: app.readPluginOptions?.()?.configuration?.connectionId, online: device ? online : undefined }))
    })
    route('get', '/state', async () => {})
    route('post', '/refresh', () => track(device.refresh()))
    route('post', '/station', (body) => track(device.saveStation(body)))
    route('post', '/tx', (body) => {
      const on = toBoolean(body.value)
      if (on === null) throw Object.assign(new Error('value must be true or false'), { statusCode: 400 })
      return track(device.setSoftwareTx(on))
    })
  }

  return plugin
}
