'use strict'
const { parse, validateStation, stationCommand, stationMatches, NOISE_NONE } = require('./protocol')

const HISTORY = 120 // one hour of noise reports, one every 30 s

const fail = (message, statusCode = 502) => Object.assign(new Error(message), { statusCode })

/**
 * Talks to one MAIANA. Every change is confirmed by the device's own answer;
 * operations run one after another so commands never interleave.
 */
class Maiana {
  constructor ({ write, onSentence = () => {}, timeoutMs = 3000, rebootTimeoutMs = 10000, attempts = 3 }) {
    Object.assign(this, { write, onSentence, timeoutMs, rebootTimeoutMs, attempts })
    this.state = { system: null, station: null, tx: null, noise: {}, noiseHistory: { A: [], B: [] }, lastTx: {}, errors: [], lastSeen: 0 }
    this.waiter = null
    this.queue = Promise.resolve()
    this.pending = 0
    this.stopped = false
  }

  receive (line) {
    const s = parse(line)
    if (!s || this.stopped) return
    this.state.lastSeen = Date.now()
    if (s.type === 'PAISYS') this.state.system = s
    if (s.type === 'PAISTN') this.state.station = s
    if (s.type === 'PAITXCFG') this.state.tx = s
    if (s.type === 'PAINF' && s.noiseFloor !== NOISE_NONE) {
      this.state.noise[s.channel] = s.noiseFloor
      this.state.noiseHistory[s.channel] = [...this.state.noiseHistory[s.channel], s.noiseFloor].slice(-HISTORY)
    }
    if (s.type === 'PAITX') this.state.lastTx[s.channel] = { messageType: s.messageType, time: new Date().toISOString() }
    if (s.type === 'PAIERR') this.state.errors = [{ detail: s.detail, time: new Date().toISOString() }, ...this.state.errors].slice(0, 10)
    if (this.waiter && this.waiter.match(s)) this.waiter.done(s)
    this.onSentence(s)
  }

  stop () {
    this.stopped = true
    if (this.waiter) this.waiter.done(null)
  }

  get busy () {
    return this.pending > 0
  }

  exclusive (fn) {
    this.pending++
    const result = this.queue.then(() => {
      if (this.stopped) throw fail('Plugin stopped', 503)
      return fn()
    }).finally(() => this.pending--)
    this.queue = result.catch(() => {})
    return result
  }

  async command (cmd, match, timeoutMs = this.timeoutMs) {
    for (let i = 0; i < this.attempts && !this.stopped; i++) {
      const answer = await new Promise((resolve) => {
        const timer = setTimeout(() => done(null), timeoutMs)
        const done = (value) => {
          clearTimeout(timer)
          this.waiter = null
          resolve(value)
        }
        this.waiter = { match, done }
        try {
          this.write(cmd)
        } catch (e) {
          done(null)
        }
      })
      if (answer) return answer
    }
    throw fail(`MAIANA did not confirm "${cmd.split(' ')[0]}" after ${this.attempts} attempts`)
  }

  _query (cmd, type) {
    return this.command(cmd, (s) => s.type === type)
  }

  poll () {
    return this.exclusive(() => this._query('tx?', 'PAITXCFG'))
  }

  refresh () {
    return this.exclusive(async () => {
      await this._query('sys?', 'PAISYS')
      await this._query('station?', 'PAISTN')
      await this._query('tx?', 'PAITXCFG')
      return this.state
    })
  }

  _setTx (on) {
    return this.command(on ? 'tx on' : 'tx off', (s) => s.type === 'PAITXCFG' && s.softwareTx === on)
  }

  setSoftwareTx (on) {
    return this.exclusive(async () => {
      if (on) {
        const current = await this._query('tx?', 'PAITXCFG')
        if (!current.stationDataProvided) throw fail('No station data stored; save MMSI and boat data first', 409)
      }
      return this._setTx(on)
    })
  }

  /**
   * Stores station data. The firmware reads it for transmission only at boot,
   * so the device is rebooted and the stored values are read back afterwards.
   * The TX switch stays as it was; a device without station data stays silent.
   */
  saveStation (input) {
    const station = validateStation(input)
    return this.exclusive(async () => {
      const before = await this._query('tx?', 'PAITXCFG')
      const keepOn = before.softwareTx && before.stationDataProvided
      // Factory default is "TX on": switch off first so nothing is sent unasked.
      if (!keepOn) await this._setTx(false)
      await this.command(stationCommand(station), (s) => s.type === 'PAISTN' && stationMatches(s, station))
      await this.command('reboot', (s) => s.type === 'PAISYS', this.rebootTimeoutMs).catch(() => {
        throw fail('Data stored, but the restart was not confirmed: power-cycle the MAIANA, then read again')
      })
      const stored = await this._query('station?', 'PAISTN')
      if (!stationMatches(stored, station)) throw fail('Stored station data differs after reboot')
      const after = await this._query('tx?', 'PAITXCFG')
      if (after.softwareTx !== keepOn) await this._setTx(keepOn)
      return this.state
    })
  }
}

module.exports = { Maiana }
