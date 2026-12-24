# Signal K MAIANA Plugin

Native Signal K server plugin for monitoring and configuring a MAIANA AIS transponder.

## Initial implementation

Protocol details implemented from the upstream OpenPlotter MAIANA integration:
- UDP command interface: default `127.0.0.1:40440`
- TCP status stream: default `127.0.0.1:10110`
- Query commands: `station?\r\n`, `tx?\r\n`, `sys?\r\n`
- Status sentences: `$PAISYS`, `$PAISTN`, `$PAITXCFG`
- Commands: `station ...\r\n`, `tx on\r\n`, `tx off\r\n`

The plugin does not modify Signal K serial connections, restart Signal K, or flash firmware.

## Install for development

On the Signal K host:

```sh
cd ~/.signalk
npm install https://github.com/Noetskal/signalk-maiana.git
```

Enable **MAIANA AIS Transponder** under Server → Plugin Config.

## Configuration

Defaults target a MAIANA bridge on the same host. The TCP stream reconnects after disconnects. UDP is connectionless: a successful send is not proof of device receipt.

| Setting | Default |
| --- | --- |
| Enabled | true |
| MAIANA host | 127.0.0.1 |
| Command UDP port | 40440 |
| Status TCP port | 10110 |
| Poll interval | 30 seconds |
| TCP timeout | 2000 ms |

## Plugin router endpoints

- `GET /status`
- `POST /refresh`
- `POST /station`
- `POST /transmission` with JSON `{"state":"on"}` or `{"state":"off"}`

These endpoints are mounted by Signal K's plugin router. Check access controls before exposing the admin interface outside a trusted network.

## Signal K paths

Published below `vessels.self` with source label `MAIANA`, including `MAIANA.hardwareRevision`, `MAIANA.station.MMSI`, and `MAIANA.transmission.softwareSwitch`.

## Development

```sh
npm test
npm run lint
```

## Safety and limitations

- TX is never enabled automatically.
- TX changes require an explicit API request.
- Station data is validated before sending.
- Commands are not acknowledgements; refresh and inspect the device response.
- Firmware flashing, noise detection, channel diagnostics and automatic serial-pipeline configuration are not implemented yet.
