# SIRTONE Auto — техническая спецификация

> Версия 1.1 · 2026-12-05 · нормативная связка: `02_TZ.md` §27.1a, D-187, этап 11 в `13_BACKLOG.md`. Исходное ТЗ владельца сохранено этим документом в исполнимой форме; статус каждой задачи ведётся отдельно: **код / тесты / iPhone / публикация**.

## 1. Граница продукта

Auto — режим iPhone-приложения для офлайн-музыки в автомобиле. Он использует ту же библиотеку, очередь, Playback и «Мой поток». Он не создаёт второй player instance, не перекодирует аудио, не требует GPS или микрофона и не управляет неизвестной магнитолой.

Базовый P1 не включает CarPlay, Android Auto, внешний DSP и Auto Tune Acoustic. CarPlay возможен позднее только с entitlement `com.apple.developer.carplay-audio`; Android Auto — после полноценного Android-клиента.

## 2. Решения владельца

| ID | Решение |
|---|---|
| AUT-DEC-01 | Знакомая подтверждённая машина включается автоматически в рамках ограничений iOS; новая получает предложение. |
| AUT-DEC-02 | Каршеринг — ephemeral-профиль, не сохраняемый по умолчанию. |
| AUT-DEC-03 | Предложить Auto Tune, но не задерживать музыку. |
| AUT-DEC-04 | Автоэкран открывается лишь при foreground и допустимом системном состоянии; Lock Screen не обходится. |
| AUT-DEC-05 | «Мой поток» выбирает подходящее направление интеллектуально и не перестраивает ручную очередь. |
| AUT-DEC-06 | Audio Lab только после базового режима. |

## 3. Сигналы и вход

Источник правды — фактический `AVAudioSession` route: notification, `currentRoute.outputs`, `portType`, `portName`, `uid`, причина изменения и момент наблюдения. `uid`/name — matcher с версией и уверенностью, не абсолютный ID машины. BLE-сканирование не заменяет аудиомаршрут.

| Сила | Сигналы | Действие |
|---|---|---|
| сильный | ручной вход; сохранённый matcher на реальном route; CarPlay route при capability | войти без вопроса согласно policy |
| средний | новый BT/USB audio output; вручную назначенная категория route | один banner только при автомобильных признаках |
| слабый | зарядка, motion, время, location | никогда не включают Auto сами |
| противоречащий | наушники, BT-колонка, charging-only USB, output unavailable | ручная кнопка, без авто-входа |

Стабильность route подтверждается debounce 0,5–1,5 с; окончательное значение задаёт P0 по аппаратным измерениям. На новую сессию допускается один Auto banner и один Auto Tune banner; `Not now` подавляет повторы в сессии.

## 4. Reducer, приоритет и безопасность

`normal → carCandidate → awaitConfirmation | autoActive → autoSuspended → normal`. Playback (`playing`, `paused`, `interrupted`) живёт отдельно. Native callbacks попадают в один Swift actor; каждый route получает `generation_id`, поэтому опоздавший результат не меняет текущую сессию.

Приоритет: (1) Stop/Not now/Auto off, (2) system interruption и безопасный выход, (3) явная поездочная настройка Wave/EQ, (4) профиль известной машины, (5) предложение автоматики, (6) defaults.

Инварианты: одна Auto session; manual pause не снимается автоматикой; ручная очередь не заменяется; новый профиль не повышает уровень выше лимитов; route-loss не запускает динамик iPhone; подписки и play-events не дублируются.

## 5. Профили и данные

`CarProfile { id, kind, display_name?, route_matchers[], autostart_policy, ui_preset, audio_preset, wave_preferences, allow_autotune_suggestion, screen_policy, updated_at }`.

Виды: `personal`, `remembered`, `ephemeral`, `generic`. Ephemeral живёт в памяти; сохранение — только явным действием. Профиль не хранит музыку или копию очереди. SQLite миграции добавляются после сверки существующей схемы: `auto_settings`, `car_profiles`, `car_route_matchers`, ссылки на существующие audio presets и минимальный `auto_session_state`; device IDs остаются локальными и не входят в перенос ПК↔iPhone.

## 6. Playback, interruptions и экран

AudioRouteMonitor подписывается на route и interruption notifications. Он не меняет SQLite и граф напрямую. После loss private route Playback ставится на паузу до безопасного решения; `pausedByUser` и `interruptedBySystem` различаются. Navigation/phone/Siri используют системный mixing, ducking или interruption: Auto не применяет второе приглушение и не слушает микрофон для распознавания речи.

`AutoPlayerView` — слой существующего Playback с крупными transport controls, в двух ориентациях. Он открывается автоматически только в foreground. `UIApplication.isIdleTimerDisabled` допускается исключительно пока AutoView виден и пользователь включил опцию; всегда выключается при background, выходе из Auto, Low Power Mode или thermal restriction. В фоне визуализация не рендерится.

## 7. Wave, звук и Tune

Wave получает сочетание `activity=driving`, `trip_character`, `trip_length_hint`, `bass_preference`, `group_mode`, `preferred_novelty`. Длительность по умолчанию `unknown`; она не выводится из времени движения. Вход Auto сохраняет уже играющую очередь до явного выбора «Мой поток за рулём».

Quick sound отображает Bass/Mid/Treble и субъективные пресеты на существующий EQ/limiter. Положительный EQ компенсируется headroom, изменения идут через ramp/smoothing. Новый route начинает нейтрально: LUFS/limiter остаются, Auto Bass Boost отсутствует.

Auto Tune Quick — только безопасная route/profile/recording-metadata адаптация и ручной EQ, без микрофона и тестового сигнала. Acoustic — отдельный P2: явное действие, permission, parked confirmation, проверка playback/record route и HFP, тихая проба с отменой, broad-only correction, confidence/A-B/rollback. При сомнении результат называется ориентировочным.

## 8. Флаги и контракты

Независимые flags: `auto_core`, `auto_screen`, `auto_wave`, `auto_sound_quick`, `auto_tune_offer`, `auto_tune_acoustic_experimental`, `carplay_adapter`. Отключение не меняет обычное воспроизведение.

Платформенно-нейтральные Rust DTO (точные имена сверяются с текущим FFI): `AudioRouteSnapshot`, `AutoContext`, `AutoDecision`, `AutoSession`, `CarProfile`, `AutoTuneStatus`. Rust возвращает объяснимый plan с reason codes; SwiftUI отображает его; системной аудиосессией владеет Swift.

## 9. Приёмка

P0 фиксирует device/iOS/route/mode/charging/nav state, route generations, underruns и слышимый результат. Матрица P1: AT-01 known BT car; AT-02 unknown speaker; AT-03 new car; AT-04 carshare; AT-05 duplicate names; AT-06 charge-only; AT-07 USB/DAC; AT-08 abrupt route-loss; AT-09 reconnect; AT-10 navigation; AT-11 manual pause + call; AT-12 terminated app; AT-13 background/lock; AT-14 orientation; AT-15 keep-awake; AT-16 long wave; AT-17 quick EQ; AT-18 Tune while moving; AT-19 microphone denied; AT-20 HFP; AT-21 thermal/low battery; AT-22 offline; AT-23 unusual sample rate; AT-24 delete profile; AT-25 24-hour soak.

P1 is accepted only after these requirements are evidenced on real iPhone: no regression of library/Playback/queue; deterministic reducer tests; unknown speaker never becomes a car; carshare leaves no matcher; current queue survives; interruptions do not double-duck or override manual pause; loss of car output never creates loud phone-speaker output; no mandatory network/GPS/microphone; limits of CarPlay and Acoustic are documented.

## 10. Research sources

- **MA-01** Apple, [Responding to audio route changes](https://developer.apple.com/documentation/avfaudio/responding-to-audio-route-changes): current route, reason and previous route; output notifications may arrive off main thread.
- **MA-02** Apple, [Handling audio interruptions](https://developer.apple.com/documentation/avfaudio/handling-audio-interruptions): system resumption is a recommendation, not permission to override a user pause.
- **MA-03** Apple, [routeChangeNotification](https://developer.apple.com/documentation/avfaudio/avaudiosession/routechangenotification): event userInfo and secondary-thread delivery.
- **MA-04** Apple, [isIdleTimerDisabled](https://developer.apple.com/documentation/uikit/uiapplication/isidletimerdisabled): reset it when not strictly necessary; audio continues with a sleeping screen.
- **MA-05** Apple, CarPlay Developer Guide: audio apps need `com.apple.developer.carplay-audio` and use system templates.
- **MA-06** Existing `01d` M51–M56: context signals are confidence inputs, not standalone proof of a vehicle.
