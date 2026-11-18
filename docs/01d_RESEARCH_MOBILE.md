# 01d. Референсы: мобильный Сиртон и хаб (3.0)

> Версия 3.0 · 2026-11-05. Принцип владельца — «не изобретать, копировать»: перед каждой задачей этапа 8 сначала сюда. Источники M1…M46 (свой ряд, чтобы не путать с S1…S126 в `01`/`01c`). Ссылки ТЗ владельца взяты из PDF (проверены владельцем 5.11.2026); лицензии и версии перепроверены через GitHub API и crates.io 2026-11-05. Раздел B проверен поиском 2026-11-05; перед задачами М3–М5 — дополнять по документации, не по памяти.

---

## A. Установка на iPhone без App Store и без Mac

| Инструмент | Что делает | Лицензия / состояние (2026-11-05) | Что берём |
|---|---|---|---|
| xtool [M1, M2] | Кросс-платформенная замена Xcode: собирает SwiftPM в iOS-приложение, подписывает и ставит; Linux/WSL/macOS; есть библиотека `XKit` | MIT · 1.24.0 (26.10.2026) · 14,8 тыс. ★ | Сборка в WSL при разработке (D-138) |
| xtool в WSL с usbipd [M3] | Проброс iPhone в WSL через `usbipd bind/attach --wsl` | статья | Шаги среды разработчика (`mobile/README.md` §9) |
| react-native-xtool [M4] | Что не собирается на Linux: каталоги ресурсов, storyboard, Metal | — | Список ограничений (§9) |
| xlinux [M5] | Сборка SwiftUI и App Intents на Linux, ограничения | GPL-3.0 · v0.5.0 | Только запасной внешний инструмент |
| iloader [M6] | Установщик-мастер на Rust поверх isideload | MIT · 4,5 тыс. ★ | Поток мастера хаба (идея и UX) |
| isideload [M7] | Rust-библиотека установки по Apple ID; использует idevice, apple-codesign | MIT · 0.5.2 (crates.io, 28.10.2026); README: «proper entitlement handling» — TODO | `IosInstaller` (D-139), версия `=` |
| idevice [M8] | Чистый Rust: lockdownd, usbmuxd, RSD, `afc`, `amfi`, `house_arrest`, `misagent`… | MIT · 0.1.68; README: «breaking changes at each point release until 0.2.0» | Связь с телефоном, Режим разработчика (`amfi`), перенос (`afc`) |
| Impactor [M9, M10] | Установщик по Apple ID (`plumesign`); чинил вход в сентябре и дважды в октябре 2026; была утечка 2FA в лог | MIT · v2.7.2 (24.10.2026) | Запасной путь `plumesign`; урок: секреты не в логах |
| AltStore [M11–M14] | Продление **только профилями** (`RefreshAppOperation`); диагностика сети, точка доступа как обход; лимит App ID; работа без компьютера | AGPL-3.0 | Идеи: продление профилями (D-139), сетевые подсказки (MR §10) |
| SideStore [M15] | Самопродление на телефоне; iOS 27 изменила файлы сопряжения | AGPL-3.0 | Идея; риск «обновление iOS ломает сопряжение» |
| SideInstaller [M16, M17] | Самопродление: RPPairing + токен, LocalDevVPN; релиз 1.4.0 | своя лицензия, **запрет коммерческого использования** | Только идея (волна 2, П9) |
| Sideloadly [M18, M19] | Автопродление по Wi-Fi; предупреждает, что экран iPhone должен быть включён | закрытый | Поведение: «подсказка от телефона» хабу (MR §10) |
| Apollo Reborn [M20] | Расширения тратят App ID | — | Лимит 10 App ID: приложение + виджет = 2 |
| NOOP (DX fork) [M21], ai_usage [M22] | Виджет и App Group при подписи бесплатным аккаунтом — работает / обратный опыт | — | П5 и запасной вид виджета |
| idevice tools [M8a] | Эталонная цепочка Wi-Fi для iOS 17+: `remotepairing_lockdown.rs` — запись RPPairing по доверенному кабелю без запроса (`com.apple.dt.remotepairingdeviced.lockdown`); `pair_rsd_ios.rs` — `_remotepairing._tcp` → pair-verify → `createListener` → TLS-PSK + CDTunnel → jktcp → RSD; `rppairing.rs` — то же по кабелю через CoreDeviceProxy (github.com/jkcoxson/idevice, `tools/src`, проверено 2026-11-07) | MIT | П4б: установка по Wi-Fi (`install_app_rsd` из isideload); тот же механизм — П9 |
| iPASide [M23] | Лимит 3 приложений считается на устройство (все бесплатные Apple ID) | — | Ошибка «Занято 3 приложения» |

## B. Плееры на телефоне (проверено 2026-11-05; дополнять перед задачами М3–М5)

| Приложение | Факт (источник) | Что берём |
|---|---|---|
| Apple HIG | Таб-бар — переход между разделами с сохранением навигации каждого раздела; подписи — короткие существительные [M38]. Метаданные Now Playing и команды — через `MPNowPlayingSession`/`MPNowPlayingInfoCenter`, система рисует экран блокировки и Пункт управления сама [M24, M39] | Три вкладки с независимой навигацией; своих «плееров» на системных поверхностях не рисуем (MR §4) |
| Apple Music | Мини-плеер над таб-баром, «Сейчас играет» раскрывается из него — общий приём iOS-плееров; в HIG текста о мини-плеере нет (поиск 2026-11-05) | Раскладка S04/S05; жесты проверяем на iOS 26 вживую (П8) |
| SwiftUI / Apple | `GeometryReader` строит содержимое от доступного размера; `AnyLayout`/`HStackLayout` и `VStackLayout` позволяют менять компоновку без сброса состояния [M57] | Для «Сейчас играет»: портрет — вертикальный, landscape — обложка слева и управление справа; сохраняются один экземпляр перемотки, очереди и доступные имена |
| Яндекс Музыка | «Моя волна» — на главном экране, запуск ещё из карточки исполнителя/альбома и меню трека («Моя волна по треку»); настройки волны — занятие, настроение, характер, язык, сезонные варианты [M40, M41] | Волна первым экраном (S01), «Настроить волну» шторкой (S07, как D-130); «волна по треку» — кандидат в меню трека (волна 2) |
| Spotify | Мобильные детали не проверены; «почему этот трек» и подборки — `01c` | Только то, что уже записано в `01c` |
| Plexamp | Sweet Fades опираются на анализ громкости, не на sonic-анализ; при отсутствии анализа на сервере iOS-клиент анализирует трек на устройстве [M42, M43]; Sweet Fades, gapless и выравнивание громкости — в списке функций [M44] | Автомикс «Мягко» на телефоне — от анализа громкости (дёшево), «Умно» — после П6; анализ на устройстве, если признаков нет (FR-MOB-009) |
| Doppler | Офлайн-плеер своих файлов: импорт из «Файлов» и других приложений (iCloud, Google Drive, NAS), Wi-Fi-перенос через страницу в браузере ПК с кодом на экране телефона, приложение-компаньон для Mac (Wi-Fi/USB), автоимпорт новых файлов; FLAC/MP3/WAV/AAC/M4A [M45, M46] | Импорт S09 и «Входящие» (MR §5); перенос по Wi-Fi с кодом на экране — образец для FR-XFER-004 (волна 2, сопряжение по QR) |

## C. Платформа Apple

| Тема | Факт | Источник |
|---|---|---|
| Now Playing | Экран блокировки, Пункт управления и Динамический остров берут данные из `MPNowPlayingInfoCenter`; своего оформления у плеера нет | [M24], [M25] ответ инженера Apple про Live Activity, [M26] Gizmodo |
| CarPlay | Аудио-приложение в CarPlay — только с entitlement, который Apple выдаёт платному аккаунту разработчика | [M27] |
| Возможности бесплатного аккаунта | Какие capabilities доступны (App Groups, фон и т. д.) | [M28] |
| Импорт файлов | `CFBundleDocumentTypes`, `UIFileSharingEnabled`, `LSSupportsOpeningDocumentsInPlace` | [M29] |
| Оплата Apple Developer из России | Платный аккаунт затруднён | [M30] |
| Доступность Apple из России | Июль 2026: сбои App Store и сайта Apple | [M31] |

## D. Android и сборка

| Тема | Факт | Источник |
|---|---|---|
| Проверка разработчиков Google | С 30.09.2026 — регистрация на сертифицированных устройствах в 4 странах, 2027 — мировая | [M32] |
| Обход через ADB | Установка через ADB освобождена; ручная — «продвинутый путь» с ожиданием 24 ч | [M33] |
| `adb_client` | Чистый Rust, без сервера ADB | MIT · 3.2.3 [M34] |
| `wdi-rs` / libwdi | Установка WinUSB-драйвера; `wdi-rs` — MIT/Apache, libwdi — LGPL-3.0, Zadig — GPL-3.0 | [M35], GitHub `pbatard/libwdi` (Q-27) |
| GitHub Actions | macOS-раннер бесплатен для публичного репозитория; для закрытого — множитель 10 | [M36] |
| Tauri iOS | Сборка iOS только на macOS | [M37] |

## E. Что копируем — сводка

1. **Продление — только профили** (AltStore) → без переустановки и разрыва звука (П3).
2. **Мастер с картинками и «хаб сам замечает шаг»** (iloader, Impactor) → `mobile/README.md` §6.1.
3. **Сеть: точка доступа как обход** (AltStore) → таблица MR §10.
4. **«Подсказка от телефона»** — ответ на предупреждение Sideloadly про спящий iPhone.
5. **Самопродление RPPairing + LocalDevVPN** (SideInstaller, идея) → волна 2.
6. **Навигация Apple Music + волна Яндекс Музыки** → экраны S01…S11.

## F. Обстановка на телефоне: как приложения сами узнают, где человек и что делает (2026-11-08)

| Приложение / API | Что определяет и как | Что берём |
|---|---|---|
| Endel | Шаги в минуту (датчики движения) меняют силу звука; погода за окном, время суток и свет; пульс из «Здоровья» [M51] | Темп и энергия волны от шага; погода и время суток — как на ПК |
| Google Awareness API | Набор «обстановок»: время, место, занятие (идёт, едет, на месте), наушники, погода; условия складываются через И/ИЛИ/НЕ [M52] | Обстановка = несколько сигналов, правило «если все совпали»; наушники как сигнал |
| Samsung Modes and Routines | «За рулём» — по Bluetooth машины или GPS; «Работа»/«Дом» — по Wi-Fi или месту; «Спорт» — по часам [M53] | Машина — по аудиовыходу; дом и работа — по месту, отмечает человек или узнаём по привычке |
| Spotify, режим «В машине» | Включается сам при подключении к Bluetooth машины; отметить свой приёмник как «машину» нельзя — жалоба пользователей [M54] | Автовключение по выходу звука **и** кнопка «Это машина» для любого Bluetooth |
| Apple Core Motion (`CMMotionActivity`) | На месте / идёт / бежит / велосипед / в машине, с уверенностью; «в машине» на низкой уверенности ненадёжно, флаги могут совпадать [M55] | Требуем уверенность ≥ средней и устойчивость несколько минут; «в машине» подтверждаем выходом звука |
| Apple Core Location, посещения (`CLVisit`) | Система сама отмечает «пришёл / ушёл» с грубой точностью; нужно разрешение «Всегда» [M56] | «Всегда» не просим по умолчанию: места учим, пока приложение открыто или играет |

**Вывод.** Сигналы — время суток, погода, движение, выход звука, место. Всё считается на телефоне. Решение — подсказка с отменой, как «Занятие по активному приложению» на ПК (`settingsPlace.activity`), а не жёсткий фильтр.

## G. SIRTONE Auto: маршрут, interruption и CarPlay (2026-11-18)

| Источник | Подтверждённый факт | Что переносим в SirTone |
|---|---|---|
| Apple AVAudioSession route changes [M60] | `routeChangeNotification` сообщает reason и previous route; после добавления устройства надо читать `currentRoute`, после удаления — previous route. Уведомление может прийти на secondary thread. | Единственный источник AudioRouteMonitor — реальный route; callback передаёт snapshot actor-у, не меняет БД/граф. |
| Apple audio interruptions [M61] | Системная рекомендация resume — именно рекомендация; legacy `shouldResume` не отменяет пользовательское решение. | Храним `pausedByUser` отдельно; Auto не начинает после звонка/навигации вопреки паузе. |
| Apple UIApplication idle timer [M62] | Idle timer по умолчанию включён; аудио не обязано держать экран; флаг нужно сбросить, когда он больше не нужен. | keep-awake только для видимого AutoPlayerView и только по opt-in; фон/выход/thermal/Low Power всегда снимают флаг. |
| Apple CarPlay [M63] | Аудио-приложение требует entitlement `com.apple.developer.carplay-audio`; UI строится системными templates. | P3 adapter за feature flag после entitlement; не копируем iPhone-визуал в экран машины. |
| Spotify driving mode, Samsung Modes, Core Motion [M53–M55] | BT и motion — полезные hints, но не надёжная идентичность одной физической машины. | Неизвестное имя `BT AUDIO`, зарядка и движение не дают auto-enter; сохраняемый matcher требует явного подтверждения. |

**Вывод.** Паттерн референсов — route-first, confirmation for ambiguity, одна сессия и системные interruptions. Нельзя подменять реальный output BLE discovery или принимать тестовый сигнал за безопасный default.

## H. Перенос выбранной музыки на телефон (2026-11-08, к Q-38)

| Приложение | Как выбирают, что окажется на телефоне | Что берём |
|---|---|---|
| Finder / iTunes (Mac → iPhone) | «Вся медиатека» или «Выбранные исполнители, альбомы, жанры и плейлисты» со списками по каждой группе; отдельную песню — только через плейлист или «Синхронизировать только отмеченные». Повторная синхронизация докладывает только недостающее, а **снятое с выбора стирает с телефона** [M57] | Два режима «Вся медиатека» / «Выбрать» с теми же четырьмя группами; повтор — только новое. Стирание с телефона не берём (принцип 5) |
| MediaMonkey (ПК → телефон) | «Отправить на» в меню выделенных треков, альбома или плейлиста — разовое копирование; отдельно «список автосинхронизации» по папкам, исполнителям, альбомам и плейлистам [M58] | «На телефон» в контекстном меню трека, альбома, исполнителя, плейлиста и выделения — разовое копирование |
| Plexamp (сервер → телефон) | «Скачать» у альбома и плейлиста; одной песни из альбома нет — частая просьба пользователей; вся медиатека — только обходом через плейлист [M59] | Подтверждает: одна песня нужна, а не только альбом |

**Вывод.** Повтор переноса — только то, чего на телефоне нет. Выбор — по группам, как в Finder, и разово из меню, как в MediaMonkey. С телефона ничего не стираем.

## Источники

M1 https://github.com/xtool-org/xtool · M2 https://github.com/xtool-org/xtool/releases · M3 https://zenn.dev/mnonamer/articles/ios-dev-on-wsl-with-xtool · M4 https://github.com/WillyAntunez/react-native-xtool/releases · M5 https://github.com/cesardev31/xlinux/releases/tag/v0.5.0 · M6 https://github.com/nab138/iloader · M7 https://github.com/nab138/isideload · M8 https://github.com/jkcoxson/idevice · M9 https://github.com/claration/Impactor · M10 https://github.com/claration/impactor/releases · M11 https://github.com/altstoreio/AltStore/blob/main/AltStore/Operations/RefreshAppOperation.swift · M12 https://faq.altstore.io/altstore-classic/troubleshooting-guide · M13 https://faq.altstore.io/altstore-classic/app-ids · M14 https://faq.altstore.io/altstore-classic/no-computer-instructions.md · M15 https://github.com/SideStore/SideStore/issues/1329 · M16 https://github.com/FrizzleM/SideInstaller · M17 https://github.com/FrizzleM/SideInstaller/releases/tag/v1.4.0 · M18 https://sideloadly.io/ · M19 https://sideloadly.io/faq · M20 https://github.com/Apollo-Reborn/Apollo-Reborn · M21 https://github.com/DX23876/noop/releases/tag/v9.3.3-dx-beta · M22 https://github.com/Neoo-Blue/ai_usage · M23 https://newreleases.io/project/github/pwnapplehat/iPASide/release/v1.0.1 · M24 https://developer.apple.com/documentation/mediaplayer/mpnowplayinginfocenter.md · M25 https://developer.apple.com/forums/thread/758469 · M26 https://gizmodo.com/iphone-14-pro-dynamic-island-how-to-use-best-apps-apple-1849571092/6 · M27 https://developer.apple.com/documentation/carplay/requesting-carplay-entitlements.md · M28 https://developer.apple.com/help/account/reference/supported-capabilities-ios · M29 https://developer.apple.com/forums/thread/85942 · M30 https://vc.ru/services/2968860-oplata-apple-developer-program-iz-rossii-s-pomoshchyu-bybit-card · M31 https://istories.media/news/2026/07/20/app-store-i-sait-apple-perestali-otkrivatsya-v-rossii/ · M32 https://developer.android.com/blog/posts/android-developer-verification-rolling-out-to-all-developers-on-play-console-and-android-developer-console · M33 https://www.androidauthority.com/how-to-bypass-android-developer-verification-sideloading-rules-3718002/ · M34 https://awesome.ecosyste.ms/projects/github.com%2Fcocool97%2Fadb_client · M35 https://docs.rs/wdi-rs · M36 https://docs.github.com/en/actions/reference/usage-limits-billing-and-administration · M37 https://v2.tauri.app/jp/distribute/app-store · M38 https://developer.apple.com/design/human-interface-guidelines/tab-bars · M39 https://developer.apple.com/videos/play/wwdc2022/110338 · M40 https://lifehacker.ru/yandeks-muzyka-moya-volna/ · M41 https://t-j.ru/lt-my-vibe-yandex-music/ · M42 https://forums.plex.tv/t/how-to-setup-sweet-fades/813304 · M43 https://forums.plex.tv/t/beta-ios-crossfade-issue-on-new-plexamp/943001 · M44 https://www.plex.tv/hi/blog/free-bird-plexamp-spreads-its-wings-for-every-music-lover/ · M45 https://apps.apple.com/app/id1468459747 · M46 https://brushedtype.co/docs/doppler/iphone-setup-which-option/
- [M47] Apple Music — качество загрузок отдельно от потока, действует на новые загрузки: https://appletoolbox.com/how-to-change-apple-music-download-quality/ (проверено 2026-11-07)
- [M48] Spotify — «Download» в Audio Quality, только для новых загрузок: https://archive.trisomy.org/blog/optimize-spotify-best-settings-for-top-audio-quality-1767647165 (2026-11-07)
- [M49] Plexamp — загрузки перекодируются в Opus 128 (форум Plex): https://forums.plex.tv/t/download-quality-on-ios-sticking-on-128-opus/791945 (2026-11-07)
- [M50] Doppler — встроенной лёгкой копии нет, пользователи держат низкобитрейтную копию медиатеки вручную: https://www.dzombak.com/blog/2021/02/replacing-itunes-music-app-and-itunes-match-and-icloud-music-library/ (2026-11-07)
- [M57] Apple SwiftUI: `GeometryReader`, `AnyLayout` и conditional layouts: https://developer.apple.com/documentation/swiftui/geometryreader , https://developer.apple.com/documentation/swiftui/anylayout (проверено 2026-11-17)
- [M51] Endel — шаги, погода, пульс, время суток: https://endel.zendesk.com/hc/en-us/sections/360003024740-Endel-Info · https://apps.apple.com/ao/story/id1485573652 (проверено 2026-11-08)
- [M52] Google Awareness API — время, место, занятие, наушники, погода; Fence и Snapshot: https://developers.google.com/awareness/overview (2026-11-08)
- [M53] Samsung Modes and Routines — «За рулём» по Bluetooth или GPS, работа и дом по Wi-Fi и месту: https://lowyat.net/2023/297153/modes-and-routines-automates-your-phones-functions-depending-on-when-or-where-you-are · https://www.guidingtech.com/how-to-use-modes-and-routines-on-samsung-galaxy-phones/ (2026-11-08)
- [M54] Spotify «Car mode» сам при Bluetooth машины, свой приёмник отметить нельзя: https://community.spotify.com/t5/iOS-iPhone-iPad/iOS-Car-Mode-mark-3rd-party-blueetoth-receivers-as-Car/m-p/4786940/highlight/true (2026-11-08)
- [M55] CMMotionActivity — уверенность, совпадающие флаги, ненадёжное «в машине»: https://nshipster.com/cmmotionactivity/ · https://developer.apple.com/forums/thread/771915 (2026-11-08)
- [M56] CLVisit — посещения, грубая точность, только «Всегда»: https://developer.apple.com/documentation/corelocation/cllocationmanager/startmonitoringvisits() · https://fabernovel.github.io/2020-06-09/visit-monitoring (2026-11-08)
- [M57] Finder — синхронизация музыки с iPhone, «вся» или «выбранные исполнители, альбомы, жанры, плейлисты»: https://support.apple.com/guide/mac-help/mchlbf6a1fab · отдельные песни только через плейлист: https://discussions.apple.com/thread/255906784 (2026-11-08)
- [M58] MediaMonkey — «Отправить на» и список автосинхронизации: https://forums.sandisk.com/t/easiest-way-to-synch-sansaclip/43547 · https://ventismedia.com/mantis/view.php?id=8804 (2026-11-08)
- [M59] Plexamp — загрузка альбомов и плейлистов, одной песни нет: https://forums.plex.tv/t/feature-request-download-individual-track-instead-of-entire-album/698449 · https://forums.plex.tv/t/download-entire-library-or-playlist-in-plexamp/646153 (2026-11-08)
- [M60] Apple — Responding to audio route changes: https://developer.apple.com/documentation/avfaudio/responding-to-audio-route-changes (проверено 2026-11-18)
- [M61] Apple — Handling audio interruptions: https://developer.apple.com/documentation/avfaudio/handling-audio-interruptions (проверено 2026-11-18)
- [M62] Apple — UIApplication.isIdleTimerDisabled: https://developer.apple.com/documentation/uikit/uiapplication/isidletimerdisabled (проверено 2026-11-18)
- [M63] Apple — CarPlay Developer Guide / entitlement `com.apple.developer.carplay-audio`: https://developer.apple.com/download/files/CarPlay-Developer-Guide.pdf (проверено 2026-11-18)
