import { createTelemetryDecoder, parseHeartRate } from './data.js';

export class WatchConnection {
  constructor({ onReading, onDisconnect }) { this.onReading = onReading; this.onDisconnect = onDisconnect; this.subscriptions = []; this.device = null; this.ready = false; }

  async connect(settings) {
    if (!globalThis.isSecureContext) throw new Error('Bluetooth needs a secure page. Open this dashboard on localhost or HTTPS.');
    if (!navigator.bluetooth) throw new Error('This browser does not expose Web Bluetooth. Open the dashboard in Google Chrome or Microsoft Edge to connect.');
    this.disconnect();
    // requestDevice is called directly from a user gesture. The chooser is intentional;
    // custom names and service advertising vary across prototype firmware.
    const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [settings.serviceUuid, 'heart_rate', 'battery_service'] });
    this.device = device;
    let initial = {};
    const channels = [];
    const deliver = patch => { if (this.ready) this.onReading(patch); else initial = { ...initial, ...patch }; };
    this.disconnectedHandler = () => {
      const wasReady = this.ready;
      this.ready = false;
      this.cleanup();
      if (wasReady) this.onDisconnect();
    };
    device.addEventListener('gattserverdisconnected', this.disconnectedHandler);
    try {
      if (!device.gatt) throw new Error('This device does not provide a Bluetooth GATT server.');
      const server = await device.gatt.connect();
      // GATT discovery is sequential: many BLE stacks reject concurrent operations.
      const custom = await this.findCharacteristic(server, settings.serviceUuid, settings.characteristicUuid);
      if (custom) {
        const decode = createTelemetryDecoder(deliver);
        if (await this.subscribe(custom, value => decode(value))) channels.push('telemetry');
      }
      const heart = await this.findCharacteristic(server, 'heart_rate', 'heart_rate_measurement');
      if (heart && await this.subscribe(heart, value => { const hr = parseHeartRate(value); if (hr !== undefined) deliver({ hr }); })) channels.push('heart rate');
      const battery = await this.findCharacteristic(server, 'battery_service', 'battery_level');
      if (battery) await this.subscribe(battery, value => { if (value.byteLength && value.getUint8(0) <= 100) deliver({ battery: value.getUint8(0) }); });
      if (!channels.length) throw new Error('No compatible telemetry was found. Check the service and notification UUIDs in Settings, and make sure the firmware exposes notifications or readable measurements.');
      if (!device.gatt.connected) throw new Error('The watch disconnected during pairing. Keep it nearby and try again.');
      this.ready = true;
      return { name: device.name || 'PULSE One', channels, initial };
    } catch (error) { this.disconnect(); throw error; }
  }

  async findCharacteristic(server, service, characteristic) {
    try { return await (await server.getPrimaryService(service)).getCharacteristic(characteristic); } catch { return null; }
  }

  async subscribe(characteristic, parse) {
    let usable = false;
    if (characteristic.properties.notify || characteristic.properties.indicate) {
      const handler = event => parse(event.target.value);
      characteristic.addEventListener('characteristicvaluechanged', handler);
      this.subscriptions.push({ characteristic, handler });
      try { await characteristic.startNotifications(); usable = true; } catch { /* Try readable value below. */ }
    }
    if (characteristic.properties.read) {
      try { parse(await characteristic.readValue()); usable = true; } catch { /* Notifications may still work. */ }
    }
    return usable;
  }

  cleanup() {
    for (const { characteristic, handler } of this.subscriptions) characteristic.removeEventListener('characteristicvaluechanged', handler);
    this.subscriptions = [];
  }

  disconnect() {
    this.ready = false;
    this.cleanup();
    if (this.device) {
      if (this.disconnectedHandler) this.device.removeEventListener('gattserverdisconnected', this.disconnectedHandler);
      if (this.device.gatt?.connected) this.device.gatt.disconnect();
    }
    this.device = null;
  }
}
