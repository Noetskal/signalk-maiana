/*
 * Plugin configuration panel for the Signal K Admin UI.
 * A hand-written Module Federation container: no build step, React comes from the host.
 */
;(function () {
  'use strict'
  var React = null
  var shared = null
  var API = '/plugins/signalk-maiana'
  var FIELDS = [
    ['mmsi', 'MMSI', { inputMode: 'numeric' }],
    ['name', 'Vessel name', { maxLength: 20 }],
    ['callsign', 'Call sign', { maxLength: 7 }],
    ['type', 'Vessel type'],
    ['length', 'Length (m)', { inputMode: 'numeric' }],
    ['beam', 'Beam (m)', { inputMode: 'numeric' }],
    ['portOffset', 'GPS antenna from port side (m)', { inputMode: 'numeric' }],
    ['bowOffset', 'GPS antenna from bow (m)', { inputMode: 'numeric' }]
  ]
  var TYPES = [['36', 'Sailing'], ['37', 'Pleasure craft'], ['30', 'Fishing'], ['34', 'Diving']]

  function call (path, body) {
    var options = { credentials: 'include' }
    if (body !== undefined) {
      options.method = 'POST'
      options.headers = { 'Content-Type': 'application/json' }
      options.body = JSON.stringify(body)
    }
    return fetch(API + path, options).then(function (res) {
      return res.json().catch(function () { return {} }).then(function (data) {
        if (res.status === 401 || res.status === 403) throw new Error('Please log in as admin.')
        if (!res.ok) throw new Error(data.message || 'Plugin not reachable (' + res.status + '). Is it enabled?')
        return data
      })
    })
  }

  function stationForm (s) {
    var form = {}
    FIELDS.forEach(function (f) {
      var key = f[0] === 'type' ? 'vesselType' : f[0]
      form[f[0]] = s && s.mmsi ? String(s[key]) : ''
    })
    if (!TYPES.some(function (t) { return t[0] === form.type })) form.type = '36'
    return form
  }

  function Panel (props) {
    var h = React.createElement
    var config = props.configuration || {}
    var stateHook = React.useState(null)
    var data = stateHook[0]
    var setData = stateHook[1]
    var messageHook = React.useState('')
    var message = messageHook[0]
    var setMessage = messageHook[1]
    var workingHook = React.useState(false)
    var working = workingHook[0]
    var setWorking = workingHook[1]
    // null = not edited by the user, show what the device reports
    var editHook = React.useState(null)
    var edited = editHook[0]
    var setEdited = editHook[1]
    var connectionHook = React.useState(config.connectionId || '')
    var connectionId = connectionHook[0]
    var setConnectionId = connectionHook[1]
    var noiseHook = React.useState(config.noiseAlert !== false)
    var noiseAlert = noiseHook[0]
    var setNoiseAlert = noiseHook[1]
    var busy = React.useRef(false)
    // null = still checking, a string = the check failed
    var checksHook = React.useState(null)
    var checks = checksHook[0]
    var setChecks = checksHook[1]
    var online = !!(data && data.online)

    function check () {
      setChecks(null)
      call('/requirements').then(setChecks, function (e) { setChecks(e.message) })
    }
    // Check again as soon as the MAIANA appears or disappears.
    React.useEffect(check, [online])

    React.useEffect(function () {
      var alive = true
      var timer = null
      function update () {
        var next = busy.current ? Promise.resolve() : call('/state').then(function (d) {
          if (alive && !busy.current) setData(d)
        }, function (e) {
          if (alive && !busy.current) {
            setData(null)
            setMessage(e.message)
          }
        })
        next.then(function () { if (alive) timer = setTimeout(update, 3000) })
      }
      update()
      return function () {
        alive = false
        clearTimeout(timer)
      }
    }, [])

    function act (path, body, done) {
      busy.current = true
      setWorking(true)
      setMessage('Waiting for the MAIANA to confirm …')
      call(path, body).then(function (d) {
        setData(d)
        if (path !== '/tx') setEdited(null)
        setMessage(done)
      }, function (e) {
        setMessage('Not confirmed: ' + e.message)
      }).then(function () {
        busy.current = false
        setWorking(false)
      })
    }

    var tx = (online && data.tx) || {}
    var system = (data && data.system) || {}
    var form = edited || stationForm(data && data.station)

    function yes (v) { return v === undefined ? '–' : v ? 'yes' : 'no' }
    function lastSent (channel) {
      var last = data && data.lastTx && data.lastTx[channel]
      return last ? 'message ' + last.messageType + ' at ' + new Date(last.time).toLocaleString('en-GB') : undefined
    }
    function radio (channel) {
      var values = (data && data.noiseHistory && data.noiseHistory[channel]) || []
      var limit = (data && data.noiseLimit) || 64
      if (!online || !values.length) return h('tr', { key: channel }, h('th', null, channel), h('td', { colSpan: 5 }, 'no measurement yet'))
      var current = values[values.length - 1]
      var max = Math.max.apply(null, values)
      var average = Math.round(values.reduce(function (a, b) { return a + b }, 0) / values.length)
      var high = values.filter(function (v) { return v > limit }).length
      var top = Math.max(max, limit) + 10
      var y = function (v) { return 30 - v / top * 30 }
      return h('tr', { key: channel },
        h('th', null, channel),
        h('td', { className: current > limit ? 'text-danger fw-bold' : 'text-success' }, current > limit ? 'Interference' : high ? 'OK now, was high' : 'OK'),
        h('td', null, current),
        h('td', null, average + ' / ' + max),
        h('td', null, high + ' of ' + values.length),
        h('td', null, h('svg', { width: 120, height: 30, viewBox: '0 0 120 30', role: 'img', 'aria-label': 'Noise history channel ' + channel },
          h('line', { x1: 0, x2: 120, y1: y(limit), y2: y(limit), stroke: 'red', strokeDasharray: '3 3' }),
          h('polyline', { fill: 'none', stroke: 'currentColor', points: values.map(function (v, i) { return (120 - (values.length - 1 - i)) + ',' + y(v) }).join(' ') }))))
    }
    function table (rows) {
      return h('table', { className: 'table table-sm' }, h('tbody', null, rows.map(function (r) {
        return h('tr', { key: r[0] }, h('th', null, r[0]), h('td', null, r[1] === undefined || r[1] === '' ? '–' : r[1]))
      })))
    }
    function button (label, onClick, style, disabled) {
      return h('button', { type: 'button', className: 'btn btn-' + style + ' me-2 mb-2', disabled: working || disabled, onClick: onClick }, label)
    }
    function field (label, control, key) {
      return h('label', { key: key, className: 'd-block mb-2' }, label, control)
    }
    function set (name, value) {
      var next = Object.assign({}, form)
      next[name] = value
      setEdited(next)
    }

    function requirement (r) {
      var badge = { ok: ['success', 'OK'], fail: ['danger', 'To do'], unknown: ['secondary', 'Not checked'] }[r.status]
      return h('li', { key: r.id, className: 'mb-2' },
        h('span', { className: 'badge me-2 text-bg-' + badge[0] }, badge[1]),
        h('strong', null, r.label), h('span', { className: 'text-muted' }, ' – ' + r.detail),
        r.steps.length > 0 && h('ol', { className: 'mt-1' }, r.steps.map(function (s, i) {
          return h('li', { key: i }, s.text, s.code && h('pre', { className: 'mb-1 user-select-all' }, h('code', null, s.code)))
        })))
    }
    function requirements () {
      if (checks === null) return h('p', null, 'Checking …')
      if (typeof checks === 'string') return h('p', { className: 'text-danger' }, 'Check failed: ' + checks)
      var open = checks.filter(function (r) { return r.status === 'fail' }).length
      var unknown = checks.some(function (r) { return r.status === 'unknown' })
      return h('details', { key: open ? 'open' : 'closed', open: open > 0 },
        h('summary', { className: 'mb-2' }, open ? open + ' of ' + checks.length + ' need attention' : unknown ? 'No problems found, not everything could be checked' : 'All requirements met'),
        h('ul', { className: 'list-unstyled' }, checks.map(requirement)))
    }

    return h('div', { style: { maxWidth: '34rem' } },
      h('p', { role: 'status', className: 'fw-bold' }, message),
      ((data && data.versionWarnings) || []).map(function (w) { return h('div', { key: w, className: 'alert alert-warning' }, w) }),

      h('h5', null, 'Requirements'),
      requirements(),
      button('Check again', check, 'secondary', checks === null),

      h('h5', { className: 'mt-3' }, 'Transmission'),
      table([
        ['Connection', online ? 'connected' : 'no data'],
        ['Last data', data && typeof data.dataAge === 'number' ? data.dataAge + ' s ago' : undefined],
        ['Transmitting', yes(tx.transmitting)],
        ['Software TX switch', yes(tx.softwareTx)],
        ['Hardware switch allows TX', yes(tx.hardwareSwitch)],
        ['Transmitter module present', yes(tx.hardwarePresent)],
        ['Station data stored', yes(tx.stationDataProvided)],
        ['Last sent on channel A', lastSent('A')],
        ['Last sent on channel B', lastSent('B')]
      ]),
      button('Enable TX', function () { act('/tx', { value: true }, 'Switch confirmed.') }, 'primary', !online),
      button('Disable TX', function () { act('/tx', { value: false }, 'Switch confirmed.') }, 'secondary', !online),

      h('h5', { className: 'mt-3' }, 'Station data'),
      FIELDS.map(function (f) {
        var common = { className: f[0] === 'type' ? 'form-select' : 'form-control', name: f[0], value: form[f[0]], onChange: function (e) { set(f[0], e.target.value) } }
        var control = f[0] === 'type'
          ? h('select', common, TYPES.map(function (t) { return h('option', { key: t[0], value: t[0] }, t[1]) }))
          : h('input', Object.assign(common, f[2]))
        return field(f[1], control, f[0])
      }),
      button('Save to MAIANA (restarts it)', function () {
        if (window.confirm('Save the station data to the MAIANA?')) act('/station', form, 'Saved and verified after restart.')
      }, 'primary', !online),
      button('Read from device', function () { act('/refresh', {}, 'Data read.') }, 'secondary', !data),

      h('h5', { className: 'mt-3' }, 'Radio interference'),
      h('p', { className: 'text-muted' }, 'Noise floor near the antenna, one value every 30 s, last hour. Above ' + ((data && data.noiseLimit) || 64) + ' counts as interference.'),
      h('table', { className: 'table table-sm' },
        h('thead', null, h('tr', null, ['Channel', 'State', 'Now', 'Avg / max', 'High', 'History'].map(function (t) { return h('th', { key: t }, t) }))),
        h('tbody', null, radio('A'), radio('B'))),
      ((data && data.errors) || []).map(function (e) {
        return h('div', { key: e.time + e.detail, className: 'alert alert-danger' }, 'Radio chip error ' + e.detail + ' at ' + new Date(e.time).toLocaleString('en-GB'))
      }),

      h('h5', { className: 'mt-3' }, 'Hardware'),
      table([
        ['Hardware', system.hardwareRevision], ['Firmware', system.firmwareRevision],
        ['Serial number', system.serialNumber], ['Processor', system.mcu]
      ]),

      h('h5', { className: 'mt-3' }, 'Plugin settings'),
      field('Serial connection ID (empty = automatic)',
        h('input', { className: 'form-control', name: 'connectionId', value: connectionId, onChange: function (e) { setConnectionId(e.target.value) } }), 'connection'),
      h('label', { className: 'd-block mb-2' },
        h('input', { type: 'checkbox', className: 'form-check-input me-2', checked: noiseAlert, onChange: function (e) { setNoiseAlert(e.target.checked) } }),
        'Warn about interference near the antenna'),
      button('Save settings', function () {
        props.save(Object.assign({}, config, { connectionId: connectionId.trim(), noiseAlert: noiseAlert }))
        setMessage('Settings saved.')
      }, 'primary')
    )
  }

  window.signalk_maiana = {
    init: function (shareScope) {
      shared = shareScope
    },
    get: function (module) {
      if (module !== './PluginConfigurationPanel') return Promise.reject(new Error('Unknown module ' + module))
      var versions = (shared && shared.react) || {}
      var entry = versions[Object.keys(versions)[0]]
      if (!entry) return Promise.reject(new Error('The Admin UI did not provide React'))
      return entry.get().then(function (factory) {
        React = factory()
        return function () { return { default: Panel } }
      })
    }
  }
})()
