
#include <Wire.h>

const uint8_t IMU_ADDR = 0x6A;

void writeRegister(uint8_t reg, uint8_t value)
{
  Wire.beginTransmission(IMU_ADDR);
  Wire.write(reg);
  Wire.write(value);
  Wire.endTransmission();
}

void readRegister(uint8_t reg, uint16_t &value, uint8_t size)
{
  Wire.beginTransmission(IMU_ADDR);
  Wire.write(reg);
  Wire.endTransmission(false);

  Wire.requestFrom(IMU_ADDR, size);
  if(size==1 && Wire.available())
  {
    value = Wire.read();
  }
  else if(size==2 && Wire.available() >=2 )
  {
    uint8_t LSB = Wire.read();
    uint8_t MSB = Wire.read();
    value = ((uint16_t)MSB << 8) | LSB;
  }
}


void setup() {
  Serial.begin(115200);
  delay(2000);

  Wire.begin();

}

void loop() {

  delay(500);
}

