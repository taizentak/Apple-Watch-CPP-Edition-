#ifndef TELEMETRY_H
#define TELEMETRY_H

#include <ArduinoBLE.h>  // BLE header

BLEService telemetryService("6e400001-b5a3-f393-e0a9-e50e24dcca9e");  // Bluetooth® Low Energy Telemetry Service, dashboard searches for this UUID
// Bluetooth® Low Energy LED Switch Characteristic - custom 128-bit UUID, read and writable by central
BLECharacteristic telemetryCharacteristic("6e400003-b5a3-f393-e0a9-e50e24dcca9e", BLERead | BLENotify, 64);  //creastes measurement channel for service, which will read current values and then subscribe to futrue changes (max characteristic of 20 bytes)

#endif