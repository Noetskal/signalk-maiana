'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSentence, validateOptions, stationCommand } = require('../index')._test;

test('parses PAISYS sentence', () => {
  const p = parseSentence('$PAISYS,11.3.0,4.0.0,SERIAL,STM32L422,1,1*05');
  assert.equal(p['MAIANA.hardwareRevision'], '11.3.0');
  assert.equal(p['MAIANA.firmwareRevision'], '4.0.0');
  assert.equal(p['MAIANA.MCUtype'], 'STM32L422');
});
test('parses PAISTN and PAITXCFG sentences', () => {
  assert.equal(parseSentence('$PAISTN,211000001,BOAT,CALL,37,10,3,1,5*00')['MAIANA.station.vesselType'], 37);
  assert.equal(parseSentence('$PAITXCFG,1,0,1,1,0*00')['MAIANA.transmission.softwareSwitch'], 1);
});
test('ignores unrelated sentences', () => {
  assert.equal(parseSentence('$GPRMC,foo'), null);
  assert.equal(parseSentence('$PAIUNKNOWN,foo'), null);
});
test('validates option ranges', () => {
  assert.equal(validateOptions({}).commandPort, 40440);
  assert.throws(() => validateOptions({ statusPort: 70000 }), /statusPort/);
  assert.throws(() => validateOptions({ pollIntervalSeconds: 1 }), /pollIntervalSeconds/);
});
test('validates station command input', () => {
  assert.equal(stationCommand({ mmsi: '211000001', vesselName: 'Noetskal', callSign: 'ABC1234', vesselType: 37, loa: 10, beam: 3, portOffset: 1, bowOffset: 5 }), 'station 211000001,NOETSKAL,ABC1234,37,10,3,1,5\r\n');
  assert.throws(() => stationCommand({ mmsi: '123' }), /MMSI/);
  assert.throws(() => stationCommand({ mmsi: '211000001', vesselName: 'BAD,NAME' }), /Vessel name/);
});


test('serial-port route uses the public Signal K API and returns inventory only', async () => {
  const plugin = require('../index')({
    getSerialPorts: async () => ({
      byId: ['/dev/serial/by-id/usb-MAIANA'],
      byPath: ['/dev/serial/by-path/platform-serial'],
      byOpenPlotter: [],
      serialports: [{
        path: '/dev/ttyUSB0',
        manufacturer: 'Example',
        serialNumber: 'ABC123',
        vendorId: '1234',
        productId: '5678',
        baudRate: 38400
      }]
    })
  });
  let handler;
  plugin.registerWithRouter({ get: (path, fn) => { if (path === '/serial-ports') handler = fn; } });
  let response;
  const res = {
    json: value => { response = value; return res; },
    status: code => { res.statusCode = code; return res; }
  };
  await handler({}, res);
  assert.deepEqual(response.byId, ['/dev/serial/by-id/usb-MAIANA']);
  assert.equal(response.serialports[0].path, '/dev/ttyUSB0');
  assert.equal(response.serialports[0].serialNumber, 'ABC123');
  assert.equal(Object.hasOwn(response.serialports[0], 'baudRate'), false);
  assert.match(response.note, /does not report configured Signal K provider pipelines/);
});
