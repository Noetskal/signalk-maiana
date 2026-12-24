'use strict';
const dgram = require('node:dgram');
const net = require('node:net');

const DEFAULTS = Object.freeze({
  enabled: true, host: '127.0.0.1', commandPort: 40440,
  statusPort: 10110, pollIntervalSeconds: 30, connectionTimeoutMs: 2000
});

function numeric(value) {
  if (value === undefined || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? n : value;
}

function parseSentence(line) {
  const fields = String(line || '').trim().split('*', 1)[0].split(',');
  const f = fields;
  switch (f[0]) {
    case '$PAISYS':
      return {
        'MAIANA.hardwareRevision': f[1] || '',
        'MAIANA.firmwareRevision': f[2] || '',
        'MAIANA.serialNumber': f[3] || '',
        'MAIANA.MCUtype': f[4] || '',
        'MAIANA.breakoutGeneration': f[5] || '',
        'MAIANA.bootloader': f[6] || ''
      };
    case '$PAISTN':
      return {
        'MAIANA.station.MMSI': f[1] || '',
        'MAIANA.station.vesselName': f[2] || '',
        'MAIANA.station.callSign': f[3] || '',
        'MAIANA.station.vesselType': numeric(f[4]),
        'MAIANA.station.LOA': numeric(f[5]),
        'MAIANA.station.beam': numeric(f[6]),
        'MAIANA.station.portOffset': numeric(f[7]),
        'MAIANA.station.bowOffset': numeric(f[8])
      };
    case '$PAITXCFG':
      return {
        'MAIANA.transmission.hardwarePresent': numeric(f[1]),
        'MAIANA.transmission.hardwareSwitch': numeric(f[2]),
        'MAIANA.transmission.softwareSwitch': numeric(f[3]),
        'MAIANA.transmission.stationData': numeric(f[4]),
        'MAIANA.transmission.status': numeric(f[5])
      };
    default:
      return null;
  }
}

function validateOptions(input) {
  const o = Object.assign({}, DEFAULTS, input || {});
  if (typeof o.enabled !== 'boolean') throw new Error('enabled must be boolean');
  if (typeof o.host !== 'string' || !o.host.trim()) throw new Error('host must not be empty');
  ['commandPort', 'statusPort'].forEach((key) => {
    if (!Number.isInteger(o[key]) || o[key] < 1 || o[key] > 65535) {
      throw new Error(key + ' must be an integer from 1 to 65535');
    }
  });
  if (!Number.isInteger(o.pollIntervalSeconds) || o.pollIntervalSeconds < 10 || o.pollIntervalSeconds > 3600) {
    throw new Error('pollIntervalSeconds must be between 10 and 3600');
  }
  if (!Number.isInteger(o.connectionTimeoutMs) || o.connectionTimeoutMs < 250 || o.connectionTimeoutMs > 15000) {
    throw new Error('connectionTimeoutMs must be between 250 and 15000');
  }
  return o;
}

function createTransmissionPutHandler(sendCommand) {
  return function transmissionPutHandler(_context, _path, value, callback) {
    if (typeof value !== 'boolean') {
      return { state: 'COMPLETED', statusCode: 400, message: 'value must be a boolean' };
    }
    if (typeof callback !== 'function') {
      return { state: 'COMPLETED', statusCode: 500, message: 'Signal K PUT callback is unavailable' };
    }

    sendCommand(value ? 'tx on\\r\\n' : 'tx off\\r\\n').then(
      () => callback({ state: 'COMPLETED', statusCode: 200 }),
      (err) => callback({
        state: 'COMPLETED',
        statusCode: 503,
        message: err && err.message ? err.message : 'Unable to send MAIANA transmission command'
      })
    );
    return { state: 'PENDING' };
  };
}

function stationCommand(body) {
  const b = body || {};
  const mmsi = String(b.mmsi || '');
  const name = String(b.vesselName || '').toUpperCase();
  const call = String(b.callSign || '').toUpperCase();
  const type = Number(b.vesselType);
  const loa = Number(b.loa);
  const beam = Number(b.beam);
  const port = Number(b.portOffset);
  const bow = Number(b.bowOffset);
  if (!/^\d{9}$/.test(mmsi)) throw new Error('MMSI must contain exactly 9 digits');
  if (!/^[0-9A-Z ]{1,20}$/.test(name)) throw new Error('Vessel name must be 1–20 uppercase letters, digits or spaces');
  if (!/^[0-9A-Z]{0,7}$/.test(call)) throw new Error('Call sign must contain at most 7 uppercase letters or digits');
  if (![30, 34, 36, 37].includes(type)) throw new Error('Vessel type must be 30, 34, 36 or 37');
  if (!Number.isInteger(loa) || loa < 1 || loa > 999) throw new Error('LOA must be 1–999 metres');
  if (!Number.isInteger(beam) || beam < 1 || beam > 999) throw new Error('Beam must be 1–999 metres');
  if (!Number.isFinite(port) || Math.abs(port) > 999) throw new Error('Port offset must be between -999 and 999 metres');
  if (!Number.isFinite(bow) || Math.abs(bow) > 999) throw new Error('Bow offset must be between -999 and 999 metres');
  return 'station ' + [mmsi, name, call, type, loa, beam, port, bow].join(',') + '\r\n';
}

module.exports = function register(app) {
  let options = Object.assign({}, DEFAULTS);
  let udp = null;
  let tcp = null;
  let pollTimer = null;
  let reconnectTimer = null;
  let buffer = '';
  let stopping = false;
  let tcpConnected = false;
  let lastMessageAt = null;
  let lastError = null;
  let data = {};

  const plugin = {
    id: 'signalk-maiana',
    name: 'MAIANA AIS Transponder',
    description: 'Native Signal K integration for a MAIANA AIS transponder.',
    schema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean', title: 'Enable plugin', default: true },
        host: { type: 'string', title: 'MAIANA host', default: '127.0.0.1' },
        commandPort: { type: 'integer', title: 'Command UDP port', default: 40440, minimum: 1, maximum: 65535 },
        statusPort: { type: 'integer', title: 'Status TCP port', default: 10110, minimum: 1, maximum: 65535 },
        pollIntervalSeconds: { type: 'integer', title: 'Polling interval (seconds)', default: 30, minimum: 10, maximum: 3600 },
        connectionTimeoutMs: { type: 'integer', title: 'TCP timeout (ms)', default: 2000, minimum: 250, maximum: 15000 }
      }
    }
  };

  function send(command) {
    return new Promise((resolve, reject) => {
      if (!udp) return reject(new Error('Plugin is not running'));
      udp.send(Buffer.from(command, 'ascii'), options.commandPort, options.host, (err) => err ? reject(err) : resolve());
    });
  }

  function publish(parsed) {
    const values = Object.entries(parsed).map(([path, value]) => ({ path, value }));
    if (!values.length) return;
    data = Object.assign({}, data, parsed);
    lastMessageAt = new Date().toISOString();
    lastError = null;
    app.handleMessage('signalk-maiana', {
      updates: [{ $source: 'MAIANA', timestamp: lastMessageAt, values }]
    });
  }

  function lineReceived(line) {
    const parsed = parseSentence(line);
    if (parsed) publish(parsed);
  }

  function connect() {
    if (stopping || !options.enabled || tcp) return;
    buffer = '';
    const socket = new net.Socket();
    tcp = socket;
    socket.setTimeout(options.connectionTimeoutMs);
    socket.connect(options.statusPort, options.host, () => {
      tcpConnected = true;
      lastError = null;
      socket.setTimeout(0);
    });
    socket.on('data', (chunk) => {
      buffer += chunk.toString('ascii');
      if (buffer.length > 16384) buffer = buffer.slice(-8192);
      let pos;
      while ((pos = buffer.indexOf('\n')) !== -1) {
        lineReceived(buffer.slice(0, pos).replace(/\r$/, ''));
        buffer = buffer.slice(pos + 1);
      }
    });
    socket.on('timeout', () => socket.destroy(new Error('TCP status connection timed out')));
    socket.on('error', (err) => { lastError = err.message; });
    socket.on('close', () => {
      if (tcp === socket) tcp = null;
      tcpConnected = false;
      if (!stopping && options.enabled) {
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connect, 5000);
        if (reconnectTimer.unref) reconnectTimer.unref();
      }
    });
  }

  async function refresh() {
    if (!udp) throw new Error('Plugin is not running');
    for (const command of ['station?\r\n', 'tx?\r\n', 'sys?\r\n']) {
      await send(command);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return { requested: ['station', 'transmission', 'system'], requestedAt: new Date().toISOString() };
  }

  plugin.start = (configured) => {
    stopping = false;
    options = validateOptions(configured);
    if (!options.enabled) {
      app.setPluginStatus('Disabled');
      return;
    }
    udp = dgram.createSocket('udp4');
    if (typeof app.registerPutHandler === 'function') {
      app.registerPutHandler(
        'vessels.self',
        'MAIANA.transmission.softwareSwitch',
        createTransmissionPutHandler((command) => send(command)),
        'signalk-maiana'
      );
    } else {
      app.setPluginError('Signal K registerPutHandler API is not available; TX PUT control is disabled.');
    }
    udp.on('error', (err) => { lastError = err.message; });
    connect();
    pollTimer = setInterval(() => refresh().catch((err) => { lastError = err.message; }), options.pollIntervalSeconds * 1000);
    if (pollTimer.unref) pollTimer.unref();
    app.setPluginStatus('MAIANA connection starting');
    refresh().catch((err) => { lastError = err.message; });
  };

  plugin.stop = () => {
    stopping = true;
    clearInterval(pollTimer);
    clearTimeout(reconnectTimer);
    if (tcp) tcp.destroy();
    tcp = null;
    tcpConnected = false;
    if (udp) {
      try { udp.close(); } catch (_) { /* socket already closed */ }
    }
    udp = null;
  };

  plugin.registerWithRouter = (router) => {
    router.get('/serial-ports', async (_req, res) => {
      try {
        if (typeof app.getSerialPorts !== 'function') {
          return res.status(501).json({ error: 'Signal K serial-port discovery is not available on this server.' });
        }
        const ports = await app.getSerialPorts();
        return res.json({
          byId: Array.isArray(ports.byId) ? ports.byId : [],
          byPath: Array.isArray(ports.byPath) ? ports.byPath : [],
          byOpenPlotter: Array.isArray(ports.byOpenPlotter) ? ports.byOpenPlotter : [],
          serialports: Array.isArray(ports.serialports) ? ports.serialports.map((port) => ({
            path: port.path || '',
            manufacturer: port.manufacturer || '',
            serialNumber: port.serialNumber || '',
            pnpId: port.pnpId || '',
            vendorId: port.vendorId || '',
            productId: port.productId || ''
          })) : [],
          note: 'Physical serial-port inventory only; this does not report configured Signal K provider pipelines or baud rates.'
        });
      } catch (err) {
        return res.status(503).json({ error: err.message || 'Unable to enumerate serial ports.' });
      }
    });
    router.get('/status', (_req, res) => res.json({
      enabled: options.enabled, host: options.host,
      commandPort: options.commandPort, statusPort: options.statusPort,
      tcpConnected, lastMessageAt, lastError, data
    }));
    router.post('/refresh', async (_req, res) => {
      try { res.json(await refresh()); }
      catch (err) { res.status(503).json({ error: err.message }); }
    });
    router.post('/station', async (req, res) => {
      try {
        await send(stationCommand(req.body));
        res.json({ accepted: true, message: 'Command sent; refresh to verify the device response.' });
      } catch (err) { res.status(400).json({ error: err.message }); }
    });
    router.post('/transmission', async (req, res) => {
      if (!req.body || !['on', 'off'].includes(req.body.state)) {
        return res.status(400).json({ error: 'state must be "on" or "off"' });
      }
      try {
        await send('tx ' + req.body.state + '\r\n');
        return res.json({ accepted: true, state: req.body.state, message: 'Command sent; refresh to verify device state.' });
      } catch (err) { return res.status(503).json({ error: err.message }); }
    });
  };

  return plugin;
};

module.exports._test = { parseSentence, validateOptions, stationCommand, createTransmissionPutHandler };
