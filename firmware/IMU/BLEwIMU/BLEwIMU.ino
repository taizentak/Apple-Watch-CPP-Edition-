#include "IMU.h"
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
  BLEDevice central = BLE.central();

  if (central) {
    Serial.print("Connected to central: ");
    Serial.println(central.address());
    while (central.connected()) {
      char message[20];
      snprintf(message, sizeof(message), "{\"steps\":%u}\n", (unsigned int)readStepCount()); // size so far represents 12-16 bytes, (16 max number of steps)
      telemetryCharacteristic.writeValue((const uint8_t *)message, strlen(message));
      delay(1000);
    }
    // when the central disconnects, print it out:
    Serial.print(F("Disconnected from central: "));
    Serial.println(central.address());
  }
}
