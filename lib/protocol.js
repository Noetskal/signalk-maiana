'use strict'
// Sentences and commands as implemented in the MAIANA firmware
// (CommandProcessor.cpp, Configuration.cpp, TXScheduler.cpp; FW 4.4.1 / 4.5.0).

const VESSEL_TYPES = { 30: 'Fishing', 34: 'Diving', 36: 'Sailing', 37: 'Pleasure craft' }
const STATION_FIELDS = ['mmsi', 'name', 'callsign', 'type', 'length', 'beam', 'portOffset', 'bowOffset']

function checksum (body) {
  let c = 0
  for (let i = 0; i < body.length; i++) c ^= body.charCodeAt(i)
  return c.toString(16).toUpperCase().padStart(2, '0')
}

/** Returns a parsed $PAI sentence, or null if it is foreign, truncated or corrupted. */
function parse (line) {
  const m = /\$(PAI[A-Z]*,[^$*]*)\*([0-9A-Fa-f]{2})\s*$/.exec(String(line))
  if (!m || checksum(m[1]) !== m[2].toUpperCase()) return null
  const [type, ...f] = m[1].split(',')
  const int = (s) => (/^\d+$/.test(s) ? Number(s) : NaN)
  const flags = (a) => a.every((s) => s === '0' || s === '1')
  switch (type) {
    case 'PAISYS':
      if (f.length < 4) return null
      return { type, hardwareRevision: f[0], firmwareRevision: f[1], serialNumber: f[2], mcu: f[3] }
    case 'PAISTN': {
      if (f.length !== 8) return null
      const n = [f[0], ...f.slice(3)].map(int)
      if (n.some(Number.isNaN)) return null
      const [mmsi, vesselType, length, beam, portOffset, bowOffset] = n
      return { type, mmsi, name: f[1], callsign: f[2], vesselType, length, beam, portOffset, bowOffset }
    }
    case 'PAITXCFG':
      if (f.length !== 5 || !flags(f)) return null
      return {
        type,
        hardwarePresent: f[0] === '1',
        hardwareSwitch: f[1] === '1',
        softwareTx: f[2] === '1',
        stationDataProvided: f[3] === '1',
        transmitting: f[4] === '1'
      }
    case 'PAINF':
      if (!/^[AB]$/.test(f[0]) || !/^0x[0-9a-fA-F]{2}$/.test(f[1])) return null
      return { type, channel: f[0], noiseFloor: parseInt(f[1], 16) }
    case 'PAITX':
      return { type, channel: f[0], messageType: f[1] }
    case 'PAISCHTX':
      return { type, messageType: f[0], error: int(f[1]) }
    case 'PAIERR':
      return { type, detail: f.join(',') }
    default:
      return null
  }
}

const NOISE_LIMIT = 64 // same threshold as the OpenPlotter app
const NOISE_NONE = 255 // the firmware reports 0xff when it has no measurement

/** Same minimum versions the OpenPlotter app required: hardware 11.3, firmware 3.3.1. */
function versionWarnings (system) {
  if (!system) return []
  const older = (version, min) => {
    const v = String(version).split('.').map((x) => (x.toLowerCase() === 'x' ? 9 : Number(x) || 0))
    const i = min.findIndex((m, n) => (v[n] || 0) !== m)
    return i >= 0 && (v[i] || 0) < min[i]
  }
  const warnings = []
  if (older(system.hardwareRevision, [11, 3])) warnings.push(`Hardware ${system.hardwareRevision} is older than 11.3`)
  if (older(system.firmwareRevision, [3, 3, 1])) warnings.push(`Firmware ${system.firmwareRevision} is older than 3.3.1`)
  return warnings
}

/** Validates user input. Returns a clean station object or throws with all problems listed. */
function validateStation (input) {
  const errors = []
  const text = (k) => String(input?.[k] ?? '').trim().toUpperCase()
  const num = (k, min, max) => {
    const raw = String(input?.[k] ?? '').trim()
    const v = Number(raw)
    if (raw === '' || !Number.isInteger(v) || v < min || v > max) {
      errors.push(`${k}: whole number from ${min} to ${max} required`)
    }
    return v
  }
  const mmsi = String(input?.mmsi ?? '').trim()
  if (!/^[1-9]\d{8}$/.test(mmsi)) errors.push('mmsi: exactly 9 digits required')
  const name = text('name')
  if (!/^[A-Z0-9 ]{1,20}$/.test(name)) errors.push('name: 1-20 characters, A-Z, 0-9 and space')
  const callsign = text('callsign')
  if (!/^[A-Z0-9]{0,7}$/.test(callsign)) errors.push('callsign: up to 7 characters, A-Z and 0-9')
  const type = Number(input?.type)
  if (!VESSEL_TYPES[type]) errors.push('type: one of 30, 34, 36, 37')
  const length = num('length', 1, 255)
  const beam = num('beam', 1, 126)
  // AIS encodes the distances to port and starboard in 6 bits (max 63 m).
  const portOffset = num('portOffset', 0, 63)
  const bowOffset = num('bowOffset', 0, 255)
  if (portOffset > beam) errors.push('portOffset: must not exceed beam')
  if (beam - portOffset > 63) errors.push('portOffset: starboard distance must not exceed 63 m')
  if (bowOffset > length) errors.push('bowOffset: must not exceed length')
  if (errors.length) throw Object.assign(new Error(errors.join('; ')), { statusCode: 400 })
  return { mmsi: Number(mmsi), name, callsign, type, length, beam, portOffset, bowOffset }
}

function stationCommand (s) {
  return 'station ' + STATION_FIELDS.map((k) => s[k]).join(',')
}

function stationMatches (sentence, s) {
  return STATION_FIELDS.every((k) => sentence[k === 'type' ? 'vesselType' : k] === s[k])
}

module.exports = { NOISE_LIMIT, NOISE_NONE, versionWarnings, VESSEL_TYPES, checksum, parse, validateStation, stationCommand, stationMatches }
