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

/** The words that may end what the user is typing. The text is the whole file. */
export function suggest(text, caret) {
    const before = text.slice(0, caret), word = /[A-Za-z_]\w*$/.exec(before)?.[0] ?? '', start = caret - word.length, line = before.slice(before.lastIndexOf('\n') + 1);
    if (paint(line, false).pieces.at(-1)?.[0].match(/is-(comment|text)/)) return null;
    const object = /([A-Za-z_]\w*)\.$/.exec(text.slice(0, start))?.[1], starts = item => item.name.toLowerCase().startsWith(word.toLowerCase()) && item.name !== word;
    if (object) {
        const members = MEMBERS[object] ?? [...new Set([...text.matchAll(new RegExp(`\\b${object}\\.(\\w+)`, 'g'))].map(match => match[1]))];
        const items = members.map(call => ({ name: /^\w+/.exec(call)[0], call, isCall: call.includes('(') })).filter(starts);
        return items.length ? { start, items: items.slice(0, 40) } : null;
    }
    if (word.length < 2) return null;
    const own = new Set(text.match(/[A-Za-z_]\w{2,}/g)); own.delete(word);
    const known = [...Object.entries(WORDS).map(([name, call]) => ({ name, call, isCall: true })), ...Object.keys(MEMBERS).map(name => ({ name, call: name })), ...[...CONSTANTS, ...TYPES, ...KEYWORDS].map(name => ({ name, call: name }))], names = new Set(known.map(item => item.name));
    const items = [...known, ...[...own].filter(name => !names.has(name)).map(name => ({ name, call: name }))].filter(starts);
    items.sort((a, b) => b.name.startsWith(word) - a.name.startsWith(word) || a.name.length - b.name.length || (a.name < b.name ? -1 : 1));
    return items.length ? { start, items: items.slice(0, 40) } : null;
}
