
#include <Wire.h>

const uint8_t IMU_ADDR = 0x6A;

// Main bank registers
const uint8_t EN_SECONDARY = 0x01;
const uint8_t INT_EN = 0x5E;
const uint8_t ACCL_SPEED = 0x10;

// Embedded-functions bank registers
const uint8_t PAGE_RW = 0x17;
const uint8_t PAGE_SEL = 0x02;
const uint8_t PAGE_ADDR = 0x08;
const uint8_t PAGE_VALUE = 0x09;

const uint8_t EN_PEDOMETER = 0x04;
const uint8_t EN_FALSE_POSITIVE = 0x05;
const uint8_t STEP_DET_INIT = 0x66;
const uint8_t INT_STEP_DET = 0x0A;

const uint8_t STEP_COUNTER_L = 0x62;
const uint8_t STEP_COUNTER_H = 0x63;

// Bit masks
const uint8_t MASK_EN_SECONDARY = 0x80;
const uint8_t MASK_PAGE_WRITE = 0x40;
const uint8_t MASK_EN_PEDOMETER = 0x08;
const uint8_t MASK_FALSE_POSITIVE = 0x10;
const uint8_t MASK_STEP_DET_INIT = 0x08;
const uint8_t MASK_INT_EN = 0x02;
const uint8_t MASK_INT_STEP_DET = 0x08;
const uint8_t MASK_ACCL_SPEED = 0xF0;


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


//read to values
// change bit values

void readWrite8(uint8_t reg, uint16_t value, uint8_t mask) //value = desired bits and mask is where it changes
{  
  uint16_t regValue = 0;
  uint8_t updatedRegValue;
  readRegister(reg, regValue, 1);
  updatedRegValue = (regValue &~ mask) | (value & mask);
  writeRegister(reg, updatedRegValue);
}

void initializePedometer()
{
  // Switch to embedded-functions bank
  writeRegister(EN_SECONDARY, 0x80);
  // Enable advanced register write operation
  writeRegister(PAGE_RW, 0x40);
  // Select advanced features page 1
  writeRegister(PAGE_SEL, 0x11);
  // Select PEDO_CMD_REG (0x83)
  writeRegister(PAGE_ADDR, 0x83);
  // Enable false-positive rejection
  writeRegister(PAGE_VALUE, 0x04);
  // Return to page 0
  writeRegister(PAGE_SEL, 0x01);
  // Disable advanced register write operation
  writeRegister(PAGE_RW, 0x00);
  // Enable pedometer
  writeRegister(EN_PEDOMETER, 0x08);
  // Enable MLC for false-positive rejection
  writeRegister(EN_FALSE_POSITIVE, 0x10);
  // Route step detection to INT1
  writeRegister(INT_STEP_DET, 0x08);
  // Return to main bank
  writeRegister(EN_SECONDARY, 0x00);
  // Enable embedded-function interrupts on INT1
  writeRegister(INT_EN, 0x02);
  // Set accelerometer to 26 Hz, +/-4g
  writeRegister(ACCL_SPEED, 0x28);
}

uint16_t readStepCount()
{
  uint16_t totalSteps = 0;
  // Enter embedded-functions bank
  readWrite8(EN_SECONDARY, MASK_EN_SECONDARY, MASK_EN_SECONDARY);
  // Read low and high bytes of the step counter
  readRegister(STEP_COUNTER_L, totalSteps, 2);
  // Return to main bank BEFORE returning from the function
  readWrite8(EN_SECONDARY, 0x00, MASK_EN_SECONDARY);
  return totalSteps;
}

void setup() {
  Wire.begin();
  Serial.begin(115200);
  delay(2000);
  initializePedometer();
}

void loop() {
  Serial.print("Total Steps: ");
  Serial.println(readStepCount());
  delay(500);
}

