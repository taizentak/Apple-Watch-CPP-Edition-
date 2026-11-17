#include <SPI.h>

#define CS_PIN D7

void setup() {
  pinMode(CS_PIN, OUTPUT);
  digitalWrite(CS_PIN, HIGH);
  SPI.begin();
  Serial.begin(115200);
}

void loop() {
  // SPI communication
  digitalWrite(CS_PIN, LOW);
  SPI.transfer(0x8F);  // 0x0F | 0x80 (read bit)
  byte received = SPI.transfer(0x00); // Clock out response
  digitalWrite(CS_PIN, HIGH);
  Serial.println(received); 
  delay(1000);
  
}