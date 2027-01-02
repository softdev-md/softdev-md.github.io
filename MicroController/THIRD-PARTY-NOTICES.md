# Сторонние компоненты

MicrocontrollerStudio использует компоненты других авторов. Каждый из них сохраняет свою лицензию.


## Файлы в репозитории

| Компонент | Версия | Где лежит | Лицензия |
|---|---|---|---|
| [Lucide](https://github.com/lucide-icons/lucide) | 1.96.0 | `src/Presentation/MicrocontrollerStudio.Framework/wwwroot/icons` | ISC, текст ниже; 21 значок деталей в конце файла нарисован для этого проекта |
| [esp32sim](https://github.com/mikroverk/esp32sim) | 0.5.0, ревизия `60e94fc3` | `src/Presentation/MicrocontrollerStudio.Editor/wwwroot/engine/esp32/esp32.wasm` | MIT; коэффициенты АЦП взяты из ESP-IDF, Apache-2.0 |
| ПЗУ ESP32, ESP32-S3 и ESP32-C3 из [esp-rom-elfs](https://github.com/espressif/esp-rom-elfs) | rev300, rev0, rev3 | там же, `*_rom.bin` | Apache-2.0 |
| Загрузчики из [ESP-IDF](https://github.com/espressif/esp-idf) | 5.5.4, для ESP32-C3 ветка release/v5.5 (a45de8ccca1) | там же, `*_bootloader.bin` | Apache-2.0 |
| [picoem](https://github.com/0x4D44/picoem) | ревизия `8e20a82e` | `src/Presentation/MicrocontrollerStudio.Editor/wwwroot/engine/rp2350/rp2350.wasm`, наши правки в `src/Native/rp2350/picoem.patch` | MIT или Apache-2.0, здесь MIT |
| ПЗУ RP2350 из [pico-bootrom-rp2350](https://github.com/raspberrypi/pico-bootrom-rp2350) | | там же, `rp2350_rom.bin` | BSD-3-Clause, текст в той же папке |
| [MuJoCo](https://github.com/google-deepmind/mujoco), пакет `@mujoco/mujoco` | 4.2.0 | `src/Presentation/MicrocontrollerStudio.Editor/wwwroot/engine/mujoco` | Apache-2.0, текст в той же папке |
| Модель Unitree Go2 из [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie) | ревизия `6da8b971` | `src/Presentation/MicrocontrollerStudio.Editor/wwwroot/engine/walker/go2`: формы упрощены и механика дополнена скриптом `tools/go2.mjs` | BSD-3-Clause, HangZhou YuShu Technology (Unitree Robotics), текст в той же папке |
| [Стандартные скетчи Arduino](https://github.com/arduino/arduino-examples) | | `src/Libraries/MicrocontrollerStudio.Circuits/Sketches/sketches.json` | CC0 1.0 |
| Шрифты Inter, JetBrains Mono | Fontsource 6 | `src/Presentation/MicrocontrollerStudio.Editor/wwwroot/fonts` | SIL OFL 1.1, авторы и текст в той же папке |

Движок симуляции (ядро ATmega328P, расчёт цепи, модели деталей) и рисунки деталей написаны для этого проекта. Полные тексты лицензий для ESP32 лежат рядом с файлами, в `engine/esp32/NOTICE.txt`.

Прошивки примеров собраны из скетчей в `tools/sketches` компилятором Arduino. Внутри них ядро [ArduinoCore-avr](https://github.com/arduino/ArduinoCore-avr) (LGPL-2.1) и библиотеки, которые скетч подключает через `#include`. В примере «Робот с ИК-пультом» это [IRremote](https://github.com/Arduino-IRremote/Arduino-IRremote) (MIT).

## Что приложение скачивает само

По кнопке «Установить» приложение скачивает [arduino-cli](https://github.com/arduino/arduino-cli) (GPL-3.0) и пакеты плат с сайтов Arduino и Espressif, а для Raspberry Pi Pico 2 с GitHub: [arduino-pico](https://github.com/earlephilhower/arduino-pico) 6.5.0 (LGPL-2.1) с [компилятором ARM](https://github.com/earlephilhower/pico-quick-toolchain) (GPL-3.0 с исключением для библиотек GCC). Это отдельные программы: в состав приложения они не входят и запускаются как внешние.

## Что ещё лежит в Setup для Windows

Setup ставит рядом с приложением отдельные программы. Приложение запускает их, но не содержит их кода.

| Компонент | Версия | Лицензия | Исходный код |
|---|---|---|---|
| arduino-cli | 1.6.1 | GPL-3.0 | [arduino/arduino-cli](https://github.com/arduino/arduino-cli/tree/v1.6.1) |
| Ядро Arduino AVR | 1.8.8 | LGPL-2.1 | [arduino/ArduinoCore-avr](https://github.com/arduino/ArduinoCore-avr/tree/1.8.8) |
| avr-gcc, binutils, avr-libc | 7.3.0-atmel3.6.1-arduino7 | GPL-3.0 с исключением для библиотек GCC, BSD | [arduino/toolchain-avr](https://github.com/arduino/toolchain-avr) |
| avrdude, dfu-util, ctags и программы поиска плат | как в пакете Arduino | GPL-2.0, GPL-3.0 | [arduino](https://github.com/arduino) |
| Ядро Arduino ESP32 и библиотеки ESP-IDF | 3.3.13 | LGPL-2.1, Apache-2.0 | [espressif/arduino-esp32](https://github.com/espressif/arduino-esp32/tree/3.3.13) |
| Компиляторы Xtensa и RISC-V (GCC) | esp-14.4.0_20261030 | GPL-3.0 с исключением для библиотек GCC | [espressif/crosstool-NG](https://github.com/espressif/crosstool-NG) |
| esptool, mkspiffs, mklittlefs | 5.3.1, 0.2.3, 4.0.2 | GPL-2.0, MIT | [espressif/esptool](https://github.com/espressif/esptool) |
| Библиотеки Arduino | | у каждой своя, текст в её папке | адрес в `library.properties` каждой библиотеки |
| Загрузчик Microsoft Edge WebView2 Runtime | | условия Microsoft | |
| .NET, Windows App SDK | 11, 2 | MIT, условия Microsoft | [dotnet](https://github.com/dotnet) |

Если передаёте Setup другим людям, GPL требует передать или предложить им и исходный код этих программ нужных версий.

## Пакеты NuGet

| Пакет | Лицензия |
|---|---|
| [Ant Design Blazor](https://github.com/ant-design-blazor/ant-design-blazor) | MIT |
| ASP.NET Core, .NET MAUI, Microsoft.Extensions | MIT |
| [Anthropic](https://github.com/anthropics/anthropic-sdk-csharp) (сервер и приложение для Windows) | Apache-2.0 |
| NUnit, NUnit3TestAdapter, Microsoft.NET.Test.Sdk (только тесты) | MIT |

## Lucide

```text
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
