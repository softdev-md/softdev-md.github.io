// The devices by the type of the part in the catalog.
import * as basic from './basic.js';
import { Board } from './board.js';
import * as displays from './displays.js';
import * as espressif from './esp32-board.js';
import { InfraredReceiver, InfraredRemote } from './infrared.js';
import * as logic from './logic.js';
import * as motors from './motors.js';
import * as sensors from './sensors.js';
import { WebServer } from './server.js';
import * as spi from './spi.js';
import * as steppers from './steppers.js';

/** The processors whose emulators have to be loaded before these parts are made. */
export const emulatorsOf = parts => parts.filter(part => part.firmware).flatMap(part => ({ 'esp32-devkit': 'esp32', 'esp32-s3-devkit': 'esp32s3' })[part.type] ?? []);

/** A breadboard is only a way between the pins: its strips are nets already. */
class Breadboard {}

export const devices = {
    breadboard: Breadboard, 'breadboard-full': Breadboard,
    'arduino-uno': Board, 'arduino-nano': Board, 'esp32-devkit': espressif.Esp32DevKit, 'esp32-s3-devkit': espressif.Esp32S3DevKit, battery: motors.Battery, l298n: motors.MotorDriver,
    resistor: basic.Resistor, potentiometer: basic.Potentiometer, button: basic.Button, 'slide-switch': basic.SlideSwitch, joystick: basic.Joystick,
    led: basic.Led, 'rgb-led': basic.RgbLed, 'seven-segment': basic.SevenSegment, buzzer: basic.Buzzer, neopixel: displays.NeoPixel, oled: displays.Oled, lcd1602: displays.Lcd, ili9341: spi.ColorScreen, 'sd-card': spi.MemoryCard, 'web-server': WebServer,
    'hc-sr04': sensors.Rangefinder, pir: sensors.MotionSensor, dht22: sensors.ClimateSensor, photoresistor: basic.Photoresistor, thermistor: basic.Thermistor, 'line-sensor': sensors.LineSensor, mpu6050: sensors.MotionTracker,
    servo: motors.Servo, gripper: motors.Gripper, 'dc-motor': motors.Motor, 'encoder-motor': motors.EncoderMotor, a4988: steppers.StepperDriver, nema17: steppers.BipolarStepper, '28byj-48': steppers.GearedStepper,
    relay: logic.Relay, keypad: logic.Keypad, '74hc595': logic.ShiftRegister, 'ir-receiver': InfraredReceiver, 'ir-remote': InfraredRemote,
};
