/*
 * Standalone MAX30102 pulse counter for the XIAO nRF52840.
 * Uses the IMU sketch's Wire register-access pattern; no sensor library needed.
 * Open Serial Monitor at 115200 baud and hold a fingertip still on the sensor.
 * Register reference: Analog Devices MAX30102 data sheet, Rev. 1.
 * https://www.analog.com/media/en/technical-documentation/data-sheets/MAX30102.pdf
 */
#include <Wire.h>
#include "Telemetry.h"
#include "I2CCommunication.h"
#if defined(ARDUINO_ARCH_NRF52) && !defined(ARDUINO_ARCH_MBED)
#include <Adafruit_TinyUSB.h>  // USB Serial support supplied by the nRF52 core.
#endif

const uint8_t INT_ENABLE_1 = 0x02;
const uint8_t INT_ENABLE_2 = 0x03;
const uint8_t FIFO_WR_PTR = 0x04;
const uint8_t OVF_COUNTER = 0x05;
const uint8_t FIFO_RD_PTR = 0x06;
const uint8_t FIFO_DATA = 0x07;
const uint8_t FIFO_CONFIG = 0x08;
const uint8_t MODE_CONFIG = 0x09;
const uint8_t SPO2_CONFIG = 0x0A;
const uint8_t LED_RED_PA = 0x0C;
const uint8_t LED_IR_PA = 0x0D;
const uint8_t PART_ID = 0xFF;

// 400 conversions/sec, averaged in groups of four = 100 FIFO samples/sec.
const uint16_t SAMPLE_PERIOD_MS = 10;
const uint16_t WARMUP_SAMPLES = 200;
const uint16_t MIN_BEAT_INTERVAL_MS = 300;   // Reject detections above 200 BPM.
const uint16_t MAX_BEAT_INTERVAL_MS = 2000;  // Reject intervals below 30 BPM.
const uint32_t SENSOR_TIMEOUT_MS = 3000;
const uint8_t AVERAGE_INTERVALS = 4;

// Starting values for fingertip testing; adjust for your breakout and placement.
const uint32_t MIN_FINGER_IR = 10000;
const uint32_t SATURATED_IR = 0x3FFF0;
const float MIN_PULSE_AMPLITUDE = 15.0f;
const uint8_t LED_CURRENT = 0x24;  // Approximately 7.2 mA per LED during a pulse.

enum SignalState { NO_FINGER, ACQUIRING, TRACKING, SATURATED };
SignalState signalState = NO_FINGER;
bool sensorReady = false;
uint32_t latestIR = 0;
uint32_t totalBeats = 0;        // Detected pulses since this sketch started.
uint32_t sampleTimeMs = 0;      // Sample clock, independent of FIFO arrival time.
uint32_t lastSampleAtMs = 0;
uint32_t lastReportAtMs = 0;
uint32_t lastRetryAtMs = 0;
uint16_t warmupSamples = 0;
float baseline = 0.0f;
float filteredPulse = 0.0f;
float pulseEnvelope = 0.0f;
bool baselineReady = false;
bool beatArmed = false;
bool havePreviousBeat = false;
uint32_t lastBeatAtMs = 0;
uint16_t beatIntervals[AVERAGE_INTERVALS] = {};
uint8_t intervalCount = 0;
uint8_t intervalIndex = 0;
float bpm = 0.0f;

// Same register-address + data transaction as IMU.ino, with ACK checking.

void resetBPM()
{
  intervalCount = 0;
  intervalIndex = 0;
  havePreviousBeat = false;
  bpm = 0.0f;
}

void resetBeatDetector()
{
  warmupSamples = 0;
  baseline = 0.0f;
  filteredPulse = 0.0f;
  pulseEnvelope = 0.0f;
  baselineReady = false;
  beatArmed = false;
  signalState = NO_FINGER;
  resetBPM();
  // Preserve totalBeats: it is a session count, not a finger-contact count.
} 

bool clearFIFO()
{
  return writeRegister(HRS_ADDR, FIFO_WR_PTR, 0x00) &&
         writeRegister(HRS_ADDR, OVF_COUNTER, 0x00) &&
         writeRegister(HRS_ADDR, FIFO_RD_PTR, 0x00);
}

bool initializeHeartRateSensor()
{
  uint8_t value = 0;
  if (!readRegister8(HRS_ADDR, PART_ID, value) || value != 0x15) return false;
  if (!writeRegister(HRS_ADDR, MODE_CONFIG, 0x40)) return false;  // Software reset.

  const uint32_t startedAt = millis();
  do {
    if (!readRegister8(HRS_ADDR, MODE_CONFIG, value)) return false;
    if ((value & 0x40) == 0) break;
    delay(1);
  } while ((uint32_t)(millis() - startedAt) < 1000);
  if (value & 0x40) return false;

  // Configure while conversions are stopped. Polling does not need an INT wire.
  if (!writeRegister(HRS_ADDR,MODE_CONFIG, 0x80) ||
      !writeRegister(HRS_ADDR,INT_ENABLE_1, 0x00) ||
      !writeRegister(HRS_ADDR,INT_ENABLE_2, 0x00) ||
      !writeRegister(HRS_ADDR,FIFO_CONFIG, 0x40) ||  // Average 4; FIFO rollover disabled.
      !writeRegister(HRS_ADDR,SPO2_CONFIG, 0x2F) || // 4096 nA, 400 Hz, 411 us / 18 bits.
      !writeRegister(HRS_ADDR,LED_RED_PA, LED_CURRENT) ||
      !writeRegister(HRS_ADDR,LED_IR_PA, LED_CURRENT) ||
      !clearFIFO() ||
      !writeRegister(HRS_ADDR,MODE_CONFIG, 0x03)) return false;

  // Mode 0x03 supplies red + IR samples. Only IR is used here; no SpO2 estimate.
  resetBeatDetector();
  lastSampleAtMs = millis();
  return true;
}

// Called once for EACH FIFO sample, in order, at an effective 100 Hz.
bool processIRSample(uint32_t ir)
{
  latestIR = ir;
  sampleTimeMs += SAMPLE_PERIOD_MS;
  if (ir < MIN_FINGER_IR || ir >= SATURATED_IR) {
    resetBeatDetector();
    signalState = ir >= SATURATED_IR ? SATURATED : NO_FINGER;
    return false;
  }

  if (!baselineReady) {
    baseline = (float)ir;
    baselineReady = true;
  }
  // Remove the slowly varying DC level, then smooth high-frequency noise.
  baseline += 0.02f * ((float)ir - baseline);
  const float ac = (float)ir - baseline;
  filteredPulse += 0.20f * (ac - filteredPulse);
  const float magnitude = filteredPulse < 0.0f ? -filteredPulse : filteredPulse;
  pulseEnvelope += 0.02f * (magnitude - pulseEnvelope);
  float threshold = 0.8f * pulseEnvelope;
  if (threshold < MIN_PULSE_AMPLITUDE) threshold = MIN_PULSE_AMPLITUDE;

  if (warmupSamples < WARMUP_SAMPLES) {
    ++warmupSamples;
    signalState = ACQUIRING;
    return false;
  }
  if (havePreviousBeat &&
      (uint32_t)(sampleTimeMs - lastBeatAtMs) > MAX_BEAT_INTERVAL_MS) {
    resetBPM();  // A stale BPM must not remain on screen if pulsation stops.
  }

  // Hysteresis: require a negative excursion before another rising pulse.
  if (filteredPulse < -threshold) beatArmed = true;
  if (!beatArmed || filteredPulse <= threshold) return false;
  beatArmed = false;

  const uint32_t interval = sampleTimeMs - lastBeatAtMs;
  if (havePreviousBeat && interval < MIN_BEAT_INTERVAL_MS) return false;

  ++totalBeats;
  if (havePreviousBeat) {
    beatIntervals[intervalIndex] = (uint16_t)interval;
    intervalIndex = (intervalIndex + 1) % AVERAGE_INTERVALS;
    if (intervalCount < AVERAGE_INTERVALS) ++intervalCount;

    uint32_t intervalSum = 0;
    for (uint8_t i = 0; i < intervalCount; ++i) intervalSum += beatIntervals[i];
    // Wait for two complete intervals; don't average unfilled buffer entries.
    if (intervalCount >= 2) {
      bpm = 60000.0f * intervalCount / intervalSum;
      signalState = TRACKING;
    }
  }
  lastBeatAtMs = sampleTimeMs;
  havePreviousBeat = true;
  return true;
}

bool readHeartRateSamples()
{
  uint8_t pointers[3];
  if (!readRegisters(HRS_ADDR,FIFO_WR_PTR, pointers, sizeof(pointers))) return false;
  if (pointers[1] & 0x1F) {
    // Lost samples break the time base. Stop, empty FIFO, and reacquire.
    resetBeatDetector();
    Serial.println(F("FIFO overflow: reacquiring pulse."));
    lastSampleAtMs = millis();
    return writeRegister(HRS_ADDR,MODE_CONFIG, 0x80) && clearFIFO() &&
           writeRegister(HRS_ADDR,MODE_CONFIG, 0x03);
  }

  const uint8_t available = (pointers[0] - pointers[2]) & 0x1F;
  for (uint8_t i = 0; i < available; ++i) {
    uint8_t data[6];
    if (!readRegisters(HRS_ADDR,FIFO_DATA, data, sizeof(data))) return false;
    // MAX30102: RED first, IR second; each is 3 bytes, MSB first, 18 valid bits.
    // IMU.ino's two-byte little-endian conversion cannot be reused for this FIFO.
    const uint32_t ir = (((uint32_t)data[3] << 16) |
                         ((uint32_t)data[4] << 8) | data[5]) & 0x3FFFF;
    processIRSample(ir);
    lastSampleAtMs = millis();
  }
  return true;
}

void printHeartRate()
{
  Serial.print(F("Beats: "));
  Serial.print(totalBeats);
  Serial.print(F(" | BPM: "));
  if (bpm > 0.0f) Serial.print(bpm, 1);
  else Serial.print(F("--"));
  Serial.print(F(" | IR: "));
  Serial.print(latestIR);
  if (signalState == NO_FINGER) Serial.print(F(" | Place finger on sensor"));
  else if (signalState == SATURATED) Serial.print(F(" | Signal saturated; reduce LED_CURRENT"));
  else if (bpm == 0.0f) Serial.print(F(" | Acquiring pulse; hold still"));
  Serial.println();
}

void setup()
{
  Wire.begin();
  Wire.setClock(400000);
  Serial.begin(115200);
  delay(1000);  // No blocking wait for Serial: the sketch also runs on battery.
  Serial.println(F("MAX30102 heart rate - hold a fingertip still on the sensor."));
  sensorReady = initializeHeartRateSensor();
  lastRetryAtMs = millis();
  if (!sensorReady) Serial.println(F("MAX30102 initialization failed. Check I2C address 0x57 and power/wiring."));
  if (!BLE.begin()) { //must start BLE module
    Serial.println("starting Bluetooth® Low Energy module failed!");
    while (1)
      ;
  }
  // set advertised local name and service UUID:
  BLE.setLocalName("Pulse"); //sets name for BLE in discovery
  BLE.setAdvertisedService(telemetryService); //sets advertised service to telemetry with UUID
  telemetryService.addCharacteristic(telemetryCharacteristic);// places characteristic inside the service
  BLE.addService(telemetryService); //regusters that connected
  // set the initial value for the characteristic:
  BLE.advertise();
  Serial.println("BLE Telemetrty Peripheral");
}

void loop()
{
  BLEDevice central = BLE.central();

  const uint32_t now = millis();
  if (!sensorReady) {
    if ((uint32_t)(now - lastRetryAtMs) >= 2000) {
      lastRetryAtMs = now;
      sensorReady = initializeHeartRateSensor();
      if (!sensorReady) Serial.println(F("MAX30102 not ready. Retrying..."));
    }
    delay(1);
    return;
  }

  if (!readHeartRateSamples()) {
    sensorReady = false;
    resetBeatDetector();
    lastRetryAtMs = now;
    Serial.println(F("MAX30102 I2C read failed. Reconnecting..."));
    return;
  }
  if ((uint32_t)(millis() - lastSampleAtMs) > SENSOR_TIMEOUT_MS) {
    sensorReady = false;
    resetBeatDetector();
    lastRetryAtMs = now;
    Serial.println(F("MAX30102 sample stream stopped. Restarting..."));
    return;
  }
if ((uint32_t)(now - lastReportAtMs) >= 1000) {
  lastReportAtMs = now;
  printHeartRate();

  if (BLE.connected() && telemetryCharacteristic.subscribed()) {
    char message[20];

    if (bpm > 0.0f) {
      snprintf(message, sizeof(message),
               "{\"hr\":%u}\n", (unsigned int)(bpm + 0.5f));
    } else {
      snprintf(message, sizeof(message), "{\"hr\":null}\n");
    }

    telemetryCharacteristic.writeValue(
      (const uint8_t*)message,
      strlen(message)
    );
  }
}
  delay(1);  // Drain FIFO frequently; a 500 ms delay would lose optical samples.

}

uint8_t readHR()
{
  if (bpm <= 0.0f)
    return 0;

  if (bpm >= 255.0f)
    return 255;

  return (uint8_t)(bpm + 0.5f);
}
