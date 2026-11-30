#include <Adafruit_TinyUSB.h>

#define VBAT_READ PIN_VBAT
#define HICHG_PIN PIN_CHARGING_CURRENT

float readBatteryVoltage() {
  pinMode(VBAT_ENABLE, OUTPUT);
  digitalWrite(VBAT_ENABLE, LOW);
  delay(2);

  analogReadResolution(12);
  analogReference(AR_INTERNAL_2_4);
  int raw = analogRead(VBAT_READ);

  pinMode(VBAT_ENABLE, INPUT);  //1000k and 510k resistor (voltage over 510k, read needs to go backwards to get the value)
float adcVoltage = (raw / 4095.0f) * 2.4f;
  float batteryVoltage = adcVoltage * ((1510.0) / 510.0);

  return batteryVoltage;
}

uint8_t readBatteryPercentage(float batteryVoltage) {
  float voltageMap[] = { 3.2, 3.4, 3.61, 3.7, 3.75, 3.8, 3.84, 3.87, 3.95, 4.02, 4.11, 4.15, 4.2 };
  uint8_t percentMap[] = { 0, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100 };
  const uint8_t numPoints = sizeof(voltageMap) / sizeof(voltageMap[0]);
  if (batteryVoltage < voltageMap[0]) {
    return percentMap[0];
  }
  if (batteryVoltage > voltageMap[numPoints - 1]) {
    return percentMap[numPoints - 1];
  } else {
    for (int i = 1; i < numPoints; ++i)
      if (batteryVoltage <= voltageMap[i] && batteryVoltage >= voltageMap[i - 1]) {
        float fraction = (batteryVoltage - voltageMap[i - 1]) / (voltageMap[i] - voltageMap[i - 1]);
        return (uint8_t)(0.5f + percentMap[i - 1] + fraction * (percentMap[i] - percentMap[i - 1]));
      }
  }
  return 0;
}

void setup() {
  pinMode(HICHG_PIN, OUTPUT);    // Or pin 22 on non-mbed Seeed nRF52 Boards
  digitalWrite(HICHG_PIN, LOW);  // Enables 100 mA charging
  Serial.begin(115200);
}


void loop() {
  // put your main code here, to run repeatedly.
  float voltageRead = readBatteryVoltage();
  uint8_t batteryPercent = readBatteryPercentage(voltageRead);
  Serial.print("Battery Voltage:");
  Serial.println(voltageRead);
  Serial.print("Battery %:");
  Serial.println(batteryPercent);
  delay(1000);
}
