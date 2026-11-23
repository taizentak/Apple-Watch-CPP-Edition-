# MAX30102 heart-rate sensor

Open **Heart_Rate_Sensor.ino** in Arduino IDE. It is a standalone sketch for reading the MAX30102 through `Wire` and printing the detected beat count and calculated BPM to Serial Monitor. It uses the same register-address / repeated-START I2C pattern as `firmware/IMU/IMU/IMU.ino`, with checks for failed transactions. No MAX3010x sensor library is required.

## First run

1. Keep the breakout on the XIAO's I2C bus: **D4 / SDA**, **D5 / SCL**, and a common **GND**. Use the breakout's specified supply voltage and 3.3 V-compatible I2C signals.
2. Select **Seeed XIAO nRF52840** from **Seeed nRF52 Boards**, select its USB port, and upload this sketch. The conditional TinyUSB include uses the USB Serial library supplied by that core.
3. Open Serial Monitor at **115200 baud**.
4. Place a fingertip over the optical sensor with light, steady pressure. Keep it still for roughly **5–10 seconds** while the filters settle and several pulses are measured.

Example output once a pulse has been acquired (illustrative values):

```text
Beats: 12 | BPM: 72.1 | IR: 58342
```

The beat count is the number of pulses detected **after the initial warmup**, since this sketch started. It remains accumulated when a finger is removed, and resets when the microcontroller restarts. It is not a daily total or an estimate of beats that occurred while the sensor was not acquiring a signal.

`BPM: --` means no current rate is available. The accompanying message distinguishes missing contact, acquisition, and ADC saturation. Read/initialization errors, FIFO overflow, and stopped sampling are reported separately, with automatic recovery attempts. The Serial Monitor does not need to stay open for the sketch to operate.

## How it works

- `writeRegister()`, `readRegisters()`, and `readRegister()` implement direct I2C communication with address **0x57**.
- `initializeHeartRateSensor()` checks the part ID, resets the device, clears the FIFO, and configures acquisition.
- The MAX30102 runs red + IR acquisition at **400 conversions/s** with four-sample averaging, yielding **100 FIFO samples/s**. This mode is used to acquire IR; the sketch does not calculate oxygen saturation.
- `readHeartRateSamples()` drains buffered samples and extracts the IR channel as an **18-bit, MSB-first** number. This differs from the IMU's two-byte little-endian counter.
- `processIRSample()` removes the background light level, smooths the pulsating component, and uses an adaptive threshold with hysteresis and a refractory interval to detect individual pulses.
- BPM is **60,000 divided by the average beat interval in milliseconds**, using up to four intervals. Two complete intervals are required before displaying a rate.
- Timing advances once per optical sample, so draining several FIFO samples at once does not compress their beat intervals into one `millis()` timestamp. A two-second warmup suppresses initial transients. Finger removal, saturation, and lost samples invalidate the rate until a new signal is acquired.
- `loop()` services the FIFO frequently and reports once per second. A 500 ms delay like the IMU's print loop would overflow the optical FIFO at this acquisition rate.

## Tuning

`MIN_FINGER_IR = 10000` and `MIN_PULSE_AMPLITUDE = 15` are starting thresholds, not universal sensor calibration. If contact is not recognized, inspect the printed IR values and adjust the contact threshold for your breakout and mounting. If the ADC saturates, reduce `LED_CURRENT`. Motion and changing contact pressure can still cause false or missed detections; begin with a stationary fingertip before trying a wrist enclosure.

The interval filter accepts roughly **30–200 BPM**. These are algorithm limits for this initial prototype, not clinical categories. Adjusting the sample-rate registers also requires updating the sample period and filter settings.

## Validation

The production `.ino` is compiled directly into the host test executable, using a fake `Wire` device and Serial output. Fifteen tests cover known pulse trains (45, 60, 72, 90, 120, and 180 BPM), initialization failure, FIFO decoding and batching, contact loss, saturation, stale data, overflow, timestamp rollover, and Serial output.

From this folder in a **Visual Studio Developer PowerShell**:

```powershell
cl /nologo /std:c++17 /EHsc /W4 /WX /Itests tests/test_heart_rate.cpp /Fe:"$env:TEMP\pulse_heart_rate_tests.exe" /Fo:"$env:TEMP\pulse_heart_rate_tests.obj"
& "$env:TEMP\pulse_heart_rate_tests.exe"
```

All 15 host tests passed. An Arduino CLI compatibility build also passed for **Arduino Uno / arduino:avr 1.8.8** (8,372 bytes flash, 478 bytes static RAM). Only the AVR core was installed on the development computer, so a **XIAO-specific build and a physical MAX30102 test remain to be performed**. These software checks do not establish measurement accuracy on a person.

Reference: [MAX30102 data sheet](https://www.analog.com/media/en/technical-documentation/data-sheets/MAX30102.pdf).
