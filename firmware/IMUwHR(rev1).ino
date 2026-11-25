#include "IMU.h"
#include "HR.h"
#include "Telemetry.h"

void setup() {
  
  
  Wire.begin();
  Serial.begin(115200);
  delay(2000);
  initializePedometer();
  if (!BLE.begin()) { //must start BLE module
    Serial.println("starting Bluetooth® Low Energy module failed!");
    while (1)
      ;
  }

  sensorReady = initializeHeartRateSensor();
  lastRetryAtMs = millis();
  if (!sensorReady) Serial.println(F("MAX30102 initialization failed. Check I2C address 0x57 and power/wiring."));
  // set advertised local name and service UUID:
  BLE.setLocalName("Pulse"); //sets name for BLE in discovery
  BLE.setAdvertisedService(telemetryService); //sets advertised service to telemetry with UUID
  telemetryService.addCharacteristic(telemetryCharacteristic);// places characteristic inside the service
  BLE.addService(telemetryService); //regusters that connected
  // set the initial value for the characteristic:
  BLE.advertise();
  Serial.println("BLE Telemetrty Peripheral");
}


void loop() {
  BLE.poll();
  updateHeartRate();

  const uint32_t now = millis();

  if ((uint32_t)(now - lastReportAtMs) >= 1000) {
    lastReportAtMs = now;
    printHeartRate();

    if (BLE.connected() && telemetryCharacteristic.subscribed()) {
      char message[20];

      // Send steps.
      snprintf(message, sizeof(message),
               "{\"steps\":%u}\n", (unsigned int)readStepCount());

      telemetryCharacteristic.writeValue(
        (const uint8_t*)message, strlen(message)
      );

      // Send processed heart rate.
      const uint8_t hr = readHR();

      if (hr > 0) {
        snprintf(message, sizeof(message),
                 "{\"hr\":%u}\n", (unsigned int)hr);
      } else {
        snprintf(message, sizeof(message), "{\"hr\":null}\n");
      }

      telemetryCharacteristic.writeValue(
        (const uint8_t*)message, strlen(message)
      );
    }
  }

  delay(1);
}