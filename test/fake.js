'use strict'
// Behaves like the firmware: station data is used for transmission only after a
// reboot, TX is enabled by default, numbers are stored as atoi() would.
const { checksum } = require('../lib/protocol')
const nmea = (body) => `$${body}*${checksum(body)}`

function fakeMaiana (send, opts = {}) {
  const dev = { eeprom: null, active: null, softTx: true, hwSwitch: true, log: [], drop: () => false, corrupt: () => false, n: 0 }
  Object.assign(dev, opts)
  const reply = (body) => {
    const n = dev.n++
    let line = nmea(body)
    if (dev.drop(n, body)) return
    if (dev.corrupt(n, body)) line = line.slice(0, -2) + '00'
    setImmediate(() => send(line))
  }
  const station = () => {
    const s = dev.eeprom || [0, '', '', 0, 0, 0, 0, 0]
    reply(`PAISTN,${s.join(',')}`)
  }
  const txcfg = () => {
    const has = !!dev.eeprom
    reply(`PAITXCFG,1,${+dev.hwSwitch},${+dev.softTx},${+has},${+(dev.hwSwitch && dev.softTx && has)}`)
  }
  const sys = () => reply('PAISYS,11.3.0,4.4.1,,STM32L422,1,1')
  dev.command = (cmd) => {
    dev.log.push(cmd)
    if (cmd === 'sys?') sys()
    else if (cmd === 'station?') station()
    else if (cmd === 'tx?') txcfg()
    else if (cmd === 'tx on') { dev.softTx = true; txcfg() } else if (cmd === 'tx off') { dev.softTx = false; txcfg() } else if (cmd === 'reboot') { dev.active = dev.eeprom; sys(); station(); txcfg() } else if (cmd.startsWith('station ')) {
      const f = cmd.slice(8).split(',')
      dev.eeprom = [parseInt(f[0]), f[1], f[2], ...f.slice(3).map((x) => parseInt(x))]
      station()
    }
  }
  return dev
}

module.exports = { fakeMaiana, nmea }
