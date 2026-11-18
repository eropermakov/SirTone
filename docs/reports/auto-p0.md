# SIRTONE Auto — P0: состояние подготовки

> Обновлено 2026-11-18. Это не отчёт аппаратной приёмки: он фиксирует только проверяемый код и оставляет реальные iPhone-результаты незаполненными.

| Задача | Код | Автотесты | iPhone | Опубликовано | Доказательство / остаток |
|---|---|---|---|---|---|
| A0.1 Сверка основы | да | n/a | частично из исторического отчёта | нет | `stage/8-mobile` @ `948c436`; текущая линия Auto — `stage/10-auto`; M9.1–M9.13 требуют повторной проверки на устройстве. |
| A0.2 AudioRouteMonitor | да | arm64 Swift build: да | нет | нет | Swift snapshot фиксирует real route `portType`/`uid`/name/reason/generation; нужна матрица BT/USB/AUX/charging на iPhone. |
| A0.3 route-loss и pause intent | да | Rust reducer + arm64 Swift build: да | нет | нет | `Playback` хранит `pausedByUser` и `interruptedBySystem`; route/interruption вызывает system pause. Нужны звонок, Siri, навигатор и loss-route прогоны. |
| A0.4 flags/regression | да | arm64 Swift build: да | нет | нет | Все семь независимых flags существуют и выключены по умолчанию; обычный player не читает их и остаётся прежним. |
| A1.1 reducer fixtures | да | 4/4 + arm64 FFI build | n/a | нет | `cargo test -p sirtone-mobile-ffi auto --lib`; известная машина, неизвестный output, отказ, route-loss, stale generation и manual priority. UniFFI exposes value-only `AutoSession`/`AutoInput`/`AutoReduction`. |

## Что нельзя утверждать сейчас

- P0 не закрыт: нет собранного на iPhone Swift-слоя, замеров debounce/P95 и матрицы AT-01…AT-25.
- Auto не включается для пользователя: отсутствуют feature flags, persisted car profiles, banner и интеграция reducer → Playback.
- CarPlay, Android Auto и Auto Tune Acoustic не реализованы.

## Выполненные проверки

- `cargo test -p sirtone-mobile-ffi auto --lib` — 4 passed.
- `cargo fmt --all -- --check` и `git diff --check` — passed.
- `scripts/wsl-ios.sh core` + `app` — arm64 production `SirTone.app` собран на iPhoneOS SDK 27.1. Перед Swift-сборкой требуется `pnpm --dir apps/desktop build:mobile-viz`, иначе исторический `VizView.swift` не получает свой resource bundle.
- Контекст автомобиля хранит только подтверждённые `AVAudioSessionPortDescription.uid` в `carRouteIDs`; старые `carNames` намеренно больше не участвуют в решении, потому что имя не идентифицирует физическую машину.

## Следующий безопасный шаг

Собрать эту ветку через существующий WSL/xtool путь, поставить на тестовый iPhone и заполнить route-fixtures для: наушников, двух одинаково названных выходов, BT-колонки, машины, USB/DAC, charge-only и abrupt disconnect. До этого `AudioRouteMonitor` остаётся наблюдателем.
