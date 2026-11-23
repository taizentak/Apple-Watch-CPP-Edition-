#ifndef I2C_COMMUNICATION_H
#define I2C_COMMUNICATION_H

#include <Wire.h>

const uint8_t IMU_ADDR = 0x6A;
const uint8_t HRS_ADDR = 0x57;

bool writeRegister(uint8_t deviceAddr, uint8_t reg, uint8_t value) {
    Wire.beginTransmission(deviceAddr);
    Wire.write(reg);
    Wire.write(value);
    return Wire.endTransmission() == 0;
}

void readRegister(uint8_t deviceAddr, uint8_t reg, uint16_t& value, uint8_t size) {
    Wire.beginTransmission(deviceAddr);
    Wire.write(reg);
    Wire.endTransmission(false);

    Wire.requestFrom(deviceAddr, size);
    if (size == 1 && Wire.available()) {
        value = Wire.read();
    }
    else if (size == 2 && Wire.available() >= 2) {
        uint8_t LSB = Wire.read();
        uint8_t MSB = Wire.read();
        value = ((uint16_t)MSB << 8) | LSB;
    }
}

bool readRegisters(uint8_t deviceAddr, uint8_t reg,
    uint8_t* data, uint8_t size) {
    Wire.beginTransmission(deviceAddr);
    Wire.write(reg);
    if (Wire.endTransmission(false) != 0) {
        return false;
    }
    const uint8_t received = Wire.requestFrom(deviceAddr, size);
    if (received != size || Wire.available() < size) {
        while (Wire.available()) {
            Wire.read();
        }
        return false;
    }
    for (uint8_t i = 0; i < size; ++i) {
        data[i] = (uint8_t)Wire.read();
    }
    return true;
}

void readWrite8(uint8_t deviceAddr, uint8_t reg, uint16_t value, uint8_t mask)  //value = desired bits and mask is where it changes
{
    uint16_t regValue = 0;
    uint8_t updatedRegValue;
    readRegister(deviceAddr, reg, regValue, 1);
    updatedRegValue = (regValue & ~mask) | (value & mask);
    writeRegister(deviceAddr, reg, updatedRegValue);
}

bool readRegister8(uint8_t deviceAddr, uint8_t reg, uint8_t& value) {
    return readRegisters(deviceAddr, reg, &value, 1);
}

#endif
