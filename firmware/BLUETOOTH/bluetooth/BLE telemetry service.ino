
#include <ArduinoBLE.h>

BLEService telemetryService("6e400001-b5a3-f393-e0a9-e50e24dcca9e"); // Bluetooth® Low Energy Telemetry Service

// Bluetooth® Low Energy LED Switch Characteristic - custom 128-bit UUID, read and writable by central
BLECharacteristic telemetryCharacteristic("6e400003-b5a3-f393-e0a9-e50e24dcca9e", BLERead | BLENotify, 20);

  const int ledPin = LED_BUILTIN; // pin to use for the LED
  uint16_t stepsValue = 0;

void setup() {
  Serial.begin(9600);
  while (!Serial);

  // begin initialization
  if (!BLE.begin()) {
    Serial.println("starting Bluetooth® Low Energy module failed!");

    while (1);
  }

  // set advertised local name and service UUID:
  BLE.setLocalName("Pulse");
  BLE.setAdvertisedService(telemetryService);

  // add the characteristic to the service
  telemetryService.addCharacteristic(telemetryCharacteristic);

  // add service
  BLE.addService(telemetryService);

  // set the initial value for the characteristic:
  

  BLE.advertise();

  Serial.println("BLE Telemetrty Peripheral");
}

void loop() {
  // listen for Bluetooth® Low Energy peripherals to connect:
  BLEDevice central = BLE.central();

  // if a central is connected to peripheral:
  if (central) {
    Serial.print("Connected to central: ");

    Serial.println(central.address());


    while (central.connected()) {
      ++stepsValue;
      char message[20];
      snprintf(message, sizeof(message), "{\"steps\":%u}\n", (unsigned int)stepsValue);
      telemetryCharacteristic.writeValue((const uint8_t*)message,strlen(message));
      delay(1000);
    }

    // when the central disconnects, print it out:
    Serial.print(F("Disconnected from central: "));
    Serial.println(central.address());
  }
}
