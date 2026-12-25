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
    ['name', 'Schiffsname', { maxLength: 20 }],
    ['callsign', 'Rufzeichen', { maxLength: 7 }],
    ['type', 'Schiffstyp'],
    ['length', 'Länge (m)', { inputMode: 'numeric' }],
    ['beam', 'Breite (m)', { inputMode: 'numeric' }],
    ['portOffset', 'GPS-Antenne von Backbord (m)', { inputMode: 'numeric' }],
    ['bowOffset', 'GPS-Antenne vom Bug (m)', { inputMode: 'numeric' }]
  ]
  var TYPES = [['36', 'Segelboot'], ['37', 'Sportboot'], ['30', 'Fischerei'], ['34', 'Tauchen']]

  function call (path, body) {
    var options = { credentials: 'include' }
    if (body !== undefined) {
      options.method = 'POST'
      options.headers = { 'Content-Type': 'application/json' }
      options.body = JSON.stringify(body)
    }
    return fetch(API + path, options).then(function (res) {
      return res.json().catch(function () { return {} }).then(function (data) {
        if (res.status === 401 || res.status === 403) throw new Error('Bitte als Admin anmelden.')
        if (!res.ok) throw new Error(data.message || 'Plugin nicht erreichbar (' + res.status + '). Ist es aktiviert?')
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
      setMessage('Warte auf Bestätigung der MAIANA …')
      call(path, body).then(function (d) {
        setData(d)
        if (path !== '/tx') setEdited(null)
        setMessage(done)
      }, function (e) {
        setMessage('Nicht bestätigt: ' + e.message)
      }).then(function () {
        busy.current = false
        setWorking(false)
      })
    }

    var online = !!(data && data.online)
    var tx = (online && data.tx) || {}
    var system = (data && data.system) || {}
    var noise = (data && data.noise) || {}
    var form = edited || stationForm(data && data.station)

    function yes (v) { return v === undefined ? '–' : v ? 'ja' : 'nein' }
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

    return h('div', { style: { maxWidth: '34rem' } },
      h('p', { role: 'status', className: 'fw-bold' }, message),

      h('h5', null, 'Senden'),
      table([
        ['Verbindung', online ? 'verbunden' : 'keine Daten'],
        ['Sendet', yes(tx.transmitting)],
        ['Software-Schalter', yes(tx.softwareTx)],
        ['Hardware-Schalter erlaubt Senden', yes(tx.hardwareSwitch)],
        ['Schiffsdaten gespeichert', yes(tx.stationDataProvided)]
      ]),
      button('Senden einschalten', function () { act('/tx', { value: true }, 'Schalter bestätigt.') }, 'primary', !online),
      button('Senden ausschalten', function () { act('/tx', { value: false }, 'Schalter bestätigt.') }, 'secondary', !online),

      h('h5', { className: 'mt-3' }, 'Schiffsdaten'),
      FIELDS.map(function (f) {
        var common = { className: f[0] === 'type' ? 'form-select' : 'form-control', name: f[0], value: form[f[0]], onChange: function (e) { set(f[0], e.target.value) } }
        var control = f[0] === 'type'
          ? h('select', common, TYPES.map(function (t) { return h('option', { key: t[0], value: t[0] }, t[1]) }))
          : h('input', Object.assign(common, f[2]))
        return field(f[1], control, f[0])
      }),
      button('Auf MAIANA speichern (startet neu)', function () {
        if (window.confirm('Schiffsdaten auf der MAIANA speichern?')) act('/station', form, 'Gespeichert und nach Neustart geprüft.')
      }, 'primary', !online),
      button('Vom Gerät neu lesen', function () { act('/refresh', {}, 'Neu gelesen.') }, 'secondary', !data),

      h('h5', { className: 'mt-3' }, 'Hardware'),
      table([
        ['Hardware', system.hardwareRevision], ['Firmware', system.firmwareRevision],
        ['Seriennummer', system.serialNumber], ['Prozessor', system.mcu],
        ['Rauschpegel A', noise.A], ['Rauschpegel B', noise.B]
      ]),

      h('h5', { className: 'mt-3' }, 'Plugin-Einstellungen'),
      field('ID der seriellen Verbindung (leer = automatisch)',
        h('input', { className: 'form-control', name: 'connectionId', value: connectionId, onChange: function (e) { setConnectionId(e.target.value) } }), 'connection'),
      h('label', { className: 'd-block mb-2' },
        h('input', { type: 'checkbox', className: 'form-check-input me-2', checked: noiseAlert, onChange: function (e) { setNoiseAlert(e.target.checked) } }),
        'Vor Störungen an der Antenne warnen'),
      button('Einstellungen speichern', function () {
        props.save(Object.assign({}, config, { connectionId: connectionId.trim(), noiseAlert: noiseAlert }))
        setMessage('Einstellungen gespeichert.')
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
