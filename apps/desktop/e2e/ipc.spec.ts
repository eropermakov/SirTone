import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

/**
 * T0.11: the UI against a mocked Tauri bridge (mockIPC approach, docs/08 §2). The page runs the
 * real generated `bindings.ts` code: `app_bootstrap` hydration, commands, typed events, error toast.
 */
async function mockTauri(page: Page) {
  await page.addInitScript(() => {
    type Cb = (payload: unknown) => void;
    const callbacks = new Map<number, Cb>();
    const listeners = new Map<string, number[]>();
    let nextId = 1;
    const calls: Array<{ cmd: string; args: unknown }> = [];
    const unknown: string[] = [];
    const settings = {
      appearance: { theme: "dark", accent: { source: "preset", preset: "blue", custom: null } },
      playback: { volume: 0.5 },
      onboarding: { done: true, tips_seen: true },
    };
    const w = window as unknown as Record<string, unknown>;
    w.isTauri = true;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    w.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { windowLabel: "main", label: "main" },
      },
      transformCallback: (cb: Cb) => {
        const id = nextId++;
        callbacks.set(id, cb);
        return id;
      },
      unregisterCallback: (id: number) => callbacks.delete(id),
      convertFileSrc: (p: string) => p,
      invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
        calls.push({ cmd, args });
        const over = (w.__mockOverride as Record<string, (a: unknown) => unknown> | undefined)?.[
          cmd
        ];
        if (over) return over(args);
        switch (cmd) {
          case "plugin:event|listen": {
            const ids = listeners.get(args.event as string) ?? [];
            ids.push(args.handler as number);
            listeners.set(args.event as string, ids);
            return args.handler;
          }
          case "plugin:event|unlisten":
            return null;
          case "library_status":
            return (
              w.__mockLibrary ?? {
                root: null,
                defaultRoot: "D:/Music",
                tracks: 0,
                artists: 0,
                albums: 0,
                unknown: 0,
                durationSec: 0,
                bytes: 0,
                importing: false,
                offline: false,
                goneQuestion: null,
              }
            );
          case "spaces_list":
            return [];
          case "diagnostics_status":
            return {
              installationId: "00000000-0000-4000-8000-000000000001",
              sessionId: "00000000-0000-4000-8000-000000000002",
              previousUncleanShutdown: false,
            };
          case "diagnostics_export":
            return {
              reportId: "00000000-0000-4000-8000-000000000003",
              path: "C:/Temp/sirtone-report.zip",
              truncated: false,
            };
          case "diagnostics_reset":
            return {
              installationId: "00000000-0000-4000-8000-000000000099",
              sessionId: "00000000-0000-4000-8000-000000000002",
              previousUncleanShutdown: false,
            };
          case "feedback_submit":
            return {
              referenceId: "00000000-0000-4000-8000-000000000004",
              reportId: "00000000-0000-4000-8000-000000000003",
            };
          case "app_bootstrap":
            return {
              version: "0.1.2",
              settings,
              // A test that needs a collection sets `__mockLibrary` before the page loads.
              library: w.__mockLibrary ?? null,
              playback: {
                state: "playing",
                title: "Mock track",
                positionMs: 61000,
                durationMs: 200000,
                volume: 0.5,
              },
            };
          case "ui_sound":
            return null;
          case "playback_snapshot":
            return { state: "playing", title: "Mock track", volume: 0.5, signal: null };
          case "settings_get":
            return settings;
          case "settings_patch": {
            const patch = args.patch as {
              appearance?: Record<string, unknown>;
              wave?: Record<string, unknown>;
            };
            Object.assign(settings.appearance, patch.appearance ?? {});
            if (patch.wave) {
              const s = settings as unknown as { wave?: Record<string, unknown> };
              s.wave = { ...(s.wave ?? {}), ...patch.wave };
            }
            return settings;
          }
          case "hotkeys_status":
          case "playlists_list":
          case "never_list":
          case "viz_videos":
            return [];
          case "autostart_available":
            return false;
          case "wave_season_card":
            return "preWinter";
          case "viz_start":
            return 1;
          case "viz_stop":
            return null;
          case "queue_get":
            return {
              items: [],
              position: 0,
              repeat: "off",
              shuffle: false,
              autoplay: null,
              playlist: null,
            };
          case "track_tags":
            return [];
          // Screens with a collection ask; without data the UI shows its fallbacks.
          case "track_feedback":
          case "viz_colors":
          case "artist_suggestions":
          case "collection_artists":
          case "collection_albums":
          case "storage_info":
          case "duplicates_count":
            throw { code: "NotFound", retryable: false, details: null };
          case "wave_start":
            return {
              status: "ok",
              data: { queued: 5, relaxed: [], noPopularity: false, few: false },
            };
          case "wave_composition":
            return {
              season: "autumn",
              daypart: "evening",
              weather: "rain",
              event: null,
              eventDays: 0,
              off: { season: false, context: false, event: false, taste: false },
            };
          case "wave_set_off":
            return null;
          case "collection_genres":
            return [{ key: "rock", name: "Rock", tracks: 3 }];
          case "search_history_list":
            return [{ query: "Моя Мишель", searchedAt: 1_700_000_000_000 }];
          case "search_history_record":
          case "search_history_remove":
          case "search_history_clear":
            return null;
          case "search_discoveries":
            return {
              recentAlbums: [
                { id: 4, title: "Недавний альбом", artist: "Исполнитель", cover: null },
              ],
              forgottenTracks: [
                {
                  id: 5,
                  title: "Забытый трек",
                  artists: "Исполнитель",
                  album: null,
                  durationMs: 180000,
                  albumId: null,
                  artistId: 5,
                },
              ],
              randomTrack: {
                id: 6,
                title: "Случайный трек",
                artists: "Исполнитель",
                album: null,
                durationMs: 180000,
                albumId: null,
                artistId: 6,
              },
              albumOfDay: { id: 7, title: "Альбом дня", artist: "Исполнитель", cover: null },
            };
          case "collection_tracks": {
            // «Все треки» (D-127): two keyset pages by title, as Rust sends them.
            const row = (
              id: number,
              title: string,
              artists: string,
              album: string | null,
              s: number,
            ) => ({
              id,
              title,
              artists,
              album,
              durationMs: s * 1000,
              albumId: album ? id : null,
              artistId: id,
            });
            return args.after == null
              ? {
                  rows: [row(3, "Арфа", "Яблоко", "Сад", 240), row(1, "Берег", "Бриз", null, 95)],
                  next: { key: "берег", id: 1 },
                }
              : { rows: [row(2, "Вьюга", "Аврора", "Зима", 180)], next: null };
          }
          case "play_tracks":
            return null;
          case "bt_devices":
            return [
              { name: "WH-1000XM4", connected: false, endpoints: ["{bt-1}"] },
              { name: "JBL Flip", connected: true, endpoints: ["{dev-2}"] },
            ];
          case "bt_set":
            return true;
          case "bt_open_settings":
            return null;
          case "library_pick_folder":
            return "E:/Export";
          case "export_start":
            return { files: 3, bytes: 300 };
          case "export_cancel":
            return null;
          case "legal_notices":
            return {
              rust: 400,
              js: 25,
              sections: [
                {
                  title: "Шрифт Geologica",
                  license: "SIL Open Font License 1.1",
                  items: [],
                  text: "SIL OPEN FONT LICENSE Version 1.1",
                },
                { title: "MIT", license: "MIT", items: ["serde 1.0"], text: "MIT License text" },
              ],
            };
          case "audio_devices":
            return [
              { id: "{dev-1}", name: "Динамики (Realtek)", isDefault: true },
              { id: "{dev-2}", name: "Наушники USB", isDefault: false },
            ];
          case "wave_query_count":
            return { tracks: 12, relaxed: false };
          case "wave_by":
            return null;
          case "wave_context_name":
            return {
              daypart: "evening",
              weather: "snow",
              season: "autumn",
              nextAt: Date.now() + 3_600_000,
            };
          case "event_offer":
            return (
              (window as unknown as Record<string, unknown>).__mockEvent ?? {
                id: null,
                daysToPeak: 0,
                strong: false,
                atmospheric: false,
              }
            );
          case "event_answer":
          case "event_refresh":
            return null;
          case "event_list":
            return [
              { id: "halloween", group: "secular", enabled: true, offReason: null },
              {
                id: "first_snow",
                group: "micro_weather",
                enabled: false,
                offReason: "declined_3x",
              },
            ];
          case "weather_get":
            return {
              class: null,
              tempC: null,
              isDay: true,
              drift: 0,
              intensity: 0,
              fetchedAt: null,
              fresh: false,
            };
          case "city_search":
            // typedError wraps the bare answer itself.
            return [{ name: "Москва", country: "Россия", admin: "Москва", lat: 55.75, lon: 37.62 }];
          case "sleep_start":
          case "focus_start":
            return null;
          case "sleep_status":
            return { phase: "off", kind: null, remainingMs: 0, tracksLeft: null };
          case "focus_status":
            return { phase: "off", remainingMs: 0, segmentMs: 0, paused: false, today: 0 };
          case "sleep_caps":
            return { hibernate: true, modernStandby: true };
          case "fx_sources":
            return { season: "snow", weather: null, event: null, drift: 0, intensity: 0 };
          case "theme_state":
            return {
              id: "autumn",
              card: "preWinter",
              source: "season",
              seed: "#b2a832",
              viz: ["#b2a832", "#8f7a52", "#5a4a6c"],
              cover_variant: "autumn",
              effect: "leaves",
            };
          case "analysis_progress":
            return { done: 0, total: 0, paused: false };
          case "update_status":
            return { current: "0.1.2", justUpdated: null, notes: null };
          case "phones_list":
            // A test that needs phones sets `__mockPhones` before the page loads.
            return w.__mockPhones ?? { phones: [], appleService: true };
          case "phone_account":
            return (
              w.__mockPhoneAccount ?? {
                appleId: null,
                signedIn: false,
                loginUntilMs: null,
                installedAtMs: null,
                package: true,
              }
            );
          case "phone_pick_lists":
            return {
              artists: [
                { id: 7, key: null, name: "Кино", detail: null, tracks: 12 },
                { id: 8, key: null, name: "Аквариум", detail: null, tracks: 5 },
              ],
              albums: [{ id: 3, key: null, name: "Звезда", detail: "Кино", tracks: 11 }],
              genres: [{ id: 0, key: "rock", name: "Rock", detail: null, tracks: 3 }],
              playlists: [],
            };
          case "phone_selection_size":
            return { tracks: 12, bytes: 400 * 1024 ** 2, durationSec: 2_400 };
          case "phone_has_app":
            return w.__mockHasApp ?? false;
          case "phone_apple_login": {
            // Asks for a code through the channel; «111111» is wrong once, anything else passes.
            const ch = callbacks.get((args.asks as { id: number }).id);
            let index = 0;
            let retry = false;
            for (;;) {
              ch?.({ message: { sms: false, retry }, index: index++ });
              const seen = calls.filter((c) => c.cmd === "phone_apple_2fa").length;
              const reply = await new Promise<{ kind: string; code?: string }>((resolve) => {
                const id = window.setInterval(() => {
                  const answers = calls.filter((c) => c.cmd === "phone_apple_2fa");
                  if (answers.length > seen) {
                    window.clearInterval(id);
                    const last = (answers[answers.length - 1] as { args: unknown }).args as {
                      reply: { kind: string; code?: string };
                    };
                    resolve(last.reply);
                  }
                }, 20);
              });
              if (reply.kind === "abort")
                throw { code: "AppleLogin", retryable: false, details: null };
              if (reply.kind === "code" && reply.code !== "111111") return null;
              retry = true;
            }
          }
          case "phone_apple_2fa":
          case "phone_forget":
            return null;
          case "phone_send": {
            const ch = callbacks.get((args.progress as { id: number }).id);
            for (const [index, fraction] of [0, 0.5, 1].entries()) {
              ch?.({ message: { fraction }, index });
              await new Promise((r) => setTimeout(r, 30));
            }
            return w.__mockSendAlready
              ? { tracks: 0, missing: 0, already: true }
              : { tracks: 118, missing: 0, already: false };
          }
          case "phone_pull": {
            const ch = callbacks.get((args.progress as { id: number }).id);
            for (const [index, fraction] of [0, 0.4, 1].entries()) {
              ch?.({ message: { fraction }, index });
              await new Promise((r) => setTimeout(r, 30));
            }
            return { tracks: 120, newTracks: 2, plays: 10, marks: 1, playlists: 0 };
          }
          case "phone_install": {
            if (w.__mockInstallError) throw w.__mockInstallError;
            const ch = callbacks.get((args.progress as { id: number }).id);
            for (const [index, fraction] of [0, 0.3, 0.6, 1].entries()) {
              ch?.({ message: { fraction }, index });
              await new Promise((r) => setTimeout(r, 30));
            }
            return null;
          }
          case "playback_toggle":
          case "playback_seek":
          case "playback_set_volume":
          case "playback_next":
          case "playback_prev":
          case "window_set_theme":
          case "import_cancel":
          case "library_confirm_missing":
          case "library_dismiss_question":
            return null;
          default:
            // An unmocked command fails loudly with its name (a silent `undefined` once cost
            // a 30 s timeout far from the cause).
            unknown.push(cmd);
            throw new Error(`mock: unknown command ${cmd}`);
        }
      },
    };
    w.__mock = {
      unknown,
      calls,
      emit: (event: string, payload: unknown) => {
        for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, id: 0, payload });
      },
    };
  });
}

const calls = (page: Page, cmd: string) =>
  page.evaluate(
    (c) =>
      (
        window as unknown as { __mock: { calls: Array<{ cmd: string; args: unknown }> } }
      ).__mock.calls.filter((x) => x.cmd === c),
    cmd,
  );
const emit = (page: Page, event: string, payload: unknown) =>
  page.evaluate(
    ([e, p]) =>
      (window as unknown as { __mock: { emit: (e: unknown, p: unknown) => void } }).__mock.emit(
        e,
        p,
      ),
    [event, payload] as const,
  );

test.afterEach(async ({ page }) => {
  const unknown = await page.evaluate(
    () => (window as unknown as { __mock?: { unknown: string[] } }).__mock?.unknown ?? [],
  );
  expect(unknown, "commands the mock does not know").toEqual([]);
});

test("bootstrap hydrates settings and the player in one call", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  const footer = page.locator("footer");
  await expect(footer.getByText("Mock track")).toBeVisible();
  await expect(footer.locator(".t-timecode").first()).toHaveText("1:01");
  await expect(footer.locator(".t-timecode").last()).toHaveText("−2:19");
  await expect(footer.getByRole("button", { name: "Пауза" })).toBeEnabled();
  await expect(page.locator("html")).toHaveAttribute("data-accent", "blue");
  expect(await calls(page, "app_bootstrap")).toHaveLength(1);
  const theme = await calls(page, "window_set_theme");
  expect(theme.at(-1)?.args).toEqual({ dark: true, palette: null });
});

test("feedback opens a mail draft and exports diagnostics only with consent", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByRole("button", { name: "Сообщить об ошибке" }).click();
  const dialog = page.getByRole("dialog", { name: "Обратная связь" });
  const description = "Выход звука пропал после переключения устройства\nA+B & C?";
  await dialog.locator("textarea").fill(description);
  await dialog.getByRole("switch", { name: "Приложить технический отчёт" }).click();
  await page.evaluate(() => {
    (window as unknown as { __mockOverride: Record<string, () => never> }).__mockOverride = {
      diagnostics_export: () => {
        throw { code: "Internal", retryable: false, details: null };
      },
    };
  });
  await dialog.getByRole("button", { name: "Открыть письмо" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.locator("textarea")).toHaveValue(description);
  await page.evaluate(() => {
    delete (window as unknown as { __mockOverride?: unknown }).__mockOverride;
  });
  await dialog.getByRole("button", { name: "Открыть письмо" }).click();
  await expect(dialog.getByRole("status")).toContainText("C:/Temp/sirtone-report.zip");
  const href = await dialog
    .getByRole("link", { name: "Открыть письмо ещё раз" })
    .getAttribute("href");
  const mail = new URL(href ?? "");
  expect(mail.protocol).toBe("mailto:");
  expect(mail.pathname).toBe("sir.kov.mail@gmail.com");
  expect(mail.searchParams.get("body")).toContain(description.replace(/\n/g, "\r\n"));
  expect(mail.searchParams.get("body")).not.toContain("C:/Temp");
  await expect(dialog.locator("textarea")).toHaveValue(description);
  expect(await calls(page, "diagnostics_export")).toHaveLength(2);
  expect(await calls(page, "feedback_submit")).toHaveLength(0);
  await dialog.getByRole("switch", { name: "Приложить технический отчёт" }).click();
  await dialog.getByRole("button", { name: "Открыть письмо" }).click();
  await expect(dialog.getByRole("status")).toBeVisible();
  await expect(dialog.getByRole("status")).not.toContainText("sirtone-report.zip");
  expect(await calls(page, "diagnostics_export")).toHaveLength(2);
});

test("diagnostic identity reset stays local and explicit", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByRole("button", { name: "Сбросить диагностический идентификатор" }).click();
  await expect(page.getByText("Диагностический идентификатор сброшен")).toBeVisible();
  expect(await calls(page, "diagnostics_reset")).toHaveLength(1);
});

test("first-run tips cover music, playback, sound and support", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByRole("button", { name: "Показать подсказки" }).click();
  const tips = page.getByRole("dialog", { name: "Как пользоваться Сиртоном" });
  await expect(tips.getByText("Перетащите папку с музыкой в окно")).toBeVisible();
  await expect(tips.getByText("Выберите трек и нажмите «Слушать»")).toBeVisible();
  await expect(tips.getByText("Звук — в настройках")).toBeVisible();
  await expect(tips.getByText("Нужна помощь или что-то не работает?")).toBeVisible();
});

test("commands go out, events come back, errors become a toast", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.locator("footer").getByText("Mock track")).toBeVisible();

  await page.keyboard.press("Space");
  await expect.poll(async () => (await calls(page, "playback_toggle")).length).toBe(1);

  await emit(page, "playback-snapshot", {
    state: "paused",
    title: "Mock track",
    positionMs: 62000,
    durationMs: 200000,
    volume: 0.5,
  });
  await expect(page.locator("footer").getByRole("button", { name: "Слушать" })).toBeVisible();

  await emit(page, "playback-error", {
    error: { code: "DecodeFailed", retryable: false, details: null },
    file: "broken.flac",
  });
  await expect(page.getByRole("status").filter({ hasText: "broken.flac" })).toContainText(
    "Файл повреждён или не читается · broken.flac",
  );
  const errorToast = page.getByRole("status").filter({ hasText: "broken.flac" });
  await errorToast.getByRole("button", { name: "Сообщить об ошибке" }).click();
  const feedback = page.getByRole("dialog", { name: "Обратная связь" });
  await feedback.locator("textarea").fill("Не удалось продолжить воспроизведение.");
  await feedback.getByRole("button", { name: "Открыть письмо" }).click();
  await expect(feedback.getByRole("status")).toBeVisible();
  expect(await calls(page, "feedback_submit")).toHaveLength(0);
  await feedback.getByRole("button", { name: "Отмена" }).first().click();

  await page.getByRole("button", { name: "Настройки" }).click();
  await page.getByRole("button", { name: "Светлая" }).click();
  await expect
    .poll(async () => (await calls(page, "window_set_theme")).at(-1)?.args)
    .toEqual({ dark: false, palette: null });
  const patch = (await calls(page, "settings_patch")).at(-1)?.args as {
    patch: { appearance: { theme: string } };
  };
  expect(patch.patch.appearance.theme).toBe("light");
});

test("live effects only behind «Мой поток» (T4.20, FR-FX-006)", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 12,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 3000,
      bytes: 1,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await expect(page.locator("footer").getByText("Mock track")).toBeVisible();
  await emit(page, "playback-snapshot", {
    state: "playing",
    trackId: 7,
    title: "Mock track",
    positionMs: 62000,
    durationMs: 200000,
    volume: 0.5,
  });
  await page.getByRole("button", { name: "Мой поток", exact: true }).first().click();
  // Approved PDF correction: navigation names the screen; an active wave must not repeat it as a title.
  await expect(page.getByRole("heading", { name: "Мой поток", exact: true })).toHaveCount(0);
  await expect(page.getByTestId("fx")).toHaveCount(1);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __sirtoneFx?: { stats: { type: string } } }).__sirtoneFx?.stats
            .type,
      ),
    )
    .toBe("snow");
  for (const name of ["Исполнители", "Альбомы", "Настройки"]) {
    await page.getByRole("button", { name, exact: true }).first().click();
    await expect(page.getByTestId("fx")).toHaveCount(0);
  }
});

test("sleep and focus start from the wave screen; their settings render (T4.21, T4.24)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 12,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 3000,
      bytes: 1,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await expect(page.locator("footer").getByText("Mock track")).toBeVisible();
  await emit(page, "playback-snapshot", {
    state: "playing",
    trackId: 7,
    title: "Mock track",
    positionMs: 62000,
    durationMs: 200000,
    volume: 0.5,
  });
  await page.getByRole("button", { name: "Мой поток", exact: true }).first().click();
  await page.getByRole("button", { name: "Сон-таймер", exact: true }).click();
  await page.getByRole("menuitem", { name: "Через 30 минут" }).click();
  await expect
    .poll(async () => (await calls(page, "sleep_start")).at(-1)?.args)
    .toEqual({ kind: "minutes", value: 30 });
  await page.getByRole("button", { name: "Фокус", exact: true }).click();
  await page.getByRole("menuitem", { name: "Работа 25 мин · перерыв 5 мин" }).click();
  await expect
    .poll(async () => (await calls(page, "focus_start")).at(-1)?.args)
    .toEqual({ work: 25, brk: 5 });
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  for (const h of ["Живые эффекты", "Сон-таймер", "Фокус"]) {
    await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
  }
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/settings(Sleep|Focus|Fx)\.|\{count|\{time/);
  await expect(page.getByText("Предпочтительно без слов")).toBeVisible();
});

test("«Настроить поток»: tiles combine, «Слушать» starts and saves; no page bounce", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 12,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 3000,
      bytes: 1,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await expect(page.locator("footer").getByText("Mock track")).toBeVisible();
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY),
  ).toBe("none");
  await page.getByRole("button", { name: "Мой поток", exact: true }).first().click();
  await page.getByRole("button", { name: "Настроить", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("button", { name: "Работа", exact: true }).click();
  // Compact (owner 2026-11-05, D-130): four blocks in view, the rest under «Ещё настройки».
  await expect(dlg.getByRole("heading", { name: "Режим", exact: true })).toHaveCount(0);
  await dlg.getByRole("button", { name: "Спокойное", exact: true }).click();
  await dlg.getByRole("button", { name: "Без слов", exact: true }).click();
  await expect(dlg.getByText("Работаете?")).toBeVisible();
  await expect(dlg.getByTestId("wave-count")).toHaveText("Подходит 12 треков");
  await dlg.getByRole("button", { name: "Слушать", exact: true }).click();
  const call = (await calls(page, "wave_start")).at(-1)?.args as {
    query: { activity: string[]; mood: string[]; language: string[] };
  };
  expect(call.query.activity).toEqual(["work"]);
  expect(call.query.mood).toEqual(["calm"]);
  expect(call.query.language).toEqual(["none"]);
  const saved = (await calls(page, "settings_patch")).at(-1)?.args as {
    patch: { wave: { setup: { activity: string[] } } };
  };
  expect(saved.patch.wave.setup.activity).toEqual(["work"]);
  await expect(page.getByRole("button", { name: /Настроить\s*3/ })).toBeVisible();
});

test("пустой поиск показывает локальную историю и утверждённые подборки", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 12,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 3000,
      bytes: 1,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Поиск", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Недавние запросы", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Моя Мишель", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Можно послушать", exact: true })).toBeVisible();
  for (const name of [
    /^Недавно добавленные/,
    /^Давно не слушали/,
    /^Случайный выбор/,
    /^Альбом дня/,
  ]) {
    await expect(page.getByRole("button", { name })).toBeVisible();
  }
  await page.getByRole("button", { name: "Очистить", exact: true }).click();
  await expect.poll(async () => (await calls(page, "search_history_clear")).length).toBe(1);
});

test("«Место и погода»: a city is found and chosen (T5.5)", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  await expect(page.getByTestId("place-city")).toHaveText("Город не выбран");
  await page.getByRole("searchbox", { name: "Найти город" }).fill("Моск");
  await page.getByRole("button", { name: /Москва/ }).click();
  await expect
    .poll(async () => {
      const last = (await calls(page, "settings_patch")).at(-1)?.args as {
        patch: { context?: { city?: { name: string; lat: number } } };
      };
      return last?.patch.context?.city?.name;
    })
    .toBe("Москва");
  await expect(page.getByTestId("place-city")).toContainText("Москва");
});

test("event card: «Скоро Хэллоуин», answers go to Rust; «События» lists every event (T5.14)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 12,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 3000,
      bytes: 1,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
    (window as unknown as Record<string, unknown>).__mockEvent = {
      id: "halloween",
      daysToPeak: 5,
      strong: false,
      atmospheric: true,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Мой поток", exact: true }).first().click();
  // The contextual name (T5.11): the weather and the part of the day, agreed.
  await expect(page.getByTestId("wave-context")).toContainText("Снежный вечер");
  await expect(page.getByTestId("wave-context")).toContainText("Обновится в");
  const card = page.getByTestId("event-card");
  await expect(card).toContainText("Скоро Хэллоуин");
  await expect(card).toContainText("мало подходящих треков");
  await card.getByRole("button", { name: "Ещё" }).click();
  await page.getByRole("menuitem", { name: "Не в этом году" }).click();
  await expect
    .poll(async () => (await calls(page, "event_answer")).at(-1)?.args)
    .toEqual({ id: "halloween", answer: "year" });
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "События", exact: true })).toBeVisible();
  await expect(page.getByTestId("event-first_snow")).toContainText("три раза подряд");
  await page.getByTestId("event-halloween").getByRole("switch").click();
  await expect
    .poll(async () => {
      const last = (await calls(page, "settings_patch")).at(-1)?.args as {
        patch: { events?: { enabled?: Record<string, boolean> } };
      };
      return last?.patch.events?.enabled?.halloween;
    })
    .toBe(false);
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/settingsEvents\.|events\.name/);
});

test("«Состав потока»: chips under the player switch an influence off (T5.16)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 12,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 3000,
      bytes: 1,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await expect(page.locator("footer").getByText("Mock track")).toBeVisible();
  await emit(page, "playback-snapshot", {
    state: "playing",
    trackId: 7,
    title: "Mock track",
    positionMs: 1000,
    durationMs: 200000,
    volume: 0.5,
    waveProfile: "my_wave",
  });
  await page.getByRole("button", { name: "Мой поток", exact: true }).first().click();
  const chips = page.getByTestId("wave-chips");
  for (const c of ["Осень", "Вечер", "Дождь", "Твой вкус"]) {
    await expect(chips.getByRole("button", { name: c, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
  await chips.getByRole("button", { name: "Осень", exact: true }).click();
  await expect
    .poll(async () => (await calls(page, "wave_set_off")).at(-1)?.args)
    .toEqual({ off: { season: true, context: false, event: false, taste: false } });
  await expect(chips.getByRole("button", { name: "Осень", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  // «Настроить поток» 2.0: mode, novelty, influence, ranges.
  await page.getByRole("button", { name: /^Настроить/ }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("button", { name: /^Ещё настройки/ }).click();
  for (const h of ["Режим", "Знакомое ↔ Неожиданное", "Сила влияния", "Энергия и темп"]) {
    await expect(dlg.getByRole("heading", { name: h, exact: true })).toBeVisible();
  }
  await dlg.getByRole("button", { name: "Любимое", exact: true }).click();
  await expect(dlg.getByText("ползунок не действует")).toBeVisible();
  expect(await dlg.innerText()).not.toMatch(/wave\.setup\./);
});

test("«Мои потоки»: a setup saved with a name becomes a card; rename (T5.17)", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 12,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 3000,
      bytes: 1,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Мой поток", exact: true }).first().click();
  await page.getByRole("button", { name: /^Настроить/ }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("button", { name: "Спокойное", exact: true }).first().click();
  await dlg.getByRole("button", { name: "Сохранить как свой поток" }).click();
  const name = page.getByRole("dialog").filter({ hasText: "Название" });
  await name.getByRole("textbox").fill("Вечерняя тишина");
  await name.getByRole("button", { name: "Сохранить", exact: true }).click();
  const card = page.getByRole("button", { name: "Вечерняя тишина", exact: true });
  await expect(card).toBeVisible();
  const saved = (await calls(page, "settings_patch")).at(-1)?.args as {
    patch: { wave: { mine: { name: string; query: { character?: string[] } }[] } };
  };
  expect(saved.patch.wave.mine[0]?.name).toBe("Вечерняя тишина");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Переименовать" }).click();
  const ren = page.getByRole("dialog").filter({ hasText: "Название" });
  await ren.getByRole("textbox").fill("Тихо");
  await ren.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("button", { name: "Тихо", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Тихо", exact: true }).click();
  await expect.poll(async () => (await calls(page, "wave_start")).length).toBeGreaterThan(0);
});

test("«Устройство вывода»: a device by name, exclusive and pause switches (T5.8)", async ({
  page,
}) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  const list = page.getByTestId("output-devices");
  await expect(list.getByRole("button", { name: "Как в Windows" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await list.getByRole("button", { name: "Наушники USB" }).click();
  await expect
    .poll(async () => {
      const last = (await calls(page, "settings_patch")).at(-1)?.args as {
        patch: { playback?: { output?: { device?: string } } };
      };
      return last?.patch.playback?.output?.device;
    })
    .toBe("{dev-2}");
  await page.getByRole("switch", { name: "Монопольный режим" }).click();
  await expect
    .poll(async () => {
      const last = (await calls(page, "settings_patch")).at(-1)?.args as {
        patch: { playback?: { output?: { exclusive?: boolean } } };
      };
      return last?.patch.playback?.output?.exclusive;
    })
    .toBe(true);
  await expect(page.getByText("не приняло монопольный режим")).toBeVisible();
});

test("«Экспорт»: the whole library into a folder, progress, done (T5.9)", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 3,
      artists: 1,
      albums: 1,
      unknown: 0,
      durationSec: 600,
      bytes: 300,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  await page.getByRole("button", { name: "Экспортировать всю медиатеку" }).click();
  const dlg = page.getByTestId("export-dialog");
  await expect(dlg.getByRole("button", { name: "Экспортировать", exact: true })).toBeDisabled();
  await dlg.getByRole("button", { name: "Выбрать папку" }).click();
  await expect(page.getByTestId("export-dest")).toHaveText("E:/Export");
  await dlg.getByRole("button", { name: "Экспортировать", exact: true }).click();
  await expect
    .poll(async () => (await calls(page, "export_start")).at(-1)?.args)
    .toEqual({
      req: { kind: "all", id: null, dest: "E:/Export", keepStructure: true, number: false },
    });
  await expect(page.getByText("Скопировано 0 из 3")).toBeVisible();
  await emit(page, "export-progress", {
    done: 3,
    total: 3,
    bytes: 300,
    totalBytes: 300,
    skipped: 0,
    finished: true,
    cancelled: false,
    error: null,
  });
  await expect(page.getByText("Скопировано 3 файла")).toBeVisible();
  await expect(page.getByTestId("export-dialog")).toHaveCount(0);
});

test("Bluetooth in the player: paired devices, connect, play through (T5.4)", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Bluetooth", exact: true }).click();
  // The menu grows up from the bottom bar and stays inside the window (owner, proto 32).
  // The menu animates in: poll until it has settled inside the window.
  const vh = page.viewportSize()?.height ?? 0;
  await expect
    .poll(async () => {
      const box = await page.getByRole("menu", { name: "Bluetooth" }).boundingBox();
      return Boolean(box && box.y >= 0 && box.y + box.height <= vh);
    })
    .toBe(true);
  await page.getByRole("menuitem", { name: "WH-1000XM4" }).click();
  await page.getByRole("menuitem", { name: "Подключить" }).click();
  await expect
    .poll(async () => (await calls(page, "bt_set")).at(-1)?.args)
    .toEqual({ name: "WH-1000XM4", connect: true });
  await page.getByRole("button", { name: "Bluetooth", exact: true }).click();
  await page.getByRole("menuitem", { name: "JBL Flip" }).click();
  await page.getByRole("menuitem", { name: "Играть через него" }).click();
  await expect
    .poll(async () => {
      const last = (await calls(page, "settings_patch")).at(-1)?.args as {
        patch: { playback?: { output?: { device?: string } } };
      };
      return last?.patch.playback?.output?.device;
    })
    .toBe("{dev-2}");
});

test("the mouse wheel over the volume turns it, 5 % a notch (owner, proto 32)", async ({
  page,
}) => {
  await mockTauri(page);
  await page.goto("/");
  const vol = page.getByRole("slider", { name: "Громкость" });
  await vol.hover();
  await page.mouse.wheel(0, 100);
  await expect
    .poll(async () => (await calls(page, "playback_set_volume")).at(-1)?.args)
    .toEqual({ volume: 0.45 });
  await page.mouse.wheel(0, -100);
  await page.mouse.wheel(0, -100);
  await expect
    .poll(async () => (await calls(page, "playback_set_volume")).at(-1)?.args)
    .toEqual({ volume: 0.55 });
});

test("«Язык»: English switches the UI at once and is saved (T6.5)", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Language", exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const last = (await calls(page, "settings_patch")).at(-1)?.args as {
        patch: { language?: string };
      };
      return last?.patch.language;
    })
    .toBe("en");
  await page.getByRole("button", { name: "Русский", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Язык", exact: true })).toBeVisible();
});

test("«Лицензии»: the font, models and every package with its text (T6.6)", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  await page.getByRole("button", { name: "Лицензии", exact: true }).click();
  const list = page.getByTestId("licenses");
  await expect(list).toContainText("400 библиотек Rust");
  await list.getByRole("button", { name: /Шрифт Geologica/ }).click();
  await expect(list).toContainText("SIL OPEN FONT LICENSE");
  await expect(list.getByRole("button", { name: /serde 1\.0/ })).toBeVisible();
});

test("WCAG AA on the new UI: wave screen, dialogs, menus (T7.5)", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 12,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 3000,
      bytes: 1,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
    w.__mockEvent = { id: "halloween", daysToPeak: 5, strong: true, atmospheric: false };
  });
  await mockTauri(page);
  await page.goto("/");
  await expect(page.locator("footer").getByText("Mock track")).toBeVisible();
  await emit(page, "playback-snapshot", {
    state: "playing",
    trackId: 7,
    title: "Mock track",
    positionMs: 1000,
    durationMs: 200000,
    volume: 0.5,
    waveProfile: "my_wave",
  });
  const settled = () =>
    page.evaluate(() =>
      Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
    );
  const check = async (where: string) => {
    await settled();
    const r = await new AxeBuilder({ page }).analyze();
    const bad = r.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
    expect(bad.map((v) => `${where}: ${v.id} — ${v.help} (${v.nodes[0]?.target})`)).toEqual([]);
  };
  await page.getByRole("button", { name: "Мой поток", exact: true }).first().click();
  await expect(page.getByTestId("wave-chips")).toBeVisible();
  await check("wave");
  await page.getByRole("button", { name: /^Настроить/ }).click();
  await check("setup compact");
  await page.getByRole("button", { name: /^Ещё настройки/ }).click();
  await page.getByRole("button", { name: "Для знатоков" }).click();
  await check("setup");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Bluetooth", exact: true }).click();
  await check("bluetooth menu");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  await check("settings");
  await page.getByRole("button", { name: "Лицензии", exact: true }).click();
  await check("licenses");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Экспортировать всю медиатеку" }).click();
  await check("export");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("export-dialog")).toHaveCount(0);
  await page.keyboard.press("F1");
  await expect(page.getByTestId("help")).toBeVisible();
  await check("help");
});

test("«Справка»: F1 and Settings → «Справка», one section at a time (T7.8)", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.locator("footer")).toBeVisible();
  await page.keyboard.press("F1");
  const help = page.getByTestId("help");
  await expect(help).toContainText("Перетащите папку");
  await help.getByRole("button", { name: "Клавиши" }).click();
  await expect(help.getByRole("button", { name: "Клавиши" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(help).toContainText("Ctrl+Alt+Пробел");
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  await page.getByRole("button", { name: "Справка", exact: true }).click();
  await expect(help).toContainText("Перетащите папку");
});

test("«Все треки»: the sidebar opens every track; sort and play the sorted list (D-127)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 3,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 515,
      bytes: 300,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Все треки", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Все треки" })).toBeVisible();
  const list = page.getByRole("list", { name: "Все треки" });
  const titles = () => list.locator("li .t-body").allTextContents();
  // Both pages arrived, in the server's title order.
  await expect.poll(titles).toEqual(["Арфа", "Берег", "Вьюга"]);
  expect((await calls(page, "collection_tracks")).map((c) => c.args)).toEqual([
    { after: null, limit: 500 },
    { after: { key: "берег", id: 1 }, limit: 500 },
  ]);

  await page.getByRole("button", { name: "По названию" }).click();
  await page.getByRole("menuitem", { name: "По длительности" }).click();
  await expect.poll(titles).toEqual(["Берег", "Вьюга", "Арфа"]);
  // The same option again reverses (Apple Music, F-34).
  await page.getByRole("button", { name: "По длительности" }).click();
  await page.getByRole("menuitem", { name: "По длительности" }).click();
  await expect.poll(titles).toEqual(["Арфа", "Вьюга", "Берег"]);
  await page.getByRole("button", { name: "По длительности" }).click();
  await page.getByRole("menuitem", { name: "По исполнителю" }).click();
  await expect.poll(titles).toEqual(["Вьюга", "Берег", "Арфа"]);

  // Double click plays the sorted list from that row.
  await list.getByRole("button", { name: /Берег/ }).dblclick();
  await expect
    .poll(async () => (await calls(page, "play_tracks")).at(-1)?.args)
    .toEqual({ ids: [2, 1, 3], start: 1, context: "collection", playlist: null });
  await page.locator("main").getByRole("button", { name: "Слушать", exact: true }).click();
  await expect
    .poll(async () => (await calls(page, "play_tracks")).at(-1)?.args)
    .toEqual({ ids: [2, 1, 3], start: 0, context: "collection", playlist: null });

  await list.getByRole("button", { name: /Берег/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Поток из этого трека", exact: true }).click();
  await expect
    .poll(async () => (await calls(page, "wave_by")).at(-1)?.args)
    .toEqual({ kind: "track", id: 1 });

  await emit(page, "playback-snapshot", {
    state: "playing",
    trackId: 2,
    title: "Вьюга",
    positionMs: 62000,
    durationMs: 200000,
    volume: 0.5,
  });
  await page.getByRole("button", { name: "Мой поток", exact: true }).first().click();
  await page.locator("main").getByRole("button", { name: "Ещё", exact: true }).click();
  await page.getByRole("menuitem", { name: "Поток из этого трека", exact: true }).click();
  await expect
    .poll(async () => (await calls(page, "wave_by")).at(-1)?.args)
    .toEqual({ kind: "track", id: 2 });
});

test("«Телефоны»: phones the hub sees, trust hint, «Что установить?» (stage 8, FR-HUB-001)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockPhones = {
      appleService: true,
      phones: [
        {
          id: "00008130-AAA",
          platform: "ios",
          usb: true,
          name: "iPhone владельца",
          model: "iPhone16,1",
          osVersion: "26.1",
          state: "ready",
        },
        {
          id: "00008130-BBB",
          platform: "ios",
          usb: true,
          name: null,
          model: "iPhone15,2",
          osVersion: "18.6",
          state: "needsTrust",
        },
      ],
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Телефоны" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Телефоны", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const mine = page.getByRole("article", { name: "iPhone владельца" });
  await expect(mine).toContainText("iPhone16,1 · iOS 26.1");
  await expect(page.getByRole("article", { name: "iPhone", exact: true })).toContainText(
    "«Доверять»",
  );
  // One Primary per card; it opens step 4 with three choices.
  await mine.getByRole("button", { name: "Установить Сиртон" }).click();
  const choices = mine.getByRole("group", { name: "Что установить?" });
  await expect(choices.getByRole("radio")).toHaveCount(3);
  await expect(choices.getByRole("radio", { name: /Только приложение/ })).toBeChecked();
  await expect(choices.getByRole("radio", { name: /Перенести всё/ })).toBeEnabled();
  await expect(choices.getByRole("radio", { name: /Выбрать/ })).toBeEnabled();
  await mine.getByRole("button", { name: "Отмена" }).click();
  await expect(mine.getByRole("button", { name: "Установить Сиртон" })).toBeVisible();
  expect((await calls(page, "phones_list")).length).toBeGreaterThan(0);
});

test("«Телефоны»: without Apple's component the hub says what to install", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockPhones = {
      appleService: false,
      phones: [],
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  await expect(page.getByText("Нужна программа Apple")).toBeVisible();
  await expect(page.getByText(/Подключите iPhone кабелем/)).toBeVisible();
});

const ownerPhone = {
  appleService: true,
  phones: [
    {
      id: "00008130-AAA",
      platform: "ios",
      usb: true,
      name: "iPhone владельца",
      model: "iPhone16,1",
      osVersion: "26.1",
      state: "ready",
    },
  ],
};

test("«Телефоны»: Apple ID with a 2FA code, then install and the phone's steps (MR §6.1)", async ({
  page,
}) => {
  await page.addInitScript((phones) => {
    (window as unknown as Record<string, unknown>).__mockPhones = phones;
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  const card = page.getByRole("article", { name: "iPhone владельца" });
  await card.getByRole("button", { name: "Установить Сиртон" }).click();
  await card.getByRole("button", { name: "Дальше" }).click();

  await card.getByLabel("Apple ID").fill("owner@example.com");
  await card.getByLabel("Пароль").fill("not-a-real-password");
  await card.getByRole("button", { name: "Войти" }).click();

  // A wrong code first: the hub asks again and says so.
  const code = card.getByLabel("Код");
  await code.fill("111111");
  await card.getByRole("button", { name: "Подтвердить" }).click();
  await expect(card.getByText("Код не подошёл", { exact: false })).toBeVisible();
  await code.fill("123456");
  await card.getByRole("button", { name: "Подтвердить" }).click();

  await expect(card.getByText("Включите режим разработчика")).toBeVisible();
  await card.getByRole("button", { name: "Готово" }).click();
  await expect(card.getByText("Разрешите приложение")).toBeVisible();
  await card.getByRole("button", { name: "Готово" }).click();
  await expect(card.getByText("Сиртон установлен")).toBeVisible();

  const login = (await calls(page, "phone_apple_login")).at(-1)?.args as Record<string, unknown>;
  expect(login.appleId).toBe("owner@example.com");
  expect((await calls(page, "phone_install")).length).toBe(1);
  // D-132: the password went once, to the login call, and nowhere else.
  const all = await page.evaluate(
    () => (window as unknown as { __mock: { calls: unknown[] } }).__mock.calls,
  );
  expect(JSON.stringify(all).split("not-a-real-password").length - 1).toBe(1);
});

test("«Телефоны»: a stored Apple login goes straight to install; offline is said plainly", async ({
  page,
}) => {
  await page.addInitScript((phones) => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockPhones = phones;
    w.__mockPhoneAccount = {
      appleId: "owner@example.com",
      signedIn: true,
      loginUntilMs: 1.9e12,
      installedAtMs: null,
      package: true,
    };
    w.__mockInstallError = { code: "NetworkOffline", retryable: false, details: null };
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  const card = page.getByRole("article", { name: "iPhone владельца" });
  await card.getByRole("button", { name: "Установить Сиртон" }).click();
  await card.getByRole("button", { name: "Дальше" }).click();
  await expect(card.getByText("Сиртон в офлайн-режиме", { exact: false })).toBeVisible();
  expect(await calls(page, "phone_apple_login")).toHaveLength(0);
  expect(await calls(page, "phone_install")).toHaveLength(1);
});

test("«Телефоны»: «Перенести всё» installs, then moves the library to the phone (M6.2)", async ({
  page,
}) => {
  await page.addInitScript((phones) => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockPhones = phones;
    w.__mockPhoneAccount = {
      appleId: "owner@example.com",
      signedIn: true,
      loginUntilMs: 1.9e12,
      installedAtMs: null,
      worksUntilMs: Date.now() + 3.5 * 86_400_000,
      package: true,
    };
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  const card = page.getByRole("article", { name: "iPhone владельца" });
  // S11: the hub says how long the app keeps working.
  await expect(card.getByText("Работает ещё 3 дня")).toBeVisible();
  await card.getByRole("button", { name: "Установить заново" }).click();
  await card.getByText("Перенести всё", { exact: true }).click();
  // D-146: the PC can send economy copies instead of the originals.
  await card.getByText("Экономно", { exact: false }).click();
  await card.getByRole("button", { name: "Дальше" }).click();
  await expect(card.getByText("Включите режим разработчика")).toBeVisible();
  expect(await calls(page, "phone_install")).toHaveLength(1);
  const sends = await calls(page, "phone_send");
  expect(sends).toHaveLength(1);
  expect((sends[0]?.args as Record<string, unknown> | undefined)?.quality).toBe("economy");
  expect((sends[0]?.args as Record<string, unknown> | undefined)?.parts).toEqual({
    music: true,
    playlists: true,
    taste: true,
  });
});

test("«Телефоны»: «Выбрать» sends only the ticked parts, the music size up front (MR §6.1)", async ({
  page,
}) => {
  await page.addInitScript((phones) => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockPhones = phones;
    w.__mockPhoneAccount = {
      appleId: "owner@example.com",
      signedIn: true,
      loginUntilMs: 1.9e12,
      installedAtMs: null,
      worksUntilMs: null,
      package: true,
    };
    w.__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 118,
      artists: 30,
      albums: 40,
      unknown: 0,
      durationSec: 3600,
      bytes: 540 * 1024 ** 2,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  const card = page.getByRole("article", { name: "iPhone владельца" });
  await card.getByRole("button", { name: "Установить Сиртон" }).click();
  await card.getByText("Выбрать", { exact: true }).click();
  const parts = card.getByRole("group", { name: "Что перенести" });
  await expect(parts.getByRole("checkbox")).toHaveCount(3);
  await expect(parts).toContainText("540 МБ");
  // An hour at «Экономно» is ~55 MB: the estimate follows the quality.
  await card.getByText("Экономно", { exact: false }).click();
  await expect(parts).toContainText("55 МБ");
  // Nothing ticked — nothing to move.
  for (const name of ["Музыка", "Плейлисты", "Вкусы и поток"]) {
    await parts.getByRole("checkbox", { name }).uncheck();
  }
  await expect(card.getByRole("button", { name: "Дальше" })).toBeDisabled();
  await parts.getByRole("checkbox", { name: "Плейлисты" }).check();
  // Without music there is no quality to choose.
  await expect(card.getByRole("group", { name: "В каком качестве перенести музыку" })).toHaveCount(
    0,
  );
  await card.getByRole("button", { name: "Дальше" }).click();
  await expect(card.getByText("Включите режим разработчика")).toBeVisible();
  const sends = await calls(page, "phone_send");
  expect(sends).toHaveLength(1);
  expect((sends[0]?.args as Record<string, unknown> | undefined)?.parts).toEqual({
    music: false,
    playlists: true,
    taste: false,
  });
});

test("«Телефоны»: «Забрать с телефона» brings the phone's library to the PC (MR §6.2)", async ({
  page,
}) => {
  await page.addInitScript((phones) => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockPhones = phones;
    w.__mockPhoneAccount = {
      appleId: "owner@example.com",
      signedIn: true,
      loginUntilMs: 1.9e12,
      installedAtMs: null,
      worksUntilMs: Date.now() + 3.5 * 86_400_000,
      package: true,
    };
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  const card = page.getByRole("article", { name: "iPhone владельца" });
  await card.getByRole("button", { name: "Забрать с телефона" }).click();
  await expect(page.getByText("С телефона: 2 новых трека, прослушиваний — 10")).toBeVisible();
  await expect(card.getByRole("button", { name: "Забрать с телефона" })).toBeVisible();
  expect(await calls(page, "phone_pull")).toHaveLength(1);
});

test("«Телефоны»: a known phone gets the library without a reinstall; «Отключить телефон» asks first", async ({
  page,
}) => {
  await page.addInitScript((phones) => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockPhones = phones;
    w.__mockPhoneAccount = {
      appleId: "owner@example.com",
      signedIn: true,
      loginUntilMs: 1.9e12,
      installedAtMs: null,
      worksUntilMs: Date.now() + 5.5 * 86_400_000,
      package: true,
    };
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  const card = page.getByRole("article", { name: "iPhone владельца" });
  // MR §6.2: a known phone's card leads with «Перенести на телефон».
  await card.getByRole("button", { name: "Перенести на телефон" }).click();
  const choices = card.getByRole("group", { name: "Что перенести на телефон?" });
  await expect(choices.getByRole("radio")).toHaveCount(2);
  await card.getByRole("button", { name: "Дальше" }).click();
  await expect(card.getByText("Откройте Сиртон на iPhone", { exact: false })).toBeVisible();
  // A reinstall would restart the app's 7-day count: moving the library never installs.
  expect(await calls(page, "phone_install")).toHaveLength(0);
  expect(await calls(page, "phone_send")).toHaveLength(1);
  await card.getByRole("button", { name: "Готово" }).click();

  await card.getByRole("button", { name: "Отключить телефон" }).click();
  await expect(
    card.getByText("через 7 дней приложение перестанет открываться", { exact: false }),
  ).toBeVisible();
  await card.getByRole("button", { name: "Отмена" }).click();
  expect(await calls(page, "phone_forget")).toHaveLength(0);
  await card.getByRole("button", { name: "Отключить телефон" }).click();
  await card.getByRole("button", { name: "Отключить", exact: true }).click();
  await expect(page.getByText("Телефон отключён")).toBeVisible();
  expect(await calls(page, "phone_forget")).toHaveLength(1);
});

test("«Телефоны»: Сиртон installed elsewhere — moving without a reinstall (FR-HUB-003)", async ({
  page,
}) => {
  await page.addInitScript((phones) => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockPhones = phones;
    // No record on this PC (installed from the command line), but the app is on the phone.
    w.__mockHasApp = true;
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  const card = page.getByRole("article", { name: "iPhone владельца" });
  await card.getByRole("button", { name: "Перенести на телефон" }).click();
  await card.getByRole("button", { name: "Дальше" }).click();
  await expect(card.getByText("Откройте Сиртон на iPhone", { exact: false })).toBeVisible();
  expect(await calls(page, "phone_install")).toHaveLength(0);
  expect(await calls(page, "phone_send")).toHaveLength(1);
  await card.getByRole("button", { name: "Готово" }).click();
  // Nothing of this phone is kept here: nothing to forget.
  await expect(card.getByRole("button", { name: "Отключить телефон" })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Забрать с телефона" })).toBeVisible();
});

test("«Телефоны»: «Выбранная» музыка — groups, search, only the chosen go (D-152)", async ({
  page,
}) => {
  await page.addInitScript((phones) => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockPhones = phones;
    w.__mockHasApp = true;
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  const card = page.getByRole("article", { name: "iPhone владельца" });
  await card.getByRole("button", { name: "Перенести на телефон" }).click();
  await card.getByText("Выбрать", { exact: true }).click();
  await card.getByText("Выбранная", { exact: true }).click();
  // Nothing chosen yet: nothing to send.
  await expect(card.getByRole("button", { name: "Дальше" })).toBeDisabled();
  await card.getByRole("searchbox", { name: "Найти" }).fill("кин");
  await expect(card.getByText("Аквариум")).toHaveCount(0);
  await card.getByRole("checkbox", { name: /Кино/ }).check();
  await expect(card.getByRole("tab", { name: "Исполнители: 1" })).toBeVisible();
  await card.getByRole("tab", { name: "Жанры" }).click();
  await card.getByRole("searchbox", { name: "Найти" }).fill("");
  await card.getByRole("checkbox", { name: /Rock/ }).check();
  await expect(card.getByText("400 МБ")).toBeVisible();
  await card.getByRole("button", { name: "Дальше" }).click();
  await expect(card.getByText("Готово: 118 песен", { exact: false })).toBeVisible();
  const sent = (await calls(page, "phone_send")).at(-1)?.args as {
    selection: { artists: number[]; genres: string[] };
  };
  expect(sent.selection.artists).toEqual([7]);
  expect(sent.selection.genres).toEqual(["rock"]);
});

test("«На телефон» in a track's menu; a repeat with nothing new says so (D-152)", async ({
  page,
}) => {
  await page.addInitScript((phones) => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockPhones = phones;
    w.__mockHasApp = true;
    w.__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 3,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 515,
      bytes: 300,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Все треки", exact: true }).click();
  const list = page.getByRole("list", { name: "Все треки" });
  await list.getByText("Арфа").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ещё" }).click();
  await page.getByRole("menuitem", { name: "На телефон" }).click();
  const dlg = page.getByTestId("to-phone-dialog");
  await expect(dlg.getByText("Уйдёт только то, чего на телефоне ещё нет")).toBeVisible();
  await dlg.getByRole("button", { name: "Перенести" }).click();
  await expect(dlg.getByText("Готово: 118 песен", { exact: false })).toBeVisible();
  const sent = (await calls(page, "phone_send")).at(-1)?.args as {
    selection: { tracks: number[] };
    parts: { music: boolean; taste: boolean };
  };
  expect(sent.selection.tracks).toEqual([3]);
  expect(sent.parts).toMatchObject({ music: true, taste: false });
  await dlg.getByRole("button", { name: "Готово" }).click();

  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__mockSendAlready = true;
  });
  await list.getByText("Арфа").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ещё" }).click();
  await page.getByRole("menuitem", { name: "На телефон" }).click();
  await page.getByTestId("to-phone-dialog").getByRole("button", { name: "Перенести" }).click();
  await expect(page.getByText("На телефоне уже всё есть — переносить нечего")).toBeVisible();
});

test("«На телефон» without a phone with Сиртон says what to do (D-152)", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 3,
      artists: 3,
      albums: 2,
      unknown: 0,
      durationSec: 515,
      bytes: 300,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Все треки", exact: true }).click();
  await page.getByRole("list", { name: "Все треки" }).getByText("Арфа").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ещё" }).click();
  await page.getByRole("menuitem", { name: "На телефон" }).click();
  await expect(page.getByText("Подключите iPhone с Сиртоном", { exact: false })).toBeVisible();
  expect(await calls(page, "phone_send")).toHaveLength(0);
});

test("«Телефоны»: without the app package the wizard says it is not ready", async ({ page }) => {
  await page.addInitScript((phones) => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockPhones = phones;
    w.__mockPhoneAccount = {
      appleId: null,
      signedIn: false,
      loginUntilMs: null,
      installedAtMs: null,
      package: false,
    };
  }, ownerPhone);
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Телефоны", exact: true }).click();
  const card = page.getByRole("article", { name: "iPhone владельца" });
  await card.getByRole("button", { name: "Установить Сиртон" }).click();
  await card.getByRole("button", { name: "Дальше" }).click();
  await expect(
    card.getByText("пакет Сиртона для iPhone ещё не готов", { exact: false }),
  ).toBeVisible();
  expect(await calls(page, "phone_install")).toHaveLength(0);
});

test("«Исполнители»: the wheel scrolls over an artist card; the big title leaves (owner, proto 43)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__mockLibrary = {
      root: "D:/Music",
      defaultRoot: "D:/Music",
      tracks: 2053,
      artists: 400,
      albums: 300,
      unknown: 0,
      durationSec: 300000,
      bytes: 1,
      importing: false,
      offline: false,
      goneQuestion: null,
    };
    w.__mockOverride = {
      collection_artists: () => ({
        rows: Array.from({ length: 200 }, (_, i) => ({
          id: i + 1,
          name: `Исполнитель ${String(i + 1).padStart(3, "0")}`,
          tracks: 5,
          cover: null,
          addedAt: i,
        })),
        next: null,
      }),
    };
  });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Исполнители" }).click();
  const grid = page.getByRole("list", { name: "Исполнители" });
  await expect(grid.getByRole("button", { name: "Исполнитель 001" })).toBeVisible();
  const scroller = grid.locator("xpath=..");
  const title = page.getByRole("heading", { level: 1, name: "Исполнители" });
  const before = await title.boundingBox();
  // The pointer sits on a card: the wheel still scrolls the list.
  const box = await grid.getByRole("button", { name: "Исполнитель 001" }).boundingBox();
  const spots = {
    inGap: [(box?.x ?? 0) + (box?.width ?? 0) + 3, (box?.y ?? 0) + 40],
    onCard: [(box?.x ?? 0) + 40, (box?.y ?? 0) + 40],
  } as const;
  const got: Record<string, number> = {};
  for (const [name, [x, y]] of Object.entries(spots)) {
    await scroller.evaluate((e) => {
      e.scrollTop = 0;
    });
    await page.mouse.move(x, y);
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 400);
    await page.waitForTimeout(300);
    got[name] = await scroller.evaluate((e) => e.scrollTop);
  }
  expect(got.inGap).toBeGreaterThan(500);
  expect(got.onCard).toBeGreaterThan(500);
  const after = await title.boundingBox();
  expect((after?.y ?? 0) < (before?.y ?? 0) - 20).toBe(true);
});
