import React, { useCallback, useEffect, useState } from 'react';

const DEFAULTS = { enabled: true, host: '127.0.0.1', commandPort: 40440, statusPort: 10110, pollIntervalSeconds: 30, connectionTimeoutMs: 2000 };
const API = '/plugins/signalk-maiana';
const field = { display: 'block', width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 5, border: '1px solid var(--border-color, #888)', background: 'var(--input-bg, transparent)', color: 'var(--text-color, inherit)' };
const section = { border: '1px solid var(--border-color, #888)', borderRadius: 8, padding: 14, marginBottom: 14 };
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 };

function Field({ label, value, onChange, type = 'text', min, max, step = 1 }) {
  return <label style={{ display: 'block', minWidth: 0 }}>
    <strong style={{ display: 'block', marginBottom: 5 }}>{label}</strong>
    <input style={field} type={type} value={value ?? ''} min={min} max={max} step={step}
      onChange={e => onChange(type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
  </label>;
}
function Metric({ label, value }) {
  return <div style={{ padding: 10, borderRadius: 6, background: 'var(--secondary-bg, rgba(127,127,127,.10))', minWidth: 0 }}>
    <div style={{ fontSize: 12, opacity: .7 }}>{label}</div>
    <strong style={{ fontSize: 16, overflowWrap: 'anywhere' }}>{value === undefined || value === null || value === '' ? '—' : String(value)}</strong>
  </div>;
}

export default function PluginConfigurationPanel({ configuration, save }) {
  const [config, setConfig] = useState(() => ({ ...DEFAULTS, ...(configuration || {}) }));
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [serialPorts, setSerialPorts] = useState(null);
  const [serialPortsError, setSerialPortsError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [station, setStation] = useState({ mmsi: '', vesselName: '', callSign: '', vesselType: 37, loa: '', beam: '', portOffset: 0, bowOffset: 0 });

  useEffect(() => setConfig({ ...DEFAULTS, ...(configuration || {}) }), [configuration]);

  const loadStatus = useCallback(async () => {
    try {
      const response = await fetch(API + '/status', { credentials: 'include' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const result = await response.json();
      setStatus(result);
      setStatusError('');
      const d = result.data || {};
      setStation(current => ({
        ...current,
        mmsi: d['MAIANA.station.MMSI'] ?? current.mmsi,
        vesselName: d['MAIANA.station.vesselName'] ?? current.vesselName,
        callSign: d['MAIANA.station.callSign'] ?? current.callSign,
        vesselType: d['MAIANA.station.vesselType'] ?? current.vesselType,
        loa: d['MAIANA.station.LOA'] ?? current.loa,
        beam: d['MAIANA.station.beam'] ?? current.beam,
        portOffset: d['MAIANA.station.portOffset'] ?? current.portOffset,
        bowOffset: d['MAIANA.station.bowOffset'] ?? current.bowOffset
      }));
    } catch (error) { setStatusError(error.message || 'Status konnte nicht geladen werden'); }
  }, []);

  useEffect(() => {
    loadStatus();
    const timer = setInterval(loadStatus, 5000);
    return () => clearInterval(timer);
  }, [loadStatus]);

  const loadSerialPorts = useCallback(async () => {
    try {
      const response = await fetch(API + '/serial-ports', { credentials: 'include' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || ('HTTP ' + response.status));
      setSerialPorts(result);
      setSerialPortsError('');
    } catch (error) {
      setSerialPortsError(error.message || 'Serielle Geräte konnten nicht ermittelt werden');
    }
  }, []);

  useEffect(() => { loadSerialPorts(); }, [loadSerialPorts]);

  const request = async (path, body = {}) => {
    setBusy(true); setNotice('');
    try {
      const response = await fetch(API + path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || ('HTTP ' + response.status));
      setNotice(result.message || 'Befehl gesendet. Gerätestatus wird abgefragt.');
      await loadStatus();
    } catch (error) { setNotice('Fehler: ' + (error.message || 'Unbekannter Fehler')); }
    finally { setBusy(false); }
  };

  const d = status?.data || {};
  const txOn = Number(d['MAIANA.transmission.softwareSwitch']) === 1;
  const displayBool = value => value === undefined ? undefined : Number(value) === 1 ? 'Ja / Ein' : 'Nein / Aus';

  return <div style={{ color: 'var(--text-color, inherit)', lineHeight: 1.45 }}>
    <section style={section}>
      <h3 style={{ marginTop: 0 }}>MAIANA Gerätestatus</h3>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
        <strong>{status?.tcpConnected ? 'TCP verbunden' : 'TCP nicht verbunden'}</strong>
        <span style={{ opacity: .7 }}>{status?.lastMessageAt ? 'Letzte Daten: ' + new Date(status.lastMessageAt).toLocaleString() : 'Noch keine Gerätedaten empfangen'}</span>
        <button type="button" disabled={busy} onClick={() => request('/refresh')} style={{ marginLeft: 'auto' }}>Jetzt aktualisieren</button>
      </div>
      {statusError && <p role="alert" style={{ color: '#c44' }}>Status nicht verfügbar: {statusError}</p>}
      {status?.lastError && <p role="alert" style={{ color: '#c44' }}>{status.lastError}</p>}
      <div style={grid}>
        <Metric label="Hardware" value={d['MAIANA.hardwareRevision']} />
        <Metric label="Firmware" value={d['MAIANA.firmwareRevision']} />
        <Metric label="MCU" value={d['MAIANA.MCUtype']} />
        <Metric label="Seriennummer" value={d['MAIANA.serialNumber']} />
        <Metric label="TX-Hardware vorhanden" value={displayBool(d['MAIANA.transmission.hardwarePresent'])} />
        <Metric label="Hardware-Schalter" value={displayBool(d['MAIANA.transmission.hardwareSwitch'])} />
        <Metric label="Software-TX" value={displayBool(d['MAIANA.transmission.softwareSwitch'])} />
        <Metric label="Stationsdaten" value={displayBool(d['MAIANA.transmission.stationData'])} />
        <Metric label="Sendestatus" value={displayBool(d['MAIANA.transmission.status'])} />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        <button type="button" disabled={busy || !status?.tcpConnected} onClick={() => {
          const state = txOn ? 'off' : 'on';
          if (window.confirm('Software-TX wirklich ' + (state === 'on' ? 'einschalten' : 'ausschalten') + '?')) request('/transmission', { state });
        }}>{txOn ? 'Software-TX ausschalten' : 'Software-TX einschalten'}</button>
        <small style={{ alignSelf: 'center', opacity: .7 }}>TX wird niemals automatisch aktiviert.</small>
      </div>
      {notice && <p role="status">{notice}</p>}
    </section>

    <section style={section}>
      <h3 style={{ marginTop: 0 }}>AIS Stationsdaten</h3>
      <p style={{ opacity: .75 }}>Die Daten werden an MAIANA gesendet. Danach aktualisieren und die Rückmeldung des Geräts prüfen.</p>
      <div style={grid}>
        <Field label="MMSI" value={station.mmsi} onChange={v => setStation(s => ({ ...s, mmsi: v }))} />
        <Field label="Schiffsname" value={station.vesselName} onChange={v => setStation(s => ({ ...s, vesselName: v }))} />
        <Field label="Rufzeichen" value={station.callSign} onChange={v => setStation(s => ({ ...s, callSign: v }))} />
        <label><strong style={{ display: 'block', marginBottom: 5 }}>Schiffstyp</strong><select style={field} value={station.vesselType} onChange={e => setStation(s => ({ ...s, vesselType: Number(e.target.value) }))}>
          <option value={30}>Fischerei</option><option value={34}>Tauchen</option><option value={36}>Segeln</option><option value={37}>Sportboot</option>
        </select></label>
        <Field label="Länge über alles (m)" type="number" min={1} max={999} value={station.loa} onChange={v => setStation(s => ({ ...s, loa: v }))} />
        <Field label="Breite (m)" type="number" min={1} max={999} value={station.beam} onChange={v => setStation(s => ({ ...s, beam: v }))} />
        <Field label="Port Offset (m)" type="number" min={-999} max={999} step={0.1} value={station.portOffset} onChange={v => setStation(s => ({ ...s, portOffset: v }))} />
        <Field label="Bow Offset (m)" type="number" min={-999} max={999} step={0.1} value={station.bowOffset} onChange={v => setStation(s => ({ ...s, bowOffset: v }))} />
      </div>
      <button type="button" disabled={busy} onClick={() => {
        if (window.confirm('Stationsdaten an den MAIANA-Transponder senden?')) request('/station', station);
      }} style={{ marginTop: 12 }}>Stationsdaten senden</button>
    </section>

    <section style={section}>
      <h3 style={{ marginTop: 0 }}>Erkannte serielle Geräte</h3>
      <p style={{ opacity: .75 }}>Read-only-Auflistung der vom Betriebssystem erkannten seriellen Schnittstellen. Das ist keine Aussage darüber, welche davon Signal K aktuell verwendet.</p>
      <button type="button" onClick={loadSerialPorts}>Geräteliste aktualisieren</button>
      {serialPortsError && <p role="alert" style={{ color: '#c44' }}>{serialPortsError}</p>}
      {serialPorts && <>
        {serialPorts.serialports?.length > 0 ? <div style={{ ...grid, marginTop: 12 }}>
          {serialPorts.serialports.map((port, index) => <div key={port.path || index} style={{ padding: 10, border: '1px solid var(--border-color, #888)', borderRadius: 6 }}>
            <strong>{port.path || 'Unbekannter Port'}</strong>
            <div style={{ fontSize: 12, opacity: .75 }}>{[port.manufacturer, port.serialNumber && ('SN: ' + port.serialNumber), port.vendorId && ('VID: ' + port.vendorId), port.productId && ('PID: ' + port.productId)].filter(Boolean).join(' · ') || 'Keine Zusatzinformationen'}</div>
          </div>)}
        </div> : <p>Keine seriellen Geräte über die Portliste gemeldet.</p>}
        {serialPorts.byId?.length > 0 && <p><strong>/dev/serial/by-id:</strong> {serialPorts.byId.join(', ')}</p>}
        {serialPorts.byPath?.length > 0 && <p><strong>/dev/serial/by-path:</strong> {serialPorts.byPath.join(', ')}</p>}
        <small style={{ opacity: .7 }}>{serialPorts.note}</small>
      </>}
    </section>

    <section style={section}>
      <h3 style={{ marginTop: 0 }}>Verbindung und Abfrage</h3>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
        <input type="checkbox" checked={!!config.enabled} onChange={e => setConfig(c => ({ ...c, enabled: e.target.checked }))} /> Plugin aktivieren
      </label>
      <div style={grid}>
        <Field label="MAIANA Host / IP" value={config.host} onChange={v => setConfig(c => ({ ...c, host: v }))} />
        <Field label="Command UDP Port" type="number" min={1} max={65535} value={config.commandPort} onChange={v => setConfig(c => ({ ...c, commandPort: v }))} />
        <Field label="Status TCP Port" type="number" min={1} max={65535} value={config.statusPort} onChange={v => setConfig(c => ({ ...c, statusPort: v }))} />
        <Field label="Abfrageintervall (Sekunden)" type="number" min={10} max={3600} value={config.pollIntervalSeconds} onChange={v => setConfig(c => ({ ...c, pollIntervalSeconds: v }))} />
        <Field label="TCP Timeout (ms)" type="number" min={250} max={15000} value={config.connectionTimeoutMs} onChange={v => setConfig(c => ({ ...c, connectionTimeoutMs: v }))} />
      </div>
      <p style={{ opacity: .7 }}>Standardmäßig lokal über UDP 40440 und TCP 10110. Diese Version verändert keine Signal-K-Verbindungseinstellungen. Automatische Erkennung folgt nach dem ersten Hardwaretest.</p>
      <button type="button" onClick={() => { save({ ...config }); setNotice('Speichern angefordert. Signal K übernimmt die Konfiguration und startet das Plugin neu.'); }}>Konfiguration speichern</button>
    </section>
  </div>;
}
