#ifndef IMU_H
#define IMU_H

#include "I2CCommunication.h"        // I2C header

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

const uint8_t EMB_FUNC_SRC = 0x64;
const uint8_t MASK_PEDO_RST_STEP = 0x80;

void initializePedometer() {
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

uint16_t readStepCount() {
  uint16_t totalSteps = 0;
  // Enter embedded-functions bank
  readWrite8(EN_SECONDARY, MASK_EN_SECONDARY, MASK_EN_SECONDARY);
  // Read low and high bytes of the step counter
  readRegister(STEP_COUNTER_L, totalSteps, 2);
  // Return to main bank BEFORE returning from the function
  readWrite8(EN_SECONDARY, 0x00, MASK_EN_SECONDARY);
  return totalSteps;
}

void resetStepCount()
{
  // Enter embedded-functions bank.
  readWrite8(IMU_ADDR, EN_SECONDARY,
             MASK_EN_SECONDARY, MASK_EN_SECONDARY);

  // Request step-counter reset.
  readWrite8(IMU_ADDR, EMB_FUNC_SRC,
             MASK_PEDO_RST_STEP, MASK_PEDO_RST_STEP);

  // Return to main bank.
  readWrite8(IMU_ADDR, EN_SECONDARY,
             0x00, MASK_EN_SECONDARY);
}

#endif