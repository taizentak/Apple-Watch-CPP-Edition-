import test from 'node:test';
import assert from 'node:assert/strict';
import { WatchConnection } from '../bluetooth.js';
import { DEFAULT_SETTINGS } from '../data.js';

class Characteristic extends EventTarget {
  constructor(properties, bytes) { super(); this.properties=properties;this.value=bytes?new DataView(Uint8Array.from(bytes).buffer):null; }
  async startNotifications() { if(this.failNotify)throw new Error('Notifications failed');return this; }
  async readValue() { if(this.failRead)throw new Error('Read failed');return this.value; }
  emit(text) { const bytes=new TextEncoder().encode(text);this.value=new DataView(bytes.buffer);this.dispatchEvent(new Event('characteristicvaluechanged')); }
}

function mockDevice(characteristics) {
  const device=new EventTarget();device.name='Test PULSE';
  device.gatt={connected:false,async connect(){this.connected=true;return this;},disconnect(){this.connected=false;device.dispatchEvent(new Event('gattserverdisconnected'));},async getPrimaryService(service){return{async getCharacteristic(uuid){const characteristic=characteristics[`${service}/${uuid}`];if(!characteristic)throw new Error('Not found');return characteristic;}};}};
  return device;
}

function installBluetooth(device) {
  const previousSecure=Object.getOwnPropertyDescriptor(globalThis,'isSecureContext');
  const previousBluetooth=Object.getOwnPropertyDescriptor(navigator,'bluetooth');
  Object.defineProperty(globalThis,'isSecureContext',{value:true,configurable:true});
  let options;
  Object.defineProperty(navigator,'bluetooth',{value:{async requestDevice(input){options=input;return device;}},configurable:true});
  return {get options(){return options;},restore(){if(previousSecure)Object.defineProperty(globalThis,'isSecureContext',previousSecure);else delete globalThis.isSecureContext;if(previousBluetooth)Object.defineProperty(navigator,'bluetooth',previousBluetooth);else delete navigator.bluetooth;}};
}

test('pairs with custom telemetry and removes subscriptions on manual disconnect',async()=>{
  const tx=new Characteristic({notify:true});
  const device=mockDevice({[`${DEFAULT_SETTINGS.serviceUuid}/${DEFAULT_SETTINGS.characteristicUuid}`]:tx});
  const mock=installBluetooth(device);const readings=[];let disconnects=0;
  try{
    const watch=new WatchConnection({onReading:r=>readings.push(r),onDisconnect:()=>disconnects++});
    const result=await watch.connect(DEFAULT_SETTINGS);
    assert.deepEqual(result.channels,['telemetry']);assert.equal(result.name,'Test PULSE');
    assert.ok(mock.options.optionalServices.includes('heart_rate'));
    tx.emit('{"hr":72,"steps":100}\n');assert.deepEqual(readings,[{hr:72,steps:100}]);
    watch.disconnect();tx.emit('{"hr":80}\n');
    assert.equal(readings.length,1);assert.equal(disconnects,0);assert.equal(device.gatt.connected,false);
  }finally{mock.restore();}
});

test('reads standard heart rate and battery, and reports unexpected disconnection',async()=>{
  const hr=new Characteristic({read:true},[0,74]);const battery=new Characteristic({read:true},[82]);
  const device=mockDevice({'heart_rate/heart_rate_measurement':hr,'battery_service/battery_level':battery});
  const mock=installBluetooth(device);let disconnects=0;
  try{
    const watch=new WatchConnection({onReading:()=>{},onDisconnect:()=>disconnects++});
    const result=await watch.connect(DEFAULT_SETTINGS);assert.deepEqual(result.initial,{hr:74,battery:82});
    device.gatt.disconnect();assert.equal(disconnects,1);assert.equal(watch.ready,false);
    watch.disconnect();
  }finally{mock.restore();}
});

test('rejects devices with no usable sensor channel and cleans up',async()=>{
  const tx=new Characteristic({notify:true});tx.failNotify=true;
  const device=mockDevice({[`${DEFAULT_SETTINGS.serviceUuid}/${DEFAULT_SETTINGS.characteristicUuid}`]:tx});
  const mock=installBluetooth(device);
  try{
    const watch=new WatchConnection({onReading:()=>assert.fail('Unexpected reading'),onDisconnect:()=>{}});
    await assert.rejects(watch.connect(DEFAULT_SETTINGS),/No compatible telemetry/);
    assert.equal(device.gatt.connected,false);assert.equal(watch.subscriptions.length,0);assert.equal(watch.ready,false);
  }finally{mock.restore();}
});

test('explains missing browser Bluetooth support',async()=>{
  const mock=installBluetooth(mockDevice({}));
  try{
    delete navigator.bluetooth;
    const watch=new WatchConnection({onReading:()=>{},onDisconnect:()=>{}});
    await assert.rejects(watch.connect(DEFAULT_SETTINGS),/Chrome or Microsoft Edge/);
  }finally{mock.restore();}
});
