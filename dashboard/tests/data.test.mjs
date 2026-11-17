import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTelemetry, createTelemetryDecoder, parseHeartRate, hourlySteps, sevenDayTotals, createDemo, toCsv } from '../data.js';

const packet = value => { const bytes = new TextEncoder().encode(value); return new DataView(bytes.buffer); };
const timestamp = hour => new Date(2026,10,10,hour).getTime();

test('telemetry accepts only valid sensor fields, including zero steps and battery',()=>{
  assert.deepEqual(validateTelemetry({hr:72,steps:0,battery:0,unknown:true}),{hr:72,steps:0,battery:0});
  assert.deepEqual(validateTelemetry({hr:null,steps:6842,battery:82}),{hr:null,steps:6842,battery:82});
  for(const value of [null,[],{},'hello',{hr:0},{hr:301},{hr:'72'},{steps:-1},{steps:3.5},{battery:101}])assert.equal(validateTelemetry(value),null);
});

test('telemetry joins fragmented packets and handles several frames',()=>{
  const readings=[];const decode=createTelemetryDecoder(r=>readings.push(r));
  decode(packet('{"hr":7'));decode(packet('2,"steps":6842}\n{"battery":82}\n'));
  assert.deepEqual(readings,[{hr:72,steps:6842},{battery:82}]);
});

test('telemetry respects DataView offsets and recovers after malformed frames',()=>{
  const readings=[];const decode=createTelemetryDecoder(r=>readings.push(r));
  const bytes=new TextEncoder().encode('junk{"hr":80}\nend');
  decode(new DataView(bytes.buffer,4,10));
  decode(packet('garbage\n{"steps":52}\n'));
  assert.deepEqual(readings,[{hr:80},{steps:52}]);
});

test('telemetry accepts complete single-packet JSON and bounds broken buffers',()=>{
  const readings=[];const decode=createTelemetryDecoder(r=>readings.push(r));
  decode(packet('{"hr":79}'));decode(packet('x'.repeat(8193)));decode(packet('{"hr":81}\n'));
  assert.deepEqual(readings,[{hr:79},{hr:81}]);
});

test('standard heart-rate decoding supports 8 and 16 bits and skin contact',()=>{
  assert.equal(parseHeartRate(new DataView(Uint8Array.from([0,72]).buffer)),72);
  assert.equal(parseHeartRate(new DataView(Uint8Array.from([1,4,1]).buffer)),260);
  assert.equal(parseHeartRate(new DataView(Uint8Array.from([4,72]).buffer)),null);
  assert.equal(parseHeartRate(new DataView(Uint8Array.from([6,72]).buffer)),72);
  assert.equal(parseHeartRate(new DataView(Uint8Array.from([1,72]).buffer)),undefined);
  assert.equal(parseHeartRate(new DataView(new ArrayBuffer(0))),undefined);
});

test('hourly steps use cumulative differences, ignore prior days, and handle counter resets',()=>{
  const readings=[{timestamp:timestamp(8),steps:4000},{timestamp:timestamp(9),steps:4100},{timestamp:timestamp(10),steps:25},{timestamp:timestamp(11),steps:75},{timestamp:timestamp(-1),steps:9999}];
  const hours=hourlySteps(readings,timestamp(12));
  assert.equal(hours[8],0);assert.equal(hours[9],100);assert.equal(hours[10],0);assert.equal(hours[11],50);
  assert.equal(hours.reduce((a,b)=>a+b,0),150);
});

test('weekly totals keep missing days empty and avoid adding cumulative readings',()=>{
  const week=sevenDayTotals([{timestamp:timestamp(8),steps:500,hr:60},{timestamp:timestamp(9),steps:800,hr:80}],timestamp(12));
  assert.equal(week.length,7);assert.equal(week[0].steps,null);assert.equal(week[6].steps,800);assert.equal(week[6].hr,70);
});

test('demo hourly counts and reading totals are consistent',()=>{
  const demo=createDemo(timestamp(12));
  assert.equal(demo.current.steps,6842);assert.equal(demo.hourly.reduce((a,b)=>a+b,0),6842);
  assert.equal(demo.readings.at(-1).steps,6842);assert.equal(demo.weekly.at(-1).steps,6842);
  assert.equal(demo.readings.at(-1).battery,demo.current.battery);
});

test('CSV identifies demo data and represents unavailable metrics as empty values',()=>{
  const csv=toCsv([{timestamp:timestamp(8),hr:null,steps:0,battery:null,source:'demo'}]);
  assert.match(csv,/timestamp,heart_rate_bpm,total_steps,battery_percent,source\r\n/);
  assert.match(csv,/,\,0,,demo$/);
});
