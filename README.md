# Apple Watch CPP Edition

A Bluetooth-enabled wearable prototype that measures heart rate and walking activity, then transmits the collected data wirelessly to an external device.

## Project Overview

The Apple Watch CPP Edition is a low-cost wearable health-monitoring prototype developed by Group 9 for ECE 3301. The system uses motion and optical sensors to collect activity data and a PIC-BLE development board to process and transmit the information through Bluetooth.

The project is designed to demonstrate sensor integration, embedded firmware development, Bluetooth communication, and real-time data visualization.

> This project is for educational purposes only. It is not intended to replace medical equipment or provide medical advice.

## Features

- Detects walking motion and counts steps
- Measures heart rate using an optical PPG sensor
- Processes sensor data using the PIC-BLE board
- Transmits data wirelessly through Bluetooth
- Displays collected data through a dashboard or application
- Tests system performance during normal walking conditions

## Hardware

- PIC-BLE development board
  - PIC16LF18456 microcontroller
  - RN4870 Bluetooth module
  - 3.3 V voltage conversion
  - UART communication
- Adafruit LSM6DSOX IMU sensor
  - Used for motion detection and step counting
  - Communicates through I2C or SPI
- MAX30102 heart-rate sensor
  - Used for optical pulse detection
  - Communicates through I2C
- Battery or external power source
- Connecting wires and supporting components

## Software

- Embedded C
- MPLAB X IDE
- MPLAB XC8 compiler
- Bluetooth UART communication
- Dashboard or application software
- Git and GitHub for version control

## System Architecture

```text
LSM6DSOX IMU ──────┐
                   │
                   ▼
MAX30102 Sensor ──► PIC-BLE ──► RN4870 Bluetooth ──► Dashboard/Application
                   │
                   ▼
              Data Processing
