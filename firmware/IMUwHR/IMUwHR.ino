#if defined(ARDUINO_ARCH_MBED)
#include "mbed.h"
#endif

#include "IMU.h"
#include "HR.h"
#include "Telemetry.h"
#include "Battery.h"

// Nano 33 BLE: Arduino pin A3 is the board pin connected to MCU P0.29.
// Wire the pushbutton between this pin and GND.
const uint8_t BUTTON_PIN = A3;

const uint32_t BUTTON_DEBOUNCE_MS = 35;
const uint32_t LONG_PRESS_MS = 3000;

int buttonRawState = HIGH;
int buttonStableState = HIGH;
uint32_t buttonRawChangedAt = 0;
uint32_t buttonPressedAt = 0;
bool longPressDetected = false;

volatile bool buttonWakeRequested = false;
bool bleReady = false;
bool bleInitialized = false;
bool telemetryCharacteristicAdded = false;

void wakeButtonISR() {
  buttonWakeRequested = true;
}

void initializeButtonState() {
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  buttonRawState = digitalRead(BUTTON_PIN);
  buttonStableState = buttonRawState;
  buttonRawChangedAt = millis();
  buttonPressedAt = buttonStableState == LOW ? millis() : 0;
  longPressDetected = false;
}

void resetButtonStateAfterWake() {
  buttonRawState = HIGH;
  buttonStableState = HIGH;
  buttonRawChangedAt = millis();
  buttonPressedAt = 0;
  longPressDetected = false;
}

bool startBLE() {
  if (!bleInitialized) {
    if (!BLE.begin()) {
      Serial.println(F("starting Bluetooth Low Energy module failed"));
      return false;
    }

    BLE.setLocalName("Pulse");
    BLE.setAdvertisedService(telemetryService);

    telemetryService.addCharacteristic(telemetryCharacteristic);
    BLE.addService(telemetryService);

    bleInitialized = true;
  }

  // Runs on initial startup AND after waking.
  return BLE.advertise();
}

void stopBLE() {
  if (!bleReady) return;

  if (BLE.connected()) BLE.disconnect();
  BLE.stopAdvertise();
  //BLE.end();
  bleReady = false;
}

void mcuDeepSleep() {
#if defined(ARDUINO_ARCH_MBED)
  // On the Nano 33 BLE this enters Mbed's deep-sleep HAL and returns when
  // the wake pin interrupt fires.
  hal_deepsleep();
#else
  // Fallback for non-Mbed boards. Replace this with that board's deep-sleep
  // API if the sketch is moved to another architecture.
  delay(10);
#endif
}

void waitForButtonRelease() {
  uint32_t releasedAt = millis();

  while ((uint32_t)(millis() - releasedAt) < BUTTON_DEBOUNCE_MS) {
    if (digitalRead(BUTTON_PIN) == LOW) releasedAt = millis();
    delay(1);
  }
}

void wakeSensorsAndBLE() {
  Wire.begin();

  initializePedometer();

  sensorReady = initializeHeartRateSensor();
  lastRetryAtMs = millis();
  if (!sensorReady) {
    Serial.println(F("MAX30102 did not restart after wake-up."));
  }

  bleReady = startBLE();
  if (!bleReady) {
    Serial.println(F("BLE did not restart after wake-up."));
  }
}

void enterSleepMode() {
  Serial.println(F("Entering low-power mode. Press the button to wake."));
  Serial.flush();

  enterHeartRateLowPower();
  Serial.println("HR stopped");
  enterIMULowPower();
  Serial.println("IMU stopped");
  stopBLE();
  Serial.println("BLE stopped");
  Serial.flush();

  buttonWakeRequested = false;

  // Deep sleep is interrupt-driven. The pin is checked after each wake so
  // unrelated interrupts do not leave sleep mode permanently.
  uint32_t lastDebugAt = millis();
  while (!buttonWakeRequested && digitalRead(BUTTON_PIN) == HIGH) {
    if ((uint32_t)(millis() - lastDebugAt) >= 500) {
      lastDebugAt = millis();

      Serial.print("Waiting | button: ");
      Serial.print(digitalRead(BUTTON_PIN));
      Serial.print(" | flag: ");
      Serial.println(buttonWakeRequested);
    }
    mcuDeepSleep();
  }
  Serial.println("Wake detected");
  Serial.println("Button released");


  // The wake press must be released before the system resumes. This prevents
  // the wake press from being interpreted as a short press/reset.
  waitForButtonRelease();
  Serial.println("Restart complete");
  wakeSensorsAndBLE();
  resetButtonStateAfterWake();
  Serial.println(F("Awake."));
}

void handleButton() {
  const uint32_t now = millis();
  const int rawState = digitalRead(BUTTON_PIN);

  if (rawState != buttonRawState) {
    buttonRawState = rawState;
    buttonRawChangedAt = now;
  }

  // Debounce the raw input before accepting a new stable state.
  if ((uint32_t)(now - buttonRawChangedAt) < BUTTON_DEBOUNCE_MS) return;
  if (buttonStableState != buttonRawState) {
    buttonStableState = buttonRawState;

    if (buttonStableState == LOW) {
      buttonPressedAt = now;
      longPressDetected = false;
    } else {
      if (longPressDetected) {
        enterSleepMode();
      } else {
        resetStepCount();
        Serial.println(F("Button tap: step count reset."));
      }
      return;
    }
  }

  // A long press is recognized at three seconds. Sleep is entered on release
  // so the same held button cannot immediately wake the MCU.
  if (buttonStableState == LOW && !longPressDetected && (uint32_t)(now - buttonPressedAt) >= LONG_PRESS_MS) {
    longPressDetected = true;
    Serial.println(F("Three-second press detected; release to sleep."));
  }
}

void setup() {
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  Wire.begin();
  Serial.begin(115200);
  delay(2000);
  initializeBattery();
  initializeButtonState();
  attachInterrupt(digitalPinToInterrupt(BUTTON_PIN),
                  wakeButtonISR, FALLING);
  initializePedometer();

  sensorReady = initializeHeartRateSensor();
  lastRetryAtMs = millis();
  if (!sensorReady) {
    Serial.println(F("MAX30102 initialization failed. Check I2C address 0x57 and power/wiring."));
  }

  bleReady = startBLE();
  if (!bleReady) {
    while (1) delay(1000);
  }

  Serial.println(F("BLE Telemetry Peripheral"));
}


void loop() {
  handleButton();

  if (bleReady) BLE.poll();
  updateHeartRate();

  const uint32_t now = millis();

  if ((uint32_t)(now - lastReportAtMs) >= 1000) {
    lastReportAtMs = now;
    printHeartRate();

    if (bleReady && BLE.connected() && telemetryCharacteristic.subscribed()) {
      char message[20];

      // Send steps.
      snprintf(message, sizeof(message),
               "{\"steps\":%u}\n", (unsigned int)readStepCount());

      telemetryCharacteristic.writeValue(
        (const uint8_t*)message, strlen(message));

      // Send processed heart rate.
      const uint8_t hr = readHR();

      if (hr > 0) {
        snprintf(message, sizeof(message),
                 "{\"hr\":%u}\n", (unsigned int)hr);
      } else {
        snprintf(message, sizeof(message), "{\"hr\":null}\n");
      }

      telemetryCharacteristic.writeValue(
        (const uint8_t*)message, strlen(message));

        uint8_t batteryPercent = readBatteryPercentage(batteryVoltage);
        snprintf(message,sizeof(message), 
                "{\"battery\":%u}\n", (unsigned int) batteryPercent);
                telemetryCharacteristic.writeValue(
          (const uint8_t*)message, strlen(message));
    }
  }

  delay(1);
}
