export const DEFAULT_SETTINGS = Object.freeze({
  stepGoal: 10000,
  serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  characteristicUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
});

export function validateTelemetry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = {};
  if (raw.hr === null) data.hr = null;
  else if (Number.isInteger(raw.hr) && raw.hr >= 1 && raw.hr <= 300) data.hr = raw.hr;
  if (Number.isSafeInteger(raw.steps) && raw.steps >= 0 && raw.steps <= 10000000) data.steps = raw.steps;
  if (Number.isInteger(raw.battery) && raw.battery >= 0 && raw.battery <= 100) data.battery = raw.battery;
  return Object.keys(data).length ? data : null;
}

// Notifications may split a JSON frame across multiple BLE packets.
export function createTelemetryDecoder(onReading) {
  const decoder = new TextDecoder();
  let buffer = '';
  return value => {
    buffer += decoder.decode(new Uint8Array(value.buffer, value.byteOffset, value.byteLength), { stream: true });
    if (buffer.length > 8192) { buffer = ''; return; }
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) parse(line);
    // Also accept a complete JSON object sent in a single notification.
    if (buffer.trim().endsWith('}')) {
      try { const raw = JSON.parse(buffer); buffer = ''; const reading = validateTelemetry(raw); if (reading) onReading(reading); } catch { /* incomplete frame */ }
    }
  };
  function parse(line) {
    try { const reading = validateTelemetry(JSON.parse(line.trim())); if (reading) onReading(reading); } catch { /* discard malformed frames */ }
  }
}

export function parseHeartRate(value) {
  if (value.byteLength < 2) return undefined;
  const flags = value.getUint8(0);
  if ((flags & 4) && !(flags & 2)) return null; // Contact supported, no skin contact.
  if ((flags & 1) && value.byteLength < 3) return undefined;
  const hr = flags & 1 ? value.getUint16(1, true) : value.getUint8(1);
  return hr > 0 && hr <= 300 ? hr : null;
}

export function dayKey(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function hourlySteps(readings, now = Date.now()) {
  const buckets = Array(24).fill(0);
  const today = dayKey(now);
  const sorted = readings.filter(r => dayKey(r.timestamp) === today && Number.isInteger(r.steps)).sort((a, b) => a.timestamp - b.timestamp);
  // The first cumulative reading is a baseline; don't assign pre-connection steps to its arrival hour.
  for (let i = 1; i < sorted.length; i++) {
    const previous = sorted[i - 1].steps;
    const current = sorted[i].steps;
    if (current >= previous) buckets[new Date(sorted[i].timestamp).getHours()] += current - previous;
  }
  return buckets;
}

export function sevenDayTotals(readings, now = Date.now()) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now); date.setDate(date.getDate() - 6 + i);
    const key = dayKey(date);
    const samples = readings.filter(r => dayKey(r.timestamp) === key);
    const steps = samples.filter(r => Number.isInteger(r.steps)).map(r => r.steps);
    const hr = samples.filter(r => Number.isInteger(r.hr)).map(r => r.hr);
    return { date, steps: steps.length ? Math.max(...steps) : null, hr: hr.length ? Math.round(hr.reduce((a, b) => a + b, 0) / hr.length) : null };
  });
}

export function toCsv(readings) {
  return 'timestamp,heart_rate_bpm,total_steps,battery_percent,source\r\n' + readings.map(r => [new Date(r.timestamp).toISOString(), r.hr ?? '', r.steps ?? '', r.battery ?? '', r.source === 'demo' ? 'demo' : 'watch'].join(',')).join('\r\n');
}

export function createDemo(now = Date.now()) {
  const hourly = [0,0,0,0,0,35,165,410,670,360,240,590,1030,460,330,580,840,565,340,130,72,25,0,0];
  const start = new Date(now); start.setHours(0,0,0,0);
  const heart = [62,60,59,58,61,60,65,71,68,80,76,69,71,75,70,68,77,82,73,70,75,88,96,108,91,82,78,74,79,84,76,71,73,80,77,72,67,71,75,79,72,73,69,74,70,72,70,72];
  let steps = 0;
  const readings = heart.map((hr, i) => {
    if (i % 2 === 0) steps += hourly[Math.floor(i / 2)];
    return { timestamp: start.getTime() + i * 30 * 60000, hr, steps, battery: 92 - Math.floor(i * 10 / (heart.length - 1)), source: 'demo' };
  });
  const weeklySteps = [5420,8123,7234,10380,8961,6150,6842];
  const weeklyHr = [76,73,75,78,71,74,72];
  const weekly = weeklySteps.map((value, i) => { const date = new Date(now); date.setDate(date.getDate() - 6 + i); return {date, steps:value, hr:weeklyHr[i]}; });
  return { hourly, heart, readings, weekly, current: { hr:72, steps:hourly.reduce((a,b)=>a+b,0), battery:82 } };
}
