// The devices by the type of the part in the catalog.
import * as basic from './basic.js';
import { Board } from './board.js';
import { BusAdapter, BusServo } from './bus-servo.js';
import * as chips from './chips.js';
import * as controls from './controls.js';
import * as displays from './displays.js';
import * as electric from './electric.js';
import * as espressif from './esp32-board.js';
import { NineAxes } from './inertial.js';
import { InfraredReceiver, InfraredRemote } from './infrared.js';
import * as instruments from './instruments.js';
import { Lidar } from './lidar.js';
import * as logic from './logic.js';
import * as motors from './motors.js';
import { DallasThermometer } from './onewire.js';
import * as power from './power.js';
import { LaserRangefinder } from './ranging.js';
import * as sensors from './sensors.js';
import { WebServer } from './server.js';
import { ServoDriver } from './servo-driver.js';
import * as spi from './spi.js';
import * as steppers from './steppers.js';

/** The processors whose emulators have to be loaded before these parts are made. */
export const emulatorsOf = parts => parts.filter(part => part.firmware).flatMap(part => ({ 'esp32-devkit': 'esp32', 'esp32-wroom-38': 'esp32', 'esp32-cam': 'esp32', 'esp32-s3-devkit': 'esp32s3', 'esp32-c3-devkit': 'esp32c3', 'esp32-c3-mini': 'esp32c3', 'pico-2': 'rp2350' })[part.type] ?? []);

/** A breadboard, a terminal or a shield is only a way between the pins: its strips are nets already. A label and a router have no pins at all. */
class Breadboard {}

export const devices = {
    breadboard: Breadboard, 'breadboard-full': Breadboard,
    'arduino-uno': Board, 'arduino-nano': Board, 'esp32-devkit': espressif.Esp32DevKit, 'esp32-s3-devkit': espressif.Esp32S3DevKit, battery: motors.Battery, l298n: motors.MotorDriver,
    resistor: basic.Resistor, potentiometer: basic.Potentiometer, button: basic.Button, 'slide-switch': basic.SlideSwitch, joystick: basic.Joystick,
    led: basic.Led, 'rgb-led': basic.RgbLed, 'seven-segment': basic.SevenSegment, buzzer: basic.Buzzer, neopixel: displays.NeoPixel, oled: displays.Oled, lcd1602: displays.Lcd, ili9341: spi.ColorScreen, 'sd-card': spi.MemoryCard, 'web-server': WebServer,
    'hc-sr04': sensors.Rangefinder, pir: sensors.MotionSensor, dht22: sensors.ClimateSensor, photoresistor: basic.Photoresistor, thermistor: basic.Thermistor, 'line-sensor': sensors.LineSensor, mpu6050: sensors.MotionTracker,
    servo: motors.Servo, gripper: motors.Gripper, 'dc-motor': motors.Motor, 'encoder-motor': motors.EncoderMotor, a4988: steppers.StepperDriver, nema17: steppers.BipolarStepper, '28byj-48': steppers.GearedStepper,
    relay: logic.Relay, keypad: logic.Keypad, '74hc595': logic.ShiftRegister, 'ir-receiver': InfraredReceiver, 'ir-remote': InfraredRemote,
    capacitor: electric.Electrolytic, 'capacitor-ceramic': electric.CeramicCapacitor, inductor: electric.Coil, transformer: electric.TransformerPart, diode: electric.Diode, bc547: electric.TransistorPart, bc557: electric.TransistorPart, bd139: electric.TransistorPart, bd140: electric.TransistorPart,
    trimmer: electric.Trimmer, rheostat: electric.Rheostat, 'relay-bare': electric.BareRelay, lamp: electric.FilamentLamp,
    'battery-aa': power.Cells, 'battery-18650': power.Cells, 'battery-9v': power.Cells, 'battery-cr2032': power.Cells, 'bench-supply': power.BenchSupply, 'ac-source': power.AlternatingSource, lm2596: power.Converter, xl6009: power.Converter, xl4015: power.Converter, 'li-charger': power.Charger,
    '74hc00': chips.Gates, '74hc02': chips.Gates, '74hc04': chips.Gates, '74hc08': chips.Gates, '74hc14': chips.Gates, '74hc32': chips.Gates, '74hc86': chips.Gates, '74hc74': chips.FlipFlops, cd4017: chips.DecadeCounter, cd4511: chips.DigitDecoder,
    'breadboard-mini': Breadboard, 'breadboard-tiny': Breadboard, 'contact-pad': Breadboard, label: Breadboard, 'wifi-router': Breadboard, 'nano-shield': Breadboard, 'esp32-shield-30': Breadboard, 'esp32-shield-38': Breadboard,
    ...Object.fromEntries([...[2, 3, 5].map(count => `clamp-${count}`), ...[1, 2, 3, 4, 6, 8, 10, 12].map(count => `terminal-${count}`)].map(type => [type, Breadboard])),
    'esp32-wroom-38': espressif.Esp32DevKit, 'esp32-cam': espressif.Esp32Cam, 'esp32-c3-devkit': espressif.Esp32C3DevKit, 'esp32-c3-mini': espressif.Esp32C3Mini, 'pico-2': espressif.Pico2,
    'push-button': basic.Button, 'emergency-stop': controls.EmergencyStop, microswitch: controls.Microswitch, 'rocker-switch': controls.RockerSwitch, encoder: controls.Encoder, 'encoder-module': controls.EncoderModule,
    'soil-sensor': sensors.SoilSensor, 'reed-switch': sensors.ReedSwitch, a3144: sensors.HallSwitch, a1302: sensors.HallSensor, vl53l0x: LaserRangefinder, icm20948: NineAxes, lidar: Lidar, ds18b20: DallasThermometer,
    'tt-motor': motors.Motor, 'n20-encoder': motors.EncoderMotor, sts3215: BusServo, 'urt-2': BusAdapter, tb6612: motors.SmallDriver, 'zk-5ad': motors.PairDriver, pca9685: ServoDriver, 'a4988-board': steppers.DriverBoard,
    'two-color-led': basic.TwoColorLed, 'neopixel-ring-8': displays.NeoPixel, 'neopixel-ring-12': displays.NeoPixel, 'neopixel-strip': displays.NeoPixel, 'neopixel-matrix': displays.NeoPixel, tm1637: displays.FourDigits,
    multimeter: instruments.Multimeter, 'multimeter-rotary': instruments.Multimeter, 'panel-voltmeter': instruments.PanelVoltmeter, ammeter: instruments.Ammeter, voltmeter: instruments.Voltmeter, oscilloscope: instruments.Oscilloscope, 'logic-analyser': instruments.LogicAnalyser,
    ne555: chips.Timer555, lm393: chips.Comparators, 'level-converter-2': chips.LevelConverter, 'level-converter-4': chips.LevelConverter,
};
