// The language of the sketches: colours for the words of C++ and the words of Arduino with their help.
const KEYWORDS = new Set('alignas alignof asm auto bool break case catch char class const constexpr const_cast continue decltype default delete do double dynamic_cast else enum explicit extern false final float for friend goto if inline int long mutable namespace new noexcept nullptr operator override private protected public register reinterpret_cast return short signed sizeof static static_assert static_cast struct switch template this throw true try typedef typename union unsigned using virtual void volatile while'.split(' '));
const TYPES = new Set('boolean byte word size_t String int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t'.split(' '));

/** The words of Arduino: a name and how it is called. */
export const WORDS = Object.fromEntries(`pinMode(pin, mode)|digitalWrite(pin, HIGH)|digitalRead(pin)|analogRead(A0)|analogWrite(pin, 0…255)|analogReference(DEFAULT)|delay(ms)|delayMicroseconds(us)|millis()|micros()|map(value, fromLow, fromHigh, toLow, toHigh)|constrain(value, low, high)|min(a, b)|max(a, b)|abs(x)|pow(base, exponent)|sq(x)|sqrt(x)|sin(rad)|cos(rad)|tan(rad)|random(max)|randomSeed(seed)|tone(pin, frequency, duration)|noTone(pin)|pulseIn(pin, HIGH, timeout)|shiftOut(data, clock, MSBFIRST, value)|shiftIn(data, clock, MSBFIRST)|attachInterrupt(digitalPinToInterrupt(pin), handler, RISING)|detachInterrupt(interrupt)|digitalPinToInterrupt(pin)|noInterrupts()|interrupts()|bit(n)|bitRead(value, n)|bitWrite(value, n, b)|bitSet(value, n)|bitClear(value, n)|lowByte(value)|highByte(value)|isDigit(c)|isAlpha(c)|isSpace(c)|F("text")|setup()|loop()|yield()|ledcAttach(pin, frequency, bits)|ledcWrite(pin, duty)|analogReadMilliVolts(pin)|analogReadResolution(bits)|touchRead(pin)|xTaskCreatePinnedToCore(task, "name", stack, nullptr, priority, nullptr, core)|vTaskDelay(ticks)|pdMS_TO_TICKS(ms)`.split('|').map(call => [call.slice(0, call.indexOf('(')), call]));
const CONSTANTS = 'HIGH LOW INPUT OUTPUT INPUT_PULLUP INPUT_PULLDOWN LED_BUILTIN CHANGE RISING FALLING MSBFIRST LSBFIRST PI HALF_PI TWO_PI DEG_TO_RAD RAD_TO_DEG DEC HEX OCT BIN PROGMEM A0 A1 A2 A3 A4 A5 A6 A7 NULL'.split(' ');
/** What stands after the dot of the known objects. */
export const MEMBERS = {
    Serial: ['begin(115200)', 'print(value)', 'println(value)', 'printf("format", …)', 'write(byte)', 'available()', 'read()', 'peek()', 'readString()', "readStringUntil('\\n')", 'parseInt()', 'parseFloat()', 'setTimeout(ms)', 'flush()', 'end()'],
    Wire: ['begin()', 'begin(sda, scl)', 'setClock(400000)', 'beginTransmission(address)', 'write(byte)', 'endTransmission()', 'requestFrom(address, count)', 'available()', 'read()'],
    SPI: ['begin()', 'beginTransaction(SPISettings(8000000, MSBFIRST, SPI_MODE0))', 'transfer(byte)', 'endTransaction()', 'end()'],
    EEPROM: ['read(address)', 'write(address, value)', 'update(address, value)', 'get(address, variable)', 'put(address, variable)', 'length()'],
    WiFi: ['begin(ssid, password)', 'status()', 'localIP()', 'RSSI()', 'mode(WIFI_STA)', 'softAP(ssid, password)', 'disconnect()', 'macAddress()'],
};
const API = new Set([...Object.keys(WORDS), ...Object.keys(MEMBERS)]), FIXED = new Set(CONSTANTS);
const TOKEN = /\/\/.*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|\b0[xX][\da-fA-F']+[uUlL]*\b|\b0[bB][01']+[uUlL]*\b|\b\d[\d']*(?:\.\d*)?(?:[eE][+-]?\d+)?[fFuUlL]*|[A-Za-z_]\w*|[^\sA-Za-z_0-9"'/]+|\//g;

/** Cuts a line into pieces: [[class or '', text], …]. The state says whether a comment has begun before the line. */
export function paint(line, isComment) {
    const pieces = []; let at = 0;
    if (isComment) { const end = line.indexOf('*/'); if (end < 0) return { pieces: [['is-comment', line]], isComment: true }; pieces.push(['is-comment', line.slice(0, end + 2)]); at = end + 2; }
    const directive = /^\s*#\s*\w+/.exec(line); if (!at && directive) { pieces.push(['is-directive', directive[0]]); at = directive[0].length; const file = /^\s*<[^>]*>/.exec(line.slice(at)); if (file) { pieces.push(['is-text', file[0]]); at += file[0].length; } }
    TOKEN.lastIndex = at;
    for (let match; (match = TOKEN.exec(line));) {
        const text = match[0], first = text[0];
        if (match.index > at) pieces.push(['', line.slice(at, match.index)]);
        at = match.index + text.length;
        if (text.startsWith('/*') && !(text.length > 3 && text.endsWith('*/'))) { pieces.push(['is-comment', line.slice(match.index)]); return { pieces, isComment: true }; }
        const name = text.startsWith('//') || text.startsWith('/*') ? 'is-comment' : first === '"' || first === "'" ? 'is-text' : /\d/.test(first) ? 'is-number' : KEYWORDS.has(text) ? 'is-keyword' : TYPES.has(text) ? 'is-type' : FIXED.has(text) ? 'is-constant' : API.has(text) ? 'is-api' : /\w/.test(first) && line[at] === '(' ? 'is-call' : '';
        pieces.push([name, text]);
    }
    if (at < line.length) pieces.push(['', line.slice(at)]);
    return { pieces, isComment: false };
}

/** What the objects of the libraries can do, by their types. A type stands before the name of an object where it is declared. */
export const TYPE_MEMBERS = Object.fromEntries(`Servo: attach(pin), attach(pin, minUs, maxUs), write(angle), writeMicroseconds(us), read(), readMicroseconds(), attached(), detach()
LiquidCrystal: begin(columns, rows), print(text), setCursor(column, row), clear(), home(), write(symbol), createChar(number, picture), cursor(), noCursor(), blink(), noBlink(), display(), noDisplay(), scrollDisplayLeft(), scrollDisplayRight()
LiquidCrystal_I2C: init(), backlight(), noBacklight(), print(text), setCursor(column, row), clear(), home(), write(symbol), createChar(number, picture), cursor(), noCursor(), blink(), noBlink()
DHT: begin(), readTemperature(), readHumidity(), computeHeatIndex(temperature, humidity, isFahrenheit)
Adafruit_SSD1306: begin(SSD1306_SWITCHCAPVCC, 0x3C), display(), clearDisplay(), setCursor(x, y), setTextSize(size), setTextColor(color), print(text), println(text), drawPixel(x, y, color), drawLine(x0, y0, x1, y1, color), drawRect(x, y, width, height, color), fillRect(x, y, width, height, color), drawCircle(x, y, radius, color), fillCircle(x, y, radius, color), drawTriangle(x0, y0, x1, y1, x2, y2, color), fillTriangle(x0, y0, x1, y1, x2, y2, color), drawBitmap(x, y, picture, width, height, color), invertDisplay(isInverted), width(), height()
Adafruit_ILI9341: begin(), fillScreen(color), setRotation(turn), setCursor(x, y), setTextSize(size), setTextColor(color, background), print(text), println(text), drawPixel(x, y, color), drawLine(x0, y0, x1, y1, color), drawRect(x, y, width, height, color), fillRect(x, y, width, height, color), drawCircle(x, y, radius, color), fillCircle(x, y, radius, color), color565(red, green, blue), width(), height()
Adafruit_NeoPixel: begin(), show(), clear(), setBrightness(0…255), setPixelColor(pixel, color), setPixelColor(pixel, red, green, blue), fill(color, first, count), Color(red, green, blue), ColorHSV(hue, saturation, value), gamma32(color), numPixels(), getPixelColor(pixel)
NewPing: ping(), ping_cm(), ping_in(), ping_median(count), convert_cm(us)
PID: SetMode(AUTOMATIC), Compute(), SetTunings(kp, ki, kd), SetOutputLimits(low, high), SetSampleTime(ms), SetControllerDirection(DIRECT)
Stepper: setSpeed(rpm), step(steps)
Adafruit_MPU6050: begin(), getEvent(&acceleration, &gyro, &temperature), setAccelerometerRange(MPU6050_RANGE_8_G), setGyroRange(MPU6050_RANGE_500_DEG), setFilterBandwidth(MPU6050_BAND_21_HZ)
IRrecv: enableIRIn(), decode(), decode(&results), resume()
File: print(value), println(value), write(byte), read(), available(), close(), size(), seek(position), position(), readStringUntil('\\n'), name(), isDirectory(), openNextFile()
PubSubClient: setServer(host, port), setCallback(function), connect(client), connect(client, user, password), connected(), publish(topic, text), subscribe(topic), loop(), state()
WiFiClient: connect(host, port), connected(), available(), read(), readStringUntil('\\n'), print(value), println(value), stop()
WiFiServer: begin(), available(), accept()
WebServer: begin(), on(path, handler), send(code, type, text), arg(name), hasArg(name), handleClient(), uri(), method()
HTTPClient: begin(address), GET(), POST(text), getString(), addHeader(name, value), end()
Preferences: begin(name, isReadOnly), getInt(key, other), putInt(key, value), getFloat(key, other), putFloat(key, value), getString(key, other), putString(key, value), getBool(key, other), putBool(key, value), remove(key), clear(), end()
HardwareSerial: begin(speed), begin(speed, SERIAL_8N1, rx, tx), print(value), println(value), write(byte), available(), read(), peek(), flush(), end()
SoftwareSerial: begin(speed), print(value), println(value), write(byte), available(), read(), listen()
String: length(), charAt(index), substring(from, to), indexOf(text), lastIndexOf(text), toInt(), toFloat(), trim(), toUpperCase(), toLowerCase(), replace(old, new), startsWith(text), endsWith(text), equals(text), concat(value), c_str()`.split('\n').map(line => { const at = line.indexOf(': '); return [line.slice(0, at), line.slice(at + 2).match(/\w+\([^)]*\)/g)]; }));
TYPE_MEMBERS.DHT_Unified = TYPE_MEMBERS.DHT; TYPE_MEMBERS.Serial1 = TYPE_MEMBERS.HardwareSerial;

/** The type of a declared object, when it is one of the known types. */
const typeOf = (text, name) => { for (const match of text.matchAll(new RegExp(`\\b([A-Za-z_]\\w*)\\s*[&*]?\\s+[&*]?(?:\\w+(?:\\([^;]*\\)|\\[[^\\]]*\\])?\\s*,\\s*)*${name}\\b`, 'g'))) if (Object.hasOwn(TYPE_MEMBERS, match[1])) return match[1]; };
const membersOf = (text, name) => MEMBERS[name] ?? (/^Serial[12]$/.test(name) ? TYPE_MEMBERS.HardwareSerial : TYPE_MEMBERS[typeOf(text, name)]);

/** The functions that the text itself has: their names and how they are called. */
const ownCalls = text => [...text.matchAll(/^[ \t]*(?!(?:else|return|new|case|goto|throw)\b)[A-Za-z_][\w:<>]*(?:[ \t]+[A-Za-z_][\w:<>]*)*[ \t*&]+([A-Za-z_]\w*)[ \t]*\(([^(){};]*)\)\s*(?:const\s*)?\{/gm)].filter(match => !KEYWORDS.has(match[1])).map(match => [match[1], `${match[1]}(${match[2].replace(/\s+/g, ' ').trim()})`]);

/** Blanks the comments and the texts in quotes, so that their brackets and commas do not count. Every letter stays in its place. */
const bare = text => text.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/g, piece => piece.replace(/[^\n]/g, '_'));

/** The call whose arguments the user writes: { start, name, calls: [[text, …], …], index }; the start is the place of its name. */
export function argumentsAt(text, caret) {
    const from = Math.max(0, caret - 4000), before = bare(text.slice(from, caret)); let depth = 0, index = 0;
    if (/\/\/_*$/.test(before)) return null;
    for (let i = before.length - 1; i >= 0; i--) {
        const letter = before[i];
        if (')]}'.includes(letter)) depth++;
        else if (letter === ';' && !depth || letter === '{' && !depth) return null;
        else if ('([{'.includes(letter)) {
            if (depth) { depth--; continue; }
            const name = /(?:([A-Za-z_]\w*)\s*(?:\.|->)\s*)?([A-Za-z_]\w*)\s*$/.exec(before.slice(0, i)); if (letter !== '(' || !name) return null;
            // A declaration such as `void blink(int pin` is not a call.
            if (!name[1] && /[A-Za-z_]\w*[\s*&]+$/.test(before.slice(0, name.index).split('\n').at(-1)) && !/\b(return|else|case)\s+$/.test(before.slice(0, name.index))) return null;
            const calls = name[1] ? (membersOf(text, name[1]) ?? []).filter(call => call.startsWith(name[2] + '(')) : [...ownCalls(text).filter(([own]) => own === name[2]).map(([, call]) => call), ...Object.hasOwn(WORDS, name[2]) ? [WORDS[name[2]]] : []];
            const lists = calls.map(call => splitArguments(call.slice(name[2].length + 1, -1))).filter(list => list.length);
            return lists.length ? { start: from + name.index + name[0].search(/\w+\s*$/), name: name[2], calls: lists, index } : null;
        }
        else if (letter === ',' && !depth) index++;
    }
    return null;
}
function splitArguments(text) { const list = []; let depth = 0, from = 0; for (let i = 0; i <= text.length; i++) { const letter = text[i]; if ('([{<'.includes(letter ?? '-')) depth++; else if (')]}>'.includes(letter ?? '-')) depth--; else if ((letter === ',' || i === text.length) && !depth) { const item = text.slice(from, i).trim(); if (item) list.push(item); from = i + 1; } } return list; }

/** Puts the lines in order: the indent by the brackets and the spaces around the signs. The number of the lines stays, so the breakpoints stay too. */
export function format(text) {
    // What must not change goes away for the time of the work: comments, texts, raw texts.
    const kept = [], keep = piece => { kept.push(piece); return `\u0001${kept.length - 1}\u0002`; }, isNote = index => /^\/[/*]/.test(kept[index]);
    const lines = text.replace(/\r\n?/g, '\n').replace(/R"([^()\\\s]{0,16})\([\s\S]*?\)\1"|\/\/(?:\\\n|[^\n])*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"?|(?<!\b\d[\w']*)'(?:\\.|[^'\\\n])*'?/g, keep).split('\n');
    const open = [], result = []; let isMacro = false, hangs = 0, isOpenLine = false, isSwitch = false;
    for (const source of lines) {
        if (isMacro) { isMacro = /\\\s*$/.test(source); result.push(source.trimEnd()); continue; }
        let line = source.trim(); if (!line) { result.push(''); continue; }
        if (line[0] === '#') { isMacro = line.endsWith('\\'); result.push(line); continue; }
        line = tidy(line); const number = result.length, code = line.replace(/\u0001(\d+)\u0002/g, (_, index) => isNote(+index) ? '' : '_').trim();
        const around = open.slice(0, Math.max(0, open.length - (/^[)\]}]+/.exec(code)?.[0].length ?? 0))), block = around.at(-1), isCase = /^(case\b[^?]*|default\s*):/.test(code), isAccess = /^(public|private|protected)\s*:/.test(code);
        const isContinued = block?.letter !== '(' && code[0] !== '{' && (isOpenLine || /^(?:[?:.=]|&&|\|\||<<|\+(?!\+))/.test(code));
        const depth = around.reduce((sum, item) => sum + item.step, 0) - (block?.isSwitch && isCase || isAccess ? 1 : 0) + (code && code[0] !== '{' ? hangs + (isContinued ? 2 : 0) : 0);
        result.push(INDENT.repeat(Math.max(0, depth)) + line); if (!code) continue;
        for (let i = 0; i < code.length; i++) {
            const letter = code[i], here = open.filter(item => item.number === number);
            // The brackets that open in one line make one step; a block inside of them makes its own.
            if (letter === '{') { const ofSwitch = /\bswitch\b[^{;]*$/.test(code.slice(0, i)) || i === 0 && isSwitch; for (const item of here) if (item.letter !== '{') item.step = 0; open.push({ letter, number, isSwitch: ofSwitch, step: ofSwitch ? 2 : here.some(item => item.letter === '{') ? 0 : 1 }); }
            else if (letter === '(' || letter === '[') open.push({ letter: '(', number, step: here.some(item => item.letter !== '{') ? 0 : 2 });
            else if (')]}'.includes(letter)) open.pop();
        }
        const isInside = open.at(-1)?.letter === '('; isSwitch = /\bswitch\b[^{;]*$/.test(code); isOpenLine = !isInside && /(?:[=+\-*/%&|?<]|\breturn)$/.test(code) && !/(?:\+\+|--)$/.test(code);
        if (!isInside && !isOpenLine) hangs = /^(?:\}\s*)?(?:else\s+)?(?:if|for|while)\b.*\)$|^(?:\}\s*)?else$|^do$/.test(code) ? hangs + 1 : 0;
    }
    return result.join('\n').replace(/\u0001(\d+)\u0002/g, (_, index) => kept[index]);
}
const INDENT = '  ';
/** The spaces of a line. Spaces are only put between the words and the signs, so the meaning stays the same. */
function tidy(line) {
    return line
        .replace(/\b(if|for|while|switch)\(/g, '$1 (')
        .replace(/,(?=[^\s])/g, ', ')
        .replace(/\)\{/g, ') {').replace(/\b(else|do|try)\{/g, '$1 {').replace(/\}(else|while|catch)\b/g, '} $1')
        .replace(/(\boperator\s*|\[)?\s*(<<=|>>=|==|!=|<=|>=|&&|\|\||\+=|-=|\*=|\/=|%=|&=|\|=|\^=|=)\s*(?=(.?))/g, (whole, before, sign, next) => before || next === ']' || next === ')' || /^\s*$/.test(whole) ? whole : ` ${sign} `)
        .replace(/;(?=[^\s;)])/g, '; ').trim();
}

/** The words that may end what the user is typing. The text is the whole file. */
export function suggest(text, caret) {
    const before = text.slice(0, caret), word = /[A-Za-z_]\w*$/.exec(before)?.[0] ?? '', start = caret - word.length, line = before.slice(before.lastIndexOf('\n') + 1);
    if (paint(line, false).pieces.at(-1)?.[0].match(/is-(comment|text)/)) return null;
    const object = /([A-Za-z_]\w*)\.$/.exec(text.slice(0, start))?.[1], starts = item => item.name.toLowerCase().startsWith(word.toLowerCase()) && item.name !== word;
    if (object) {
        const members = membersOf(text, object) ?? [...new Set([...text.matchAll(new RegExp(`\\b${object}\\.(\\w+)`, 'g'))].map(match => match[1]))];
        const items = members.map(call => ({ name: /^\w+/.exec(call)[0], call, isCall: call.includes('(') })).filter(starts);
        return items.length ? { start, items: items.slice(0, 40) } : null;
    }
    if (word.length < 2) return null;
    const own = new Set(text.match(/[A-Za-z_]\w{2,}/g)); own.delete(word);
    const known = [...[...ownCalls(text), ...Object.entries(WORDS)].map(([name, call]) => ({ name, call, isCall: true })), ...Object.keys(MEMBERS).map(name => ({ name, call: name })), ...[...CONSTANTS, ...TYPES, ...KEYWORDS].map(name => ({ name, call: name }))], names = new Set(known.map(item => item.name));
    const items = [...known, ...[...own].filter(name => !names.has(name)).map(name => ({ name, call: name }))].filter(starts);
    items.sort((a, b) => b.name.startsWith(word) - a.name.startsWith(word) || a.name.length - b.name.length || (a.name < b.name ? -1 : 1));
    return items.length ? { start, items: items.slice(0, 40) } : null;
}
