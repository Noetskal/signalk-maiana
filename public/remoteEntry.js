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
    ['length', 'Length', { inputMode: 'numeric' }, 'm'],
    ['beam', 'Beam', { inputMode: 'numeric' }, 'm'],
    ['portOffset', 'GPS from port side', { inputMode: 'numeric' }, 'm, distance of the antenna'],
    ['bowOffset', 'GPS from bow', { inputMode: 'numeric' }, 'm, distance of the antenna']
  ]
  var TYPES = [['36', 'Sailing'], ['37', 'Pleasure craft'], ['30', 'Fishing'], ['34', 'Diving']]

  var GREEN = '#10b981'
  var RED = '#ef4444'
  var BLUE = '#3b82f6'
  var GREY = '#9ca3af'
  var S = {
    root: { maxWidth: 640, fontSize: 14, color: '#333' },
    section: { margin: '28px 0 10px', fontSize: 13, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#777' },
    card: { padding: '14px 18px', background: '#f8f9fa', border: '1px solid #dfe3e6', borderRadius: 10 },
    status: { display: 'flex', alignItems: 'center', gap: 14 },
    icon: { width: 44, height: 44, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: '#0369a1', color: '#fff', fontWeight: 700 },
    title: { fontSize: 16, fontWeight: 600 },
    meta: { fontSize: 12, color: '#6b7280', overflowWrap: 'anywhere' },
    dot: { width: 10, height: 10, flex: 'none', borderRadius: '50%', display: 'inline-block' },
    grid: { display: 'flex', flexWrap: 'wrap', gap: 10, margin: '10px 0' },
    stat: { flex: '1 1 120px', textAlign: 'center' },
    statValue: { fontSize: 22, fontWeight: 700 },
    half: { flex: '1 1 220px', minWidth: 0 },
    cardHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
    row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', minHeight: 34, marginBottom: 6 },
    label: { flex: '0 0 180px', fontWeight: 500, color: '#555' },
    value: { overflowWrap: 'anywhere' },
    hint: { fontSize: 12, color: '#6b7280' },
    input: { width: 200, maxWidth: '100%', padding: '6px 10px', border: '1px solid #ccc', borderRadius: 6, background: '#fff', color: '#333' },
    short: { width: 80 },
    checkbox: { width: 16, height: 16 },
    actions: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    button: { padding: '6px 14px', borderRadius: 6, border: '1px solid transparent', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
    primary: { background: '#2563eb', color: '#fff' },
    secondary: { background: '#eef2f6', borderColor: '#d5dde5', color: '#374151' },
    disabled: { opacity: 0.5, cursor: 'not-allowed' },
    steps: { margin: '6px 0 0', paddingLeft: 18, fontSize: 13 },
    code: { display: 'block', margin: '4px 0 8px', padding: '6px 10px', background: '#fff', border: '1px solid #dfe3e6', borderRadius: 6, color: '#333', userSelect: 'all', whiteSpace: 'pre-wrap' },
    notice: { marginTop: 10, padding: '10px 14px', borderRadius: 8, border: '1px solid', fontSize: 13 },
    info: { background: '#eff6ff', borderColor: '#bfdbfe', color: '#1e40af' },
    good: { background: '#ecfdf5', borderColor: '#a7f3d0', color: '#065f46' },
    warn: { background: '#fffbeb', borderColor: '#fde68a', color: '#92400e' },
    bad: { background: '#fef2f2', borderColor: '#fecaca', color: '#991b1b' },
    toastArea: { position: 'fixed', right: 24, bottom: 24, maxWidth: 'calc(100vw - 48px)', zIndex: 1050 },
    toast: { display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)' },
    close: { border: 0, background: 'none', color: 'inherit', fontSize: 18, lineHeight: 1, cursor: 'pointer' }
  }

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
    var messageHook = React.useState(null)
    var message = messageHook[0]
    var setMessage = messageHook[1]
    // Why the state could not be loaded
    var problemHook = React.useState(null)
    var problem = problemHook[0]
    var setProblem = problemHook[1]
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
          if (alive && !busy.current) {
            setData(d)
            setProblem(null)
          }
        }, function (e) {
          if (alive && !busy.current) {
            setData(null)
            setProblem(e.message)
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
      setMessage({ text: 'Waiting for the MAIANA to confirm …', look: 'info' })
      call(path, body).then(function (d) {
        setData(d)
        if (path !== '/tx') setEdited(null)
        setMessage({ text: done, look: 'good' })
      }, function (e) {
        setMessage({ text: 'Not confirmed: ' + e.message, look: 'bad' })
      }).then(function () {
        busy.current = false
        setWorking(false)
      })
    }

    var tx = (online && data.tx) || {}
    var system = (data && data.system) || {}
    var form = edited || stationForm(data && data.station)
    var limit = (data && data.noiseLimit) || 64

    function either (v, on, off) { return v === undefined ? '–' : v ? on : off }
    function time (t) { return new Date(t).toLocaleString('en-GB') }
    function set (name, value) {
      var next = Object.assign({}, form)
      next[name] = value
      setEdited(next)
    }

    // Building blocks
    function section (title) {
      return h('h6', { style: S.section }, title)
    }
    function button (label, onClick, kind, disabled) {
      var off = working || disabled
      return h('button', { type: 'button', disabled: off, onClick: onClick, style: Object.assign({}, S.button, S[kind], off ? S.disabled : null) }, label)
    }
    function row (label, content) {
      return h('div', { key: label, style: S.row }, h('span', { style: S.label }, label), h('span', { style: S.value }, content))
    }
    function field (label, control, hint) {
      return h('label', { key: label, style: S.row }, h('span', { style: S.label }, label), control, hint && h('span', { style: S.hint }, hint))
    }
    function stat (label, value, color) {
      return h('div', { key: label, style: Object.assign({}, S.card, S.stat) },
        h('div', { style: Object.assign({}, S.statValue, color ? { color: color } : null) }, value),
        h('div', { style: S.meta }, label))
    }
    function notice (key, text, colors) {
      return h('div', { key: key, style: Object.assign({}, S.notice, colors) }, text)
    }

    // Radio interference
    function noise (channel) {
      var values = (online && data.noiseHistory && data.noiseHistory[channel]) || []
      if (!values.length) return null
      return {
        values: values,
        now: values[values.length - 1],
        max: Math.max.apply(null, values),
        average: Math.round(values.reduce(function (a, b) { return a + b }, 0) / values.length),
        high: values.filter(function (v) { return v > limit }).length
      }
    }
    function noiseColor (n) { return !n ? undefined : n.now > limit ? RED : GREEN }
    function noiseCard (channel) {
      var n = noise(channel)
      var title = h('div', { style: S.cardHead },
        h('strong', null, 'Channel ' + channel),
        n && h('span', { style: { color: noiseColor(n), fontSize: 13 } }, n.now > limit ? 'Interference' : n.high ? 'OK now, was high' : 'OK'))
      if (!n) return h('div', { key: channel, style: Object.assign({}, S.card, S.half) }, title, h('div', { style: S.meta }, 'No measurement yet'))
      var top = Math.max(n.max, limit) + 10
      var y = function (v) { return 40 - v / top * 40 }
      return h('div', { key: channel, style: Object.assign({}, S.card, S.half) }, title,
        h('svg', { viewBox: '0 0 120 40', preserveAspectRatio: 'none', style: { width: '100%', height: 48, display: 'block', margin: '8px 0' }, role: 'img', 'aria-label': 'Noise history channel ' + channel },
          h('line', { x1: 0, x2: 120, y1: y(limit), y2: y(limit), stroke: RED, strokeDasharray: '3 3', vectorEffect: 'non-scaling-stroke' }),
          h('polyline', { fill: 'none', stroke: BLUE, strokeWidth: 2, vectorEffect: 'non-scaling-stroke', points: n.values.map(function (v, i) { return (120 - (n.values.length - 1 - i)) + ',' + y(v) }).join(' ') })),
        h('div', { style: S.meta }, 'Average ' + n.average + ' · Max ' + n.max + ' · High ' + n.high + ' of ' + n.values.length))
    }

    // Requirements
    function requirement (r) {
      var look = { ok: [GREEN, 'OK'], fail: [RED, 'To do'], unknown: [GREY, 'Not checked'] }[r.status]
      return h('div', { key: r.id, style: { marginTop: 12 } },
        h('div', { style: { display: 'flex', gap: 10, alignItems: 'baseline' } },
          h('span', { style: Object.assign({}, S.dot, { background: look[0] }), role: 'img', 'aria-label': look[1] }),
          h('div', { style: { minWidth: 0, flex: 1 } },
            h('div', null, r.label), h('div', { style: S.meta }, r.detail),
            r.steps.length > 0 && h('ol', { style: S.steps }, r.steps.map(function (s, i) {
              return h('li', { key: i }, s.text, s.code && h('code', { style: S.code }, s.code))
            })))))
    }
    function requirements () {
      if (checks === null) return h('div', { style: S.card }, 'Checking …')
      if (typeof checks === 'string') return notice('failed', 'Check failed: ' + checks, S.bad)
      var open = checks.filter(function (r) { return r.status === 'fail' }).length
      var unknown = checks.some(function (r) { return r.status === 'unknown' })
      return h('details', { key: open ? 'open' : 'closed', open: open > 0, style: S.card },
        h('summary', { style: { cursor: 'pointer', fontWeight: 600 } }, open ? open + ' of ' + checks.length + ' need attention' : unknown ? 'No problems found, not everything could be checked' : 'All requirements met'),
        checks.map(requirement))
    }

    var noiseA = noise('A')
    var noiseB = noise('B')
    var sent = function (channel) {
      var last = data && data.lastTx && data.lastTx[channel]
      return last ? 'Message ' + last.messageType + ', ' + time(last.time) : '–'
    }
    var summary = problem || (!data ? 'Loading …' : !online ? 'No data from the MAIANA' : [
      tx.transmitting ? 'Transmitting' : 'Receive only',
      typeof data.dataAge === 'number' ? 'last data ' + data.dataAge + ' s ago' : null
    ].filter(Boolean).join(' · '))

    return h('div', { style: S.root },
      section('MAIANA status'),
      h('div', { style: Object.assign({}, S.card, S.status) },
        h('div', { style: S.icon, 'aria-hidden': true }, 'AIS'),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { style: S.title }, 'MAIANA AIS'), h('div', { style: S.meta }, summary)),
        h('span', { style: Object.assign({}, S.dot, { background: online ? GREEN : data ? RED : GREY }), role: 'img', 'aria-label': online ? 'Connected' : 'Not connected' })),
      h('div', { style: S.grid },
        stat('Transmission', either(tx.transmitting, 'On', 'Off'), tx.transmitting ? GREEN : undefined),
        stat('Noise channel A', noiseA ? noiseA.now : '–', noiseA && noiseA.now > limit ? RED : undefined),
        stat('Noise channel B', noiseB ? noiseB.now : '–', noiseB && noiseB.now > limit ? RED : undefined)),
      ((data && data.versionWarnings) || []).map(function (w) { return notice(w, w, S.warn) }),

      section('Requirements'),
      requirements(),
      h('div', { style: S.actions }, button('Check again', check, 'secondary', checks === null)),

      section('Transmission'),
      row('Software TX switch', h('span', { style: { display: 'inline-flex', gap: 12, alignItems: 'center' } },
        either(tx.softwareTx, 'On', 'Off'),
        tx.softwareTx
          ? button('Disable TX', function () { act('/tx', { value: false }, 'Switch confirmed.') }, 'secondary')
          : button('Enable TX', function () { act('/tx', { value: true }, 'Switch confirmed.') }, 'primary', tx.softwareTx === undefined))),
      row('Hardware switch', either(tx.hardwareSwitch, 'Allows transmission', 'Blocks transmission')),
      row('Transmitter module', either(tx.hardwarePresent, 'Present', 'Missing')),
      row('Station data', either(tx.stationDataProvided, 'Stored', 'Not stored yet')),
      row('Last sent on A', sent('A')),
      row('Last sent on B', sent('B')),

      section('Station data'),
      FIELDS.map(function (f) {
        var common = { name: f[0], value: form[f[0]], onChange: function (e) { set(f[0], e.target.value) }, style: Object.assign({}, S.input, f[2] && f[2].inputMode && f[0] !== 'mmsi' ? S.short : null) }
        return field(f[1], f[0] === 'type'
          ? h('select', common, TYPES.map(function (t) { return h('option', { key: t[0], value: t[0] }, t[1]) }))
          : h('input', Object.assign(common, f[2])), f[3])
      }),
      h('div', { style: S.actions },
        button('Save to MAIANA', function () {
          if (window.confirm('Save the station data? The MAIANA restarts.')) act('/station', form, 'Saved and verified after restart.')
        }, 'primary', !online),
        button('Read from device', function () { act('/refresh', {}, 'Data read.') }, 'secondary', !data)),

      section('Radio interference'),
      h('div', { style: S.grid }, noiseCard('A'), noiseCard('B')),
      h('div', { style: S.meta }, 'Noise floor near the antenna over the last hour. Values above ' + limit + ' (dashed line) count as interference.'),
      ((data && data.errors) || []).map(function (e) { return notice(e.time + e.detail, 'Radio chip error ' + e.detail + ', ' + time(e.time), S.bad) }),

      section('Hardware'),
      row('Hardware version', system.hardwareRevision || '–'),
      row('Firmware version', system.firmwareRevision || '–'),
      row('Serial number', system.serialNumber || '–'),
      row('Processor', system.mcu || '–'),

      section('Plugin settings'),
      field('Serial connection ID', h('input', { style: S.input, name: 'connectionId', value: connectionId, onChange: function (e) { setConnectionId(e.target.value) } }), 'empty = automatic'),
      field('Interference warning', h('input', { type: 'checkbox', style: S.checkbox, checked: noiseAlert, onChange: function (e) { setNoiseAlert(e.target.checked) } }), 'send a notification'),
      h('div', { style: S.actions }, button('Save settings', function () {
        props.save(Object.assign({}, config, { connectionId: connectionId.trim(), noiseAlert: noiseAlert }))
        setMessage({ text: 'Settings saved.', look: 'good' })
      }, 'primary')),

      // Stays in view, so the answer is visible next to every button.
      h('div', { role: 'status', style: S.toastArea }, message && h('div', { style: Object.assign({}, S.notice, S.toast, S[message.look]) },
        h('span', { style: { flex: 1 } }, message.text),
        !working && h('button', { type: 'button', 'aria-label': 'Close', style: S.close, onClick: function () { setMessage(null) } }, '×')))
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
