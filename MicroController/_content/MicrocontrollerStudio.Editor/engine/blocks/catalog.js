// The blocks: how each one looks in two languages, what stands in its places, and what it is in C++.
// A template has its places as %name. A place is a value that another block can fill, a choice of its own, or a body with blocks.

const num = other => ({ kind: 'number', other }), text = other => ({ kind: 'text', other }), flag = () => ({ kind: 'flag', other: '' }), color = other => ({ kind: 'color', other });
/** A pin that may come from a variable as well. */
const pin = (other, set = 'digital') => ({ kind: 'pin', other, set });
/** A pin that the program must know beforehand, because a whole device is made for it. */
const fixed = (other, set = 'digital') => ({ kind: 'choice', other, set });
const pick = (...options) => ({ kind: 'choice', other: options[0][0], options });
const variable = () => ({ kind: 'variable', other: '' }), name = other => ({ kind: 'name', other }), picture = (width, height, other) => ({ kind: 'picture', width, height, other }), body = () => ({ kind: 'body' });

/** The groups of the blocks in the order of the list, with their colours. */
export const GROUPS = {
    program: { color: '#b7791f', ru: 'Программа', en: 'Program' }, control: { color: '#c05621', ru: 'Управление', en: 'Control' }, time: { color: '#0f8a6c', ru: 'Время', en: 'Time' },
    pins: { color: '#2b6cb0', ru: 'Пины', en: 'Pins' }, math: { color: '#2f855a', ru: 'Математика', en: 'Maths' }, logic: { color: '#4c63b6', ru: 'Логика', en: 'Logic' },
    data: { color: '#7c7a1c', ru: 'Переменные', en: 'Variables' }, sensors: { color: '#0e7490', ru: 'Датчики', en: 'Sensors' }, light: { color: '#a16207', ru: 'Свет', en: 'Light' },
    strip: { color: '#9d2f83', ru: 'Ленты и матрицы', en: 'Strips and matrices' }, screens: { color: '#6b46c1', ru: 'Дисплеи', en: 'Displays' }, motors: { color: '#b83232', ru: 'Моторы', en: 'Motors' },
    sound: { color: '#ad3a6b', ru: 'Звук', en: 'Sound' }, serial: { color: '#475569', ru: 'Монитор порта', en: 'Serial monitor' }, own: { color: '#7c3aed', ru: 'Мои функции', en: 'My functions' },
};

/** The kinds of the values that a variable or a function may have. */
export const TYPES = [['int', 'целое', 'whole'], ['long', 'большое целое', 'large whole'], ['float', 'дробное', 'fraction'], ['bool', 'да или нет', 'yes or no'], ['String', 'текст', 'text']];
const LEVEL = pick(['HIGH', 'высокий', 'high'], ['LOW', 'низкий', 'low']), WAY = pick(['LOW', 'к GND', 'to GND'], ['HIGH', 'к питанию', 'to the supply']);
const NOTES = 'C4 262,D4 294,E4 330,F4 349,G4 392,A4 440,B4 494,C5 523,D5 587,E5 659,F5 698,G5 784,A5 880,B5 988,C6 1047'.split(',').map(item => item.split(' ')), SOLFEGE = { C: 'до', D: 'ре', E: 'ми', F: 'фа', G: 'соль', A: 'ля', B: 'си' };
const NOTE = pick(...NOTES.map(([note, frequency]) => [frequency, `${SOLFEGE[note[0]]} ${note[1]}`, note]));
const COMPARE = pick(['==', '='], ['!=', '≠'], ['<', '<'], ['<=', '≤'], ['>', '>'], ['>=', '≥']);
const HEART = '01100110'.concat('11111111', '11111111', '11111111', '01111110', '00111100', '00011000', '00000000'), BELL = '00100'.concat('01110', '01110', '01110', '11111', '00000', '00100', '00000');

// How tightly the signs of C++ hold: a smaller number holds tighter.
export const ATOM = 0, UNARY = 3, TIMES = 5, PLUS = 6, LESS = 9, SAME = 10, AND = 14, OR = 15, ANY = 99;

/** All the blocks: { group, shape: 'hat' | 'step' | 'value' | 'flag', ru, en, places, code }. The code of a step is its lines, the code of a value is [text, how tightly it holds]. */
export const BLOCKS = {};
const add = (group, shape, type, ru, en, places, code, more) => { BLOCKS[type] = { group, shape, ru, en, places, code, ...more }; };

// ───────── Program

add('program', 'hat', 'setup', 'при включении платы', 'when the board starts', {}, null);
add('program', 'hat', 'loop', 'повторять всегда', 'repeat all the time', {}, null);
add('program', 'hat', 'every', 'каждые %ms мс', 'every %ms ms', { ms: num(1000) }, null);
add('program', 'step', 'note', '// %text', '// %text', { text: name('') }, g => [`// ${g.field('text').replace(/[\r\n\\]/g, ' ')}`]);

// ───────── Control

add('control', 'step', 'if', 'если %test то %do', 'if %test then %do', { test: flag(), do: body() }, g => [`if (${g.value('test')}) {`, g.body('do'), '}']);
add('control', 'step', 'ifElse', 'если %test то %do иначе %other', 'if %test then %do else %other', { test: flag(), do: body(), other: body() }, g => [`if (${g.value('test')}) {`, g.body('do'), '} else {', g.body('other'), '}']);
add('control', 'step', 'ifPin', 'если на пине %pin %level уровень %do', 'if the pin %pin is %level %do', { pin: pin('2'), level: LEVEL, do: body() }, g => { g.mode('pin', 'INPUT'); return [`if (digitalRead(${g.value('pin')}) == ${g.field('level')}) {`, g.body('do'), '}']; });
add('control', 'step', 'repeat', 'повторить %count раз %do', 'repeat %count times %do', { count: num(10), do: body() }, g => g.counter(i => [`for (int ${i} = 0; ${i} < ${g.value('count', PLUS)}; ${i}++) {`, g.body('do'), '}']));
add('control', 'step', 'for', 'для %var от %from до %to с шагом %step %do', 'for %var from %from to %to by %step %do', { var: variable(), from: num(1), to: num(10), step: num(1), do: body() }, g => { const to = g.value('to', PLUS), step = g.value('step'), isDown = /^-\d/.test(step); return [`for (${g.variable()} = ${g.value('from')}; ${g.variable()} ${isDown ? '>=' : '<='} ${to}; ${step === '1' ? `${g.variable()}++` : step === '-1' ? `${g.variable()}--` : `${g.variable()} += ${step}`}) {`, g.body('do'), '}']; });
add('control', 'step', 'while', 'пока %test повторять %do', 'while %test repeat %do', { test: flag(), do: body() }, g => [`while (${g.value('test')}) {`, g.body('do'), '}']);
add('control', 'step', 'waitUntil', 'ждать, пока не станет %test', 'wait until %test', { test: flag() }, g => [`while (!${g.value('test', UNARY)}) {`, '  yield();', '}']);
add('control', 'step', 'break', 'выйти из цикла', 'leave the cycle', {}, () => ['break;'], { isEnd: true });
add('control', 'step', 'continue', 'к следующему повтору', 'go to the next turn', {}, () => ['continue;'], { isEnd: true });

// ───────── Time

add('time', 'step', 'delay', 'ждать %ms мс', 'wait %ms ms', { ms: num(500) }, g => [`delay(${g.value('ms')});`]);
add('time', 'step', 'delaySeconds', 'ждать %seconds с', 'wait %seconds s', { seconds: num(1) }, g => [`delay(${g.value('seconds', TIMES)} * 1000);`]);
add('time', 'step', 'delayMicros', 'ждать %us мкс', 'wait %us µs', { us: num(10) }, g => [`delayMicroseconds(${g.value('us')});`]);
add('time', 'value', 'millis', 'мс с включения', 'ms since the start', {}, () => ['millis()', ATOM]);
add('time', 'value', 'micros', 'мкс с включения', 'µs since the start', {}, () => ['micros()', ATOM]);
add('time', 'value', 'seconds', 'секунд с включения', 'seconds since the start', {}, () => ['millis() / 1000', TIMES]);

// ───────── Pins

add('pins', 'step', 'pinMode', 'пин %pin работает как %mode', 'the pin %pin works as %mode', { pin: pin('13'), mode: pick(['OUTPUT', 'выход', 'output'], ['INPUT', 'вход', 'input'], ['INPUT_PULLUP', 'вход с подтяжкой', 'input with a pull-up']) }, g => [`pinMode(${g.value('pin')}, ${g.field('mode')});`]);
add('pins', 'step', 'digitalWrite', 'на пин %pin подать %level уровень', 'set the pin %pin to %level', { pin: pin('13'), level: LEVEL }, g => { g.mode('pin', 'OUTPUT'); return [`digitalWrite(${g.value('pin')}, ${g.field('level')});`]; });
add('pins', 'step', 'writeIf', 'пин %pin включён, если %test', 'the pin %pin is on if %test', { pin: pin('13'), test: flag() }, g => { g.mode('pin', 'OUTPUT'); return [`digitalWrite(${g.value('pin')}, ${g.value('test', OR)} ? HIGH : LOW);`]; });
add('pins', 'step', 'toggle', 'переключить пин %pin', 'toggle the pin %pin', { pin: pin('13') }, g => { g.mode('pin', 'OUTPUT'); return [`digitalWrite(${g.value('pin')}, !digitalRead(${g.value('pin')}));`]; });
add('pins', 'flag', 'isHigh', 'на пине %pin высокий уровень', 'the pin %pin is high', { pin: pin('2') }, g => { g.mode('pin', 'INPUT'); return [`digitalRead(${g.value('pin')}) == HIGH`, SAME]; });
add('pins', 'value', 'digitalRead', 'уровень на пине %pin', 'the level of the pin %pin', { pin: pin('2') }, g => { g.mode('pin', 'INPUT'); return [`digitalRead(${g.value('pin')})`, ATOM]; });
add('pins', 'value', 'analogRead', 'аналоговый вход %pin', 'the analogue input %pin', { pin: pin('A0', 'analog') }, g => [`analogRead(${g.value('pin')})`, ATOM]);
add('pins', 'step', 'analogWrite', 'ШИМ на пине %pin : %value (0…255)', 'PWM of the pin %pin : %value (0…255)', { pin: pin('9', 'pwm'), value: num(128) }, g => { g.mode('pin', 'OUTPUT'); return [`analogWrite(${g.value('pin')}, ${g.value('value')});`]; });
add('pins', 'step', 'ledByKnob', 'яркость пина %led от ручки %knob', 'the brightness of the pin %led follows the knob %knob', { led: pin('9', 'pwm'), knob: pin('A0', 'analog') }, g => { g.mode('led', 'OUTPUT'); return [`analogWrite(${g.value('led')}, map(analogRead(${g.value('knob')}), 0, ${g.analogMax}, 0, 255));`]; });

// ───────── Maths

add('math', 'value', 'number', '%value', '%value', { value: num(0) }, g => [g.value('value'), ATOM]);
add('math', 'value', 'arithmetic', '%a %sign %b', '%a %sign %b', { a: num(1), sign: pick(['+', '+'], ['-', '−'], ['*', '×'], ['/', '÷']), b: num(1) }, g => { const sign = g.field('sign'), holds = '*/'.includes(sign) ? TIMES : PLUS; return [`${g.value('a', holds)} ${sign} ${g.value('b', holds - 1)}`, holds]; });
add('math', 'value', 'remainder', 'остаток от %a ÷ %b', 'the remainder of %a ÷ %b', { a: num(10), b: num(3) }, g => [`${g.value('a', TIMES)} % ${g.value('b', TIMES - 1)}`, TIMES]);
add('math', 'value', 'limits', '%kind из %a и %b', 'the %kind of %a and %b', { kind: pick(['min', 'меньшее', 'smaller'], ['max', 'большее', 'larger']), a: num(1), b: num(2) }, g => [`${g.field('kind')}(${g.value('a')}, ${g.value('b')})`, ATOM]);
add('math', 'value', 'function', '%kind %a', '%kind %a', { kind: pick(['abs', 'модуль', 'absolute'], ['round', 'округлить', 'round'], ['sqrt', 'корень', 'square root'], ['sin', 'синус', 'sine'], ['cos', 'косинус', 'cosine'], ['sq', 'квадрат', 'square']), a: num(4) }, g => ['sin cos'.includes(g.field('kind')) ? `${g.field('kind')}(radians(${g.value('a')}))` : `${g.field('kind')}(${g.value('a')})`, ATOM]);
add('math', 'value', 'random', 'случайное от %from до %to', 'a random number from %from to %to', { from: num(1), to: num(6) }, g => { if (!g.isEsp) g.start('random', g.isPico ? 'randomSeed(rp2040.hwrand32());' : 'randomSeed(analogRead(A3));'); const to = g.value('to', PLUS); return [`random(${g.value('from')}, ${/^-?\d+$/.test(to) ? +to + 1 : `${to} + 1`})`, ATOM]; });
add('math', 'value', 'map', '%value из %fromLow … %fromHigh в %toLow … %toHigh', '%value from %fromLow … %fromHigh to %toLow … %toHigh', { value: num(512), fromLow: num(0), fromHigh: num(1023), toLow: num(0), toHigh: num(100) }, g => [`map(${['value', 'fromLow', 'fromHigh', 'toLow', 'toHigh'].map(place => g.value(place)).join(', ')})`, ATOM]);
add('math', 'value', 'constrain', '%value не меньше %low и не больше %high', '%value, at least %low and at most %high', { value: num(0), low: num(0), high: num(100) }, g => [`constrain(${g.value('value')}, ${g.value('low')}, ${g.value('high')})`, ATOM]);

// ───────── Logic

add('logic', 'flag', 'compare', '%a %sign %b', '%a %sign %b', { a: num(0), sign: COMPARE, b: num(0) }, g => { const sign = g.field('sign'), holds = '== !='.includes(sign) ? SAME : LESS; return [`${g.value('a', holds - 1)} ${sign} ${g.value('b', holds - 1)}`, holds]; });
add('logic', 'flag', 'both', '%a %sign %b', '%a %sign %b', { a: flag(), sign: pick(['&&', 'и', 'and'], ['||', 'или', 'or']), b: flag() }, g => { const sign = g.field('sign'), holds = sign === '&&' ? AND : OR; return [`${g.value('a', sign === '&&' ? SAME : SAME)} ${sign} ${g.value('b', SAME)}`, holds]; });
add('logic', 'flag', 'not', 'не %a', 'not %a', { a: flag() }, g => [`!${g.value('a', UNARY)}`, UNARY]);
add('logic', 'flag', 'flag', '%value', '%value', { value: pick(['true', 'да', 'yes'], ['false', 'нет', 'no']) }, g => [g.field('value'), ATOM]);

// ───────── Variables

add('data', 'step', 'set', '%var = %value', '%var = %value', { var: variable(), value: num(0) }, g => [`${g.variable()} = ${g.value('value')};`]);
add('data', 'step', 'change', '%var изменить на %value', 'change %var by %value', { var: variable(), value: num(1) }, g => [`${g.variable()} += ${g.value('value')};`]);
add('data', 'step', 'increase', '%var ++', '%var ++', { var: variable() }, g => [`${g.variable()}++;`]);
add('data', 'step', 'decrease', '%var −−', '%var −−', { var: variable() }, g => [`${g.variable()}--;`]);
add('data', 'value', 'get', '%var', '%var', { var: variable() }, g => [g.variable(), ATOM]);
add('data', 'value', 'text', '« %value »', '“ %value ”', { value: name('привет') }, g => [`String(${g.quote(g.field('value'))})`, ATOM]);
add('data', 'value', 'join', 'соединить %a и %b', 'join %a and %b', { a: text('a'), b: text('b') }, g => [`String(${g.value('a')}) + String(${g.value('b')})`, PLUS]);

// ───────── Sensors

const button = (g, place = 'pin') => g.mode(place, g.field('way') === 'LOW' ? 'INPUT_PULLUP' : 'INPUT');
add('sensors', 'flag', 'button', 'кнопка на пине %pin нажата ( %way )', 'the button of the pin %pin is down ( %way )', { pin: pin('2'), way: WAY }, g => { button(g); return [`digitalRead(${g.value('pin')}) == ${g.field('way')}`, SAME]; });
add('sensors', 'flag', 'click', 'кнопку на пине %pin только что нажали ( %way )', 'the button of the pin %pin was just pressed ( %way )', { pin: fixed('2'), way: WAY }, g => {
    button(g); const object = `button${g.field('pin')}`;
    g.global('Button', 'struct Button {\n  byte pin, on;\n  bool wasDown;\n  unsigned long changedAt;\n  bool isPressed() {\n    bool isDown = digitalRead(pin) == on;\n    if (isDown == wasDown || millis() - changedAt < 30) return false;\n    wasDown = isDown;\n    changedAt = millis();\n    return isDown;\n  }\n};');
    g.global(object, `Button ${object} = { ${g.field('pin')}, ${g.field('way')}, false, 0 };`); return [`${object}.isPressed()`, ATOM];
});
add('sensors', 'value', 'knob', 'ручка на пине %pin , %unit', 'the knob of the pin %pin , %unit', { pin: pin('A0', 'analog'), unit: pick(['percent', '%', '%'], ['raw', 'как есть', 'as it is']) }, g => g.field('unit') === 'raw' ? [`analogRead(${g.value('pin')})`, ATOM] : [`map(analogRead(${g.value('pin')}), 0, ${g.analogMax}, 0, 100)`, ATOM]);
add('sensors', 'value', 'photo', 'датчик света на пине %pin', 'the light sensor of the pin %pin', { pin: pin('A0', 'analog') }, g => [`analogRead(${g.value('pin')})`, ATOM]);
add('sensors', 'flag', 'isDark', 'темно: на пине %pin %sign %value', 'it is dark: the pin %pin %sign %value', { pin: pin('A0', 'analog'), sign: pick(['<', '<'], ['>', '>']), value: num(300) }, g => [`analogRead(${g.value('pin')}) ${g.field('sign')} ${g.value('value', PLUS)}`, LESS]);
add('sensors', 'value', 'stick', 'ось джойстика %pin (−100…100)', 'the axis of the joystick %pin (−100…100)', { pin: pin('A0', 'analog') }, g => [`map(analogRead(${g.value('pin')}), 0, ${g.analogMax}, -100, 100)`, ATOM]);
add('sensors', 'flag', 'stickButton', 'джойстик на пине %pin нажат', 'the joystick of the pin %pin is pressed', { pin: pin('2') }, g => { g.mode('pin', 'INPUT_PULLUP'); return [`digitalRead(${g.value('pin')}) == LOW`, SAME]; });
add('sensors', 'flag', 'onLine', 'датчик линии на пине %pin видит %what', 'the line sensor of the pin %pin sees %what', { pin: pin('2'), what: pick(['HIGH', 'чёрное', 'black'], ['LOW', 'белое', 'white']) }, g => { g.mode('pin', 'INPUT'); return [`digitalRead(${g.value('pin')}) == ${g.field('what')}`, SAME]; });
add('sensors', 'value', 'lineLevel', 'датчик линии, выход AO на пине %pin', 'the line sensor, AO at the pin %pin', { pin: pin('A0', 'analog') }, g => [`analogRead(${g.value('pin')})`, ATOM]);
const ECHO = 'unsigned long echoOf(byte trig, byte echo) {\n  digitalWrite(trig, LOW);\n  delayMicroseconds(2);\n  digitalWrite(trig, HIGH);\n  delayMicroseconds(10);\n  digitalWrite(trig, LOW);\n  return pulseIn(echo, HIGH, 30000);\n}';
add('sensors', 'value', 'distance', 'расстояние HC-SR04, см: Trig %trig Echo %echo', 'the distance of HC-SR04, cm: Trig %trig Echo %echo', { trig: pin('7'), echo: pin('8') }, g => { g.mode('trig', 'OUTPUT'); g.mode('echo', 'INPUT'); g.helper('echoOf', ECHO); return [`echoOf(${g.value('trig')}, ${g.value('echo')}) / 58`, TIMES]; });
add('sensors', 'value', 'echo', 'время эха HC-SR04, мкс: Trig %trig Echo %echo', 'the echo of HC-SR04, µs: Trig %trig Echo %echo', { trig: pin('7'), echo: pin('8') }, g => { g.mode('trig', 'OUTPUT'); g.mode('echo', 'INPUT'); g.helper('echoOf', ECHO); return [`echoOf(${g.value('trig')}, ${g.value('echo')})`, ATOM]; });
const range = g => { g.include('Wire.h'); g.include('VL53L0X.h'); g.global('VL53L0X', 'VL53L0X range;'); g.start('VL53L0X', 'Wire.begin();\nrange.setTimeout(500);\nrange.init();\nrange.startContinuous();'); };
add('sensors', 'value', 'laser', 'расстояние VL53L0X, мм', 'the distance of VL53L0X, mm', {}, g => { range(g); return ['range.readRangeContinuousMillimeters()', ATOM]; });
add('sensors', 'flag', 'laserReady', 'VL53L0X отвечает', 'VL53L0X answers', {}, g => { range(g); return ['!range.timeoutOccurred()', UNARY]; });
add('sensors', 'value', 'climate', '%what с %kind на пине %pin', 'the %what of %kind at the pin %pin', { what: pick(['readTemperature', 'температура', 'temperature'], ['readHumidity', 'влажность', 'humidity']), kind: pick(['DHT22', 'DHT22'], ['DHT11', 'DHT11']), pin: fixed('4') }, g => { const object = `dht${g.field('pin')}`; g.include('DHT.h'); g.global(object, `DHT ${object}(${g.field('pin')}, ${g.field('kind')});`); g.start(object, `${object}.begin();`); return [`${object}.${g.field('what')}()`, ATOM]; });
add('sensors', 'flag', 'motion', 'датчик движения на пине %pin видит движение', 'the motion sensor of the pin %pin sees a motion', { pin: pin('2') }, g => { g.mode('pin', 'INPUT'); return [`digitalRead(${g.value('pin')}) == HIGH`, SAME]; });

// ───────── Light

add('light', 'step', 'led', 'светодиод на пине %pin %state', 'the LED of the pin %pin is %state', { pin: pin('13'), state: pick(['HIGH', 'включить', 'on'], ['LOW', 'выключить', 'off']) }, g => { g.mode('pin', 'OUTPUT'); return [`digitalWrite(${g.value('pin')}, ${g.field('state')});`]; });
add('light', 'step', 'brightness', 'яркость светодиода на пине %pin : %value %', 'the brightness of the LED of the pin %pin : %value %', { pin: pin('9', 'pwm'), value: num(50) }, g => { g.mode('pin', 'OUTPUT'); return [`analogWrite(${g.value('pin')}, map(${g.value('value')}, 0, 100, 0, 255));`]; });
const RGB = 'void lightUp(byte red, byte green, byte blue, unsigned long color) {\n  analogWrite(red, color >> 16 & 255);\n  analogWrite(green, color >> 8 & 255);\n  analogWrite(blue, color & 255);\n}', rgbPins = { red: fixed('9', 'pwm'), green: fixed('10', 'pwm'), blue: fixed('11', 'pwm') };
add('light', 'step', 'rgb', 'RGB-светодиод R %red G %green B %blue цвет %color', 'the RGB LED R %red G %green B %blue has the colour %color', { ...rgbPins, color: color('#ff8000') }, g => { for (const place of ['red', 'green', 'blue']) g.mode(place, 'OUTPUT'); g.helper('lightUp', RGB); return [`lightUp(${g.field('red')}, ${g.field('green')}, ${g.field('blue')}, ${g.value('color')});`]; });
add('light', 'value', 'mix', 'цвет из красного %red зелёного %green синего %blue', 'the colour of red %red green %green blue %blue', { red: num(255), green: num(128), blue: num(0) }, g => { g.helper('colorOf', 'unsigned long colorOf(byte red, byte green, byte blue) {\n  return (unsigned long)red << 16 | (unsigned int)green << 8 | blue;\n}'); return [`colorOf(${g.value('red')}, ${g.value('green')}, ${g.value('blue')})`, ATOM]; });
add('light', 'value', 'rainbow', 'цвет радуги %hue (0…359)', 'the colour of the rainbow %hue (0…359)', { hue: num(120) }, g => { g.helper('rainbow', 'unsigned long rainbow(int hue) {\n  hue = (hue % 360 + 360) % 360;\n  byte up = hue % 60 * 255L / 60, down = 255 - up;\n  byte red[] = { 255, down, 0, 0, up, 255 }, green[] = { up, 255, 255, down, 0, 0 }, blue[] = { 0, 0, up, 255, 255, down };\n  byte part = hue / 60;\n  return (unsigned long)red[part] << 16 | (unsigned int)green[part] << 8 | blue[part];\n}'); return [`rainbow(${g.value('hue')})`, ATOM]; });

// ───────── Strips and matrices

const stripOf = (pin, count) => g => { g.include('Adafruit_NeoPixel.h'); g.global('strip', `Adafruit_NeoPixel strip(${count}, ${pin}, NEO_GRB + NEO_KHZ800);`); return ['strip.begin();', 'strip.show();']; };
const strip = g => g.device('strip', stripOf('6', '16'));
add('strip', 'step', 'strip', 'лента на пине %pin , светодиодов %count', 'the strip of the pin %pin has %count LEDs', { pin: fixed('6'), count: name('16') }, g => stripOf(g.field('pin'), g.whole('count', 16))(g), { device: 'strip' });
add('strip', 'step', 'pixel', 'светодиод ленты %index цвет %color', 'the LED %index of the strip has the colour %color', { index: num(0), color: color('#00a0ff') }, g => { strip(g); return [`strip.setPixelColor(${g.value('index')}, ${g.value('color')});`]; });
add('strip', 'step', 'pixelRgb', 'светодиод ленты %index R %red G %green B %blue', 'the LED %index of the strip R %red G %green B %blue', { index: num(0), red: num(255), green: num(0), blue: num(0) }, g => { strip(g); return [`strip.setPixelColor(${['index', 'red', 'green', 'blue'].map(place => g.value(place)).join(', ')});`]; });
add('strip', 'step', 'stripFill', 'залить ленту цветом %color', 'fill the strip with %color', { color: color('#ff3060') }, g => { strip(g); return [`strip.fill(${g.value('color')});`]; });
add('strip', 'step', 'stripClear', 'погасить ленту', 'clear the strip', {}, g => { strip(g); return ['strip.clear();']; });
add('strip', 'step', 'stripBrightness', 'яркость ленты %value (0…255)', 'the brightness of the strip %value (0…255)', { value: num(80) }, g => { strip(g); return [`strip.setBrightness(${g.value('value')});`]; });
add('strip', 'step', 'stripShow', 'показать ленту', 'show the strip', {}, g => { strip(g); return ['strip.show();']; });
const matrixOf = (pin, columns, rows, way) => g => {
    g.include('Adafruit_GFX.h'); g.include('Adafruit_NeoPixel.h'); g.global('matrix', `const byte COLUMNS = ${columns}, ROWS = ${rows};\nAdafruit_NeoPixel matrix(COLUMNS * ROWS, ${pin}, NEO_GRB + NEO_KHZ800);\nbyte matrixTurn = 0;`);
    g.helper('matrixDot', `void matrixDot(int x, int y, unsigned long color) {\n  for (byte i = 0; i < matrixTurn; i++) {\n    int old = x;\n    x = COLUMNS - 1 - y;\n    y = old;\n  }\n  if (x < 0 || y < 0 || x >= COLUMNS || y >= ROWS) return;\n  matrix.setPixelColor(y * COLUMNS + ${way === 'snake' ? '(y % 2 ? COLUMNS - 1 - x : x)' : 'x'}, color);\n}`);
    return ['matrix.begin();', 'matrix.setBrightness(60);', 'matrix.show();'];
};
const matrix = g => g.device('matrix', matrixOf('6', '8', '8', 'snake'));
add('strip', 'step', 'matrix', 'матрица на пине %pin , %columns × %rows , ряды %way', 'the matrix of the pin %pin , %columns × %rows , the rows go %way', { pin: fixed('6'), columns: name('8'), rows: name('8'), way: pick(['snake', 'змейкой', 'as a snake'], ['same', 'в одну сторону', 'one way']) }, g => matrixOf(g.field('pin'), g.whole('columns', 8), g.whole('rows', 8), g.field('way'))(g), { device: 'matrix' });
add('strip', 'step', 'matrixPicture', 'матрица: рисунок %picture цвет %color', 'the matrix: the picture %picture in %color', { picture: picture(8, 8, HEART), color: color('#ff3040') }, g => {
    matrix(g); g.helper('matrixPicture', 'void matrixPicture(const byte* picture, unsigned long color) {\n  matrix.clear();\n  for (byte y = 0; y < 8; y++)\n    for (byte x = 0; x < 8; x++)\n      if (bitRead(pgm_read_byte(picture + y), 7 - x)) matrixDot(x, y, color);\n  matrix.show();\n}', 'matrixDot');
    return [`matrixPicture(${g.picture('picture')}, ${g.value('color')});`];
});
add('strip', 'step', 'matrixText', 'матрица: бегущая строка %text цвет %color пауза %ms мс', 'the matrix: the running text %text in %color , a pause of %ms ms', { text: text('Hello'), color: color('#40ff80'), ms: num(80) }, g => {
    matrix(g); g.helper('matrixText', 'void matrixText(const String& text, unsigned long color, int pause) {\n  GFXcanvas1 canvas(COLUMNS, 8);\n  canvas.setTextWrap(false);\n  for (int left = COLUMNS; left > -6 * (int)text.length(); left--) {\n    canvas.fillScreen(0);\n    canvas.setCursor(left, 0);\n    canvas.print(text);\n    matrix.clear();\n    for (byte y = 0; y < 8; y++)\n      for (byte x = 0; x < COLUMNS; x++)\n        if (canvas.getPixel(x, y)) matrixDot(x, y, color);\n    matrix.show();\n    delay(pause);\n  }\n}', 'matrixDot');
    return [`matrixText(${g.value('text')}, ${g.value('color')}, ${g.value('ms')});`];
});
add('strip', 'step', 'matrixDot', 'матрица: точка x %x y %y цвет %color', 'the matrix: the dot x %x y %y in %color', { x: num(0), y: num(0), color: color('#ffd040') }, g => { matrix(g); return [`matrixDot(${g.value('x')}, ${g.value('y')}, ${g.value('color')});`, 'matrix.show();']; });
add('strip', 'step', 'matrixTurn', 'матрица: повернуть картинку на %turn', 'the matrix: turn the picture by %turn', { turn: pick(['0', '0°'], ['1', '90°'], ['2', '180°'], ['3', '270°']) }, g => { matrix(g); return [`matrixTurn = ${g.field('turn')};`]; });
add('strip', 'step', 'matrixClear', 'погасить матрицу', 'clear the matrix', {}, g => { matrix(g); return ['matrix.clear();', 'matrix.show();']; });
add('strip', 'step', 'matrixBrightness', 'яркость матрицы %value (0…255)', 'the brightness of the matrix %value (0…255)', { value: num(60) }, g => { matrix(g); return [`matrix.setBrightness(${g.value('value')});`, 'matrix.show();']; });

// ───────── Displays

const lcdOf = (address, size) => g => { g.include('LiquidCrystal_I2C.h'); g.global('lcd', `LiquidCrystal_I2C lcd(${address}, ${size});`); return ['lcd.init();', 'lcd.backlight();']; }, lcd = g => g.device('lcd', lcdOf('0x27', '16, 2'));
add('screens', 'step', 'lcd', 'экран LCD %size , адрес %address', 'the LCD %size , the address %address', { size: pick(['16, 2', '16 × 2'], ['20, 4', '20 × 4']), address: pick(['0x27', '0x27'], ['0x3F', '0x3F'], ['0x20', '0x20'], ['0x38', '0x38']) }, g => lcdOf(g.field('address'), g.field('size'))(g), { device: 'lcd' });
add('screens', 'step', 'lcdPrint', 'LCD: написать %text в строке %row с места %column', 'the LCD: write %text in the line %row from the place %column', { text: text('Hello'), row: num(0), column: num(0) }, g => { lcd(g); return [`lcd.setCursor(${g.value('column')}, ${g.value('row')});`, `lcd.print(${g.value('text')});`]; });
add('screens', 'step', 'lcdGlyph', 'LCD: свой знак %picture в строке %row на месте %column', 'the LCD: my own sign %picture in the line %row at the place %column', { picture: picture(5, 8, BELL), row: num(0), column: num(0) }, g => { lcd(g); const sign = g.sign('picture'); return [`lcd.createChar(${sign.number}, ${sign.name});`, `lcd.setCursor(${g.value('column')}, ${g.value('row')});`, `lcd.write((byte)${sign.number});`]; });
add('screens', 'step', 'lcdLight', 'LCD: подсветку %state', 'the LCD: turn the light %state', { state: pick(['backlight', 'включить', 'on'], ['noBacklight', 'выключить', 'off']) }, g => { lcd(g); return [`lcd.${g.field('state')}();`]; });
add('screens', 'step', 'lcdClear', 'LCD: очистить', 'the LCD: clear', {}, g => { lcd(g); return ['lcd.clear();']; });
const oledOf = address => g => { g.include('Adafruit_SSD1306.h'); g.global('oled', 'Adafruit_SSD1306 oled(128, 64, &Wire, -1);'); return [`oled.begin(SSD1306_SWITCHCAPVCC, ${address});`, 'oled.clearDisplay();', 'oled.setTextColor(SSD1306_WHITE);']; }, drawn = (g, ...lines) => { g.device('oled', oledOf('0x3C')); return g.has('oledShow') ? lines : [...lines, 'oled.display();']; }, at = (g, ...places) => places.map(place => g.value(place)).join(', ');
const FILL = pick(['draw', 'контур', 'outline'], ['fill', 'закрашенный', 'filled']);
add('screens', 'step', 'oled', 'экран OLED 128 × 64, адрес %address', 'the OLED 128 × 64, the address %address', { address: pick(['0x3C', '0x3C'], ['0x3D', '0x3D']) }, g => oledOf(g.field('address'))(g), { device: 'oled' });
add('screens', 'step', 'oledText', 'OLED: написать %text x %x y %y размер %size', 'the OLED: write %text x %x y %y size %size', { text: text('Hello'), x: num(0), y: num(0), size: pick(['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']) }, g => drawn(g, `oled.setTextSize(${g.field('size')});`, `oled.setCursor(${at(g, 'x', 'y')});`, `oled.print(${g.value('text')});`));
add('screens', 'step', 'oledPicture', 'OLED: рисунок %picture x %x y %y увеличить в %scale', 'the OLED: the picture %picture x %x y %y times %scale', { picture: picture(8, 8, HEART), x: num(60), y: num(28), scale: pick(['1', '1'], ['2', '2'], ['4', '4'], ['8', '8']) }, g => { g.helper('oledPicture', 'void oledPicture(const byte* picture, int left, int top, byte scale) {\n  for (byte y = 0; y < 8; y++)\n    for (byte x = 0; x < 8; x++)\n      oled.fillRect(left + x * scale, top + y * scale, scale, scale, bitRead(pgm_read_byte(picture + y), 7 - x));\n}'); return drawn(g, `oledPicture(${g.picture('picture')}, ${at(g, 'x', 'y')}, ${g.field('scale')});`); });
add('screens', 'step', 'oledBar', 'OLED: полоска x %x y %y ширина %width высота %height , заполнена на %value %', 'the OLED: a bar x %x y %y width %width height %height , full by %value %', { x: num(0), y: num(40), width: num(128), height: num(12), value: num(50) }, g => { g.helper('oledBar', 'void oledBar(int x, int y, int width, int height, int percent) {\n  oled.fillRect(x, y, width, height, SSD1306_BLACK);\n  oled.drawRect(x, y, width, height, SSD1306_WHITE);\n  oled.fillRect(x + 2, y + 2, (long)(width - 4) * constrain(percent, 0, 100) / 100, height - 4, SSD1306_WHITE);\n}'); return drawn(g, `oledBar(${at(g, 'x', 'y', 'width', 'height', 'value')});`); });
add('screens', 'step', 'oledFrame', 'OLED: рамка по краю экрана', 'the OLED: a frame along the edge', {}, g => drawn(g, 'oled.drawRect(0, 0, 128, 64, SSD1306_WHITE);'));
add('screens', 'step', 'oledDot', 'OLED: точка x %x y %y', 'the OLED: a dot x %x y %y', { x: num(64), y: num(32) }, g => drawn(g, `oled.drawPixel(${at(g, 'x', 'y')}, SSD1306_WHITE);`));
add('screens', 'step', 'oledLine', 'OLED: линия от x %x0 y %y0 до x %x1 y %y1', 'the OLED: a line from x %x0 y %y0 to x %x1 y %y1', { x0: num(0), y0: num(0), x1: num(127), y1: num(63) }, g => drawn(g, `oled.drawLine(${at(g, 'x0', 'y0', 'x1', 'y1')}, SSD1306_WHITE);`));
add('screens', 'step', 'oledCircle', 'OLED: круг %kind x %x y %y радиус %radius', 'the OLED: a circle, %kind x %x y %y radius %radius', { kind: FILL, x: num(64), y: num(32), radius: num(12) }, g => drawn(g, `oled.${g.field('kind')}Circle(${at(g, 'x', 'y', 'radius')}, SSD1306_WHITE);`));
add('screens', 'step', 'oledBox', 'OLED: прямоугольник %kind x %x y %y ширина %width высота %height', 'the OLED: a rectangle, %kind x %x y %y width %width height %height', { kind: FILL, x: num(10), y: num(10), width: num(40), height: num(20) }, g => drawn(g, `oled.${g.field('kind')}Rect(${at(g, 'x', 'y', 'width', 'height')}, SSD1306_WHITE);`));
add('screens', 'step', 'oledClear', 'OLED: очистить', 'the OLED: clear', {}, g => { g.device('oled', oledOf('0x3C')); return ['oled.clearDisplay();']; });
add('screens', 'step', 'oledShow', 'OLED: показать нарисованное', 'the OLED: show what is drawn', {}, g => { g.device('oled', oledOf('0x3C')); return ['oled.display();']; });
const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'], digitOf = (pins, kind) => g => { g.global('digit', `const byte SEGMENTS[] = { ${pins.join(', ')} };`); g.helper('showDigit', `void showDigit(int number) {\n  static const byte shapes[] = { 63, 6, 91, 79, 102, 109, 125, 7, 127, 111 };\n  byte shape = number >= 0 && number <= 9 ? shapes[number] : 0;\n  for (byte i = 0; i < 7; i++) digitalWrite(SEGMENTS[i], bitRead(shape, i)${kind === 'anode' ? ' ? LOW : HIGH' : ''});\n}`); return ['for (byte pin : SEGMENTS) pinMode(pin, OUTPUT);', 'showDigit(-1);']; }, digit = g => g.device('digit', digitOf(['2', '3', '4', '5', '6', '7', '8'], 'cathode'));
add('screens', 'step', 'digit', 'цифра: пины A %a B %b C %c D %d E %e F %f G %g , общий %kind', 'the digit: the pins A %a B %b C %c D %d E %e F %f G %g , common %kind', { ...Object.fromEntries(SEGMENTS.map((segment, i) => [segment, fixed(String(i + 2))])), kind: pick(['cathode', 'катод', 'cathode'], ['anode', 'анод', 'anode']) }, g => digitOf(SEGMENTS.map(segment => g.field(segment)), g.field('kind'))(g), { device: 'digit' });
add('screens', 'step', 'digitShow', 'цифра: показать %value', 'the digit: show %value', { value: num(5) }, g => { digit(g); return [`showDigit(${g.value('value')});`]; });
add('screens', 'step', 'digitClear', 'цифра: погасить', 'the digit: clear', {}, g => { digit(g); return ['showDigit(-1);']; });
const TM = `void tmByte(byte value) {
  for (byte i = 0; i < 8; i++) {
    digitalWrite(TM_CLK, LOW);
    digitalWrite(TM_DIO, bitRead(value, i));
    delayMicroseconds(5);
    digitalWrite(TM_CLK, HIGH);
    delayMicroseconds(5);
  }
  digitalWrite(TM_CLK, LOW);
  digitalWrite(TM_DIO, LOW);
  delayMicroseconds(5);
  digitalWrite(TM_CLK, HIGH);
  delayMicroseconds(5);
  digitalWrite(TM_CLK, LOW);
}
void tmBegin() {
  digitalWrite(TM_DIO, HIGH);
  digitalWrite(TM_CLK, HIGH);
  delayMicroseconds(5);
  digitalWrite(TM_DIO, LOW);
  delayMicroseconds(5);
}
void tmEnd() {
  digitalWrite(TM_DIO, LOW);
  digitalWrite(TM_CLK, HIGH);
  delayMicroseconds(5);
  digitalWrite(TM_DIO, HIGH);
  delayMicroseconds(5);
}
void tmShow(long number, bool hasColon) {
  static const byte shapes[] = { 63, 6, 91, 79, 102, 109, 125, 7, 127, 111 };
  byte digits[4] = { 0, 0, 0, 0 };
  bool isMinus = number < 0;
  number = constrain(abs(number), 0, isMinus ? 999 : 9999);
  for (int i = 3; i >= 0 && (number > 0 || i == 3 || hasColon); i--) {
    digits[i] = shapes[number % 10];
    number /= 10;
  }
  if (isMinus) digits[0] = 64;
  if (hasColon) digits[1] |= 128;
  tmBegin();
  tmByte(0x40);
  tmEnd();
  tmBegin();
  tmByte(0xC0);
  for (byte i = 0; i < 4; i++) tmByte(digits[i]);
  tmEnd();
  tmBegin();
  tmByte(0x8C);
  tmEnd();
}`, clockOf = (clk, dio) => g => { g.global('tm', `const byte TM_CLK = ${clk}, TM_DIO = ${dio};`); g.helper('tmShow', TM); return ['pinMode(TM_CLK, OUTPUT);', 'pinMode(TM_DIO, OUTPUT);']; };
add('screens', 'step', 'clock', 'четыре цифры TM1637: CLK %clk DIO %dio', 'the four digits of TM1637: CLK %clk DIO %dio', { clk: fixed('2'), dio: fixed('3') }, g => clockOf(g.field('clk'), g.field('dio'))(g), { device: 'clock' });
add('screens', 'step', 'clockShow', 'четыре цифры: показать %value , двоеточие %colon', 'the four digits: show %value , the colon is %colon', { value: num(1234), colon: pick(['false', 'не горит', 'off'], ['true', 'горит', 'on']) }, g => { g.device('clock', clockOf('2', '3')); return [`tmShow(${g.value('value')}, ${g.field('colon')});`]; });

// ───────── Motors

const servo = g => { const object = `servo${g.field('pin')}`; g.include(g.isEsp ? 'ESP32Servo.h' : 'Servo.h'); g.global(object, `Servo ${object};`); g.start(object, `${object}.attach(${g.field('pin')});`); return object; };
add('motors', 'step', 'servo', 'сервопривод на пине %pin повернуть на %angle °', 'turn the servo of the pin %pin to %angle °', { pin: fixed('9'), angle: num(90) }, g => [`${servo(g)}.write(${g.value('angle')});`]);
add('motors', 'step', 'servoSlow', 'сервопривод на пине %pin плавно повернуть на %angle ° , %ms мс на градус', 'turn the servo of the pin %pin slowly to %angle ° , %ms ms for a degree', { pin: fixed('9'), angle: num(90), ms: num(15) }, g => { const object = servo(g); g.helper('turnSlowly', 'void turnSlowly(Servo& servo, int angle, int pause) {\n  for (int now = servo.read(); now != angle; delay(pause)) servo.write(now += now < angle ? 1 : -1);\n}'); return [`turnSlowly(${object}, ${g.value('angle')}, ${g.value('ms')});`]; });
add('motors', 'value', 'servoAngle', 'угол сервопривода на пине %pin', 'the angle of the servo of the pin %pin', { pin: fixed('9') }, g => [`${servo(g)}.read()`, ATOM]);
add('motors', 'step', 'servoOff', 'отключить сервопривод на пине %pin', 'let the servo of the pin %pin go', { pin: fixed('9') }, g => [`${servo(g)}.detach();`]);
const driverOf = pins => g => { g.global('driver', `const byte MOTORS[2][3] = { { ${pins.slice(0, 3).join(', ')} }, { ${pins.slice(3).join(', ')} } };`); g.helper('runMotor', 'void runMotor(byte motor, int percent) {\n  const byte* pins = MOTORS[motor];\n  digitalWrite(pins[1], percent > 0);\n  digitalWrite(pins[2], percent < 0);\n  analogWrite(pins[0], constrain(abs(percent), 0, 100) * 255L / 100);\n}'); return ['for (auto& motor : MOTORS) for (byte pin : motor) pinMode(pin, OUTPUT);']; }, driver = g => g.device('driver', driverOf(['5', '7', '8', '6', '9', '10']));
add('motors', 'step', 'driver', 'драйвер L298N: мотор A ENA %ena IN1 %in1 IN2 %in2 , мотор B ENB %enb IN3 %in3 IN4 %in4', 'the driver L298N: the motor A ENA %ena IN1 %in1 IN2 %in2 , the motor B ENB %enb IN3 %in3 IN4 %in4', { ena: fixed('5', 'pwm'), in1: fixed('7'), in2: fixed('8'), enb: fixed('6', 'pwm'), in3: fixed('9'), in4: fixed('10') }, g => driverOf(['ena', 'in1', 'in2', 'enb', 'in3', 'in4'].map(place => g.field(place)))(g), { device: 'driver' });
const MOTOR = pick(['0', 'A', 'A'], ['1', 'B', 'B']);
add('motors', 'step', 'motor', 'мотор %motor мощность %power % (−100…100)', 'the motor %motor runs at %power % (−100…100)', { motor: MOTOR, power: num(60) }, g => { driver(g); return [`runMotor(${g.field('motor')}, ${g.value('power')});`]; });
add('motors', 'step', 'drive', 'ехать: левый %left % правый %right %', 'drive: left %left % right %right %', { left: num(60), right: num(60) }, g => { driver(g); return [`runMotor(0, ${g.value('left')});`, `runMotor(1, ${g.value('right')});`]; });
add('motors', 'step', 'motorStop', 'остановить моторы', 'stop the motors', {}, g => { driver(g); return ['runMotor(0, 0);', 'runMotor(1, 0);']; });

// ───────── Sound

add('sound', 'step', 'tone', 'звук на пине %pin частотой %frequency Гц', 'a sound of %frequency Hz at the pin %pin', { pin: pin('8'), frequency: num(1000) }, g => [`tone(${g.value('pin')}, ${g.value('frequency')});`]);
add('sound', 'step', 'beep', 'сигнал на пине %pin %frequency Гц %ms мс', 'a signal at the pin %pin %frequency Hz %ms ms', { pin: pin('8'), frequency: num(1000), ms: num(200) }, g => [`tone(${g.value('pin')}, ${g.value('frequency')}, ${g.value('ms')});`]);
add('sound', 'step', 'play', 'сыграть на пине %pin ноту %note %ms мс', 'play the note %note at the pin %pin for %ms ms', { pin: pin('8'), note: { ...NOTE, other: '440' }, ms: num(300) }, g => [`tone(${g.value('pin')}, ${g.field('note')}, ${g.value('ms')});`, `delay(${g.value('ms')});`]);
add('sound', 'step', 'silence', 'выключить звук на пине %pin', 'stop the sound at the pin %pin', { pin: pin('8') }, g => [`noTone(${g.value('pin')});`]);

// ───────── Serial monitor

const serial = g => g.device('begin', () => ['Serial.begin(115200);']);
add('serial', 'step', 'begin', 'монитор порта на скорости %speed', 'the serial monitor at %speed', { speed: pick(...['115200', '9600', '19200', '38400', '57600', '230400'].map(speed => [speed, speed])) }, g => [`Serial.begin(${g.field('speed')});`], { device: 'begin' });
add('serial', 'step', 'print', 'напечатать %text %end', 'print %text %end', { text: text('Hello'), end: pick(['println', 'и новую строку', 'and a new line'], ['print', 'в той же строке', 'in the same line']) }, g => { serial(g); return [`Serial.${g.field('end')}(${g.value('text')});`]; });
add('serial', 'step', 'printPair', 'напечатать %name : %value', 'print %name : %value', { name: name('value'), value: num(0) }, g => { serial(g); return [`Serial.print(${g.quote(g.field('name') + ': ')});`, `Serial.println(${g.value('value')});`]; });
add('serial', 'step', 'sendByte', 'отправить байт %value', 'send the byte %value', { value: num(65) }, g => { serial(g); return [`Serial.write((byte)${g.value('value', UNARY)});`]; });
add('serial', 'flag', 'available', 'в порт что-то пришло', 'something has come to the port', {}, g => { serial(g); return ['Serial.available() > 0', LESS]; });
add('serial', 'value', 'read', 'байт из порта', 'a byte from the port', {}, g => { serial(g); return ['Serial.read()', ATOM]; });
add('serial', 'value', 'readNumber', 'число из порта', 'a number from the port', {}, g => { serial(g); return ['Serial.parseInt()', ATOM]; });
add('serial', 'value', 'readLine', 'строка из порта', 'a line from the port', {}, g => { serial(g); return ["Serial.readStringUntil('\\n')", ATOM]; });

// ───────── Own functions

add('own', 'hat', 'function', 'функция %name ( %inputs ) даёт %type', 'the function %name ( %inputs ) gives %type', { name: name('моя функция'), inputs: name(''), type: pick(['void', 'ничего', 'nothing'], ...TYPES) }, null);
/** The words in the brackets of a function: 'скорость, угол'. */
export const inputsOf = block => String(block?.f?.inputs ?? '').split(',').map(item => item.trim()).filter(Boolean).slice(0, 8);
const call = (b, program) => { const own = program.functions.get(b.f.name); return inputsOf(own); };
const callOf = (ru, en) => ({ isHidden: true, shapeOf: (b, program) => { const inputs = call(b, program); return { ru: inputs.length ? `${ru} ( ${inputs.map((input, i) => `${input} %i${i}`).join(' ')} )` : ru, en: inputs.length ? `${en} ( ${inputs.map((input, i) => `${input} %i${i}`).join(' ')} )` : en, places: { name: { kind: 'function', other: '' }, ...Object.fromEntries(inputs.map((_, i) => [`i${i}`, num(0)])) } }; } });
const calls = g => `${g.functionName()}(${g.inputs().map(place => g.value(place)).join(', ')})`;
add('own', 'step', 'call', 'выполнить %name', 'run %name', { name: { kind: 'function', other: '' } }, g => [`${calls(g)};`], callOf('выполнить %name', 'run %name'));
add('own', 'value', 'callValue', '%name', '%name', { name: { kind: 'function', other: '' } }, g => [calls(g), ATOM], callOf('%name', '%name'));
add('own', 'step', 'return', 'закончить функцию', 'leave the function', {}, () => ['return;'], { isEnd: true });
add('own', 'step', 'returnValue', 'вернуть %value', 'return %value', { value: num(0) }, g => [`return ${g.value('value')};`], { isEnd: true });

/** The pins that the lists of the boards offer. */
const some = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
const PINS = {
    uno: { digital: [...some(0, 13), ...some(0, 5).map(pin => 'A' + pin)], analog: some(0, 5).map(pin => 'A' + pin), pwm: ['3', '5', '6', '9', '10', '11'] },
    nano: { digital: [...some(0, 13), ...some(0, 5).map(pin => 'A' + pin)], analog: some(0, 7).map(pin => 'A' + pin), pwm: ['3', '5', '6', '9', '10', '11'] },
    esp32: { digital: ['0', '2', '4', '5', ...some(12, 19), '21', '22', '23', '25', '26', '27', '32', '33', '34', '35', '36', '39'], analog: [...some(32, 36), '39', '0', '2', '4', ...some(12, 15), '25', '26', '27'], pwm: ['2', '4', '5', ...some(12, 19), '21', '22', '23', '25', '26', '27', '32', '33'] },
    c3: { digital: [...some(0, 10), '20', '21'], analog: some(0, 4), pwm: [...some(0, 10), '20', '21'] },
    pico: { digital: [...some(0, 22), ...some(25, 28)], analog: some(26, 28), pwm: [...some(0, 22), ...some(25, 28)] },
    s3: { digital: [...some(0, 21), ...some(38, 48)], analog: some(1, 20), pwm: [...some(1, 18), '21', ...some(38, 48)] },
};
export const pinsOf = (board, set) => PINS[/s3/.test(board) ? 's3' : /c3/.test(board) ? 'c3' : /pico/.test(board) ? 'pico' : /esp32/.test(board) ? 'esp32' : /nano/.test(board) ? 'nano' : 'uno'][set];

/** How a block looks now: its words and its places; a call of a function has as many places as the function has inputs. */
export function shapeOf(block, program) { const known = BLOCKS[block.type]; return known.shapeOf ? { ...known, ...known.shapeOf(block, program) } : known; }
