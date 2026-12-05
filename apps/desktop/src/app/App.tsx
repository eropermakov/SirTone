import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ExportHost } from "@/app/export/ExportDialog";
import { CollectionScreen } from "@/app/library/CollectionScreen";
import { GenresScreen } from "@/app/library/GenresScreen";
import { RootPanel } from "@/app/library/RootPanel";
import { TracksScreen } from "@/app/library/TracksScreen";
import { UnknownScreen } from "@/app/library/UnknownScreen";
import { useLibrary } from "@/app/library/useLibrary";
import { PhonesScreen } from "@/app/phones/PhonesScreen";
import { ToPhoneHost } from "@/app/phones/ToPhoneDialog";
import { events } from "@/shared/ipc/bindings";
import { bootstrap } from "@/shared/ipc/bootstrap";
import { onDuplicatesFound } from "@/shared/ipc/duplicates";
import { focusStart } from "@/shared/ipc/focus";
import {
  cancelImport,
  confirmMissing,
  dismissQuestion,
  type GenreItem,
  type ImportQuality,
  importPaths,
  type LibraryStatus,
  onImportQualityNeeded,
  onOrganizeSuggested,
  organizeLibrary,
  pickFolder,
} from "@/shared/ipc/library";
import { next as nextTrack, prev as prevTrack, togglePlay } from "@/shared/ipc/playback";
import { createPlaylist, smartCreate } from "@/shared/ipc/playlists";
import {
  getSettings,
  migrateLegacyAppearance,
  onSettingsChanged,
  patchSettings,
  type SettingsDoc,
  type SettingsPatch,
} from "@/shared/ipc/settings";
import { sfx } from "@/shared/ipc/sfx";
import { type UpdateStatus, updateStatus } from "@/shared/ipc/updates";
import { setWindowTheme } from "@/shared/ipc/window";
import { cn } from "@/shared/lib/utils";
import { autoSlug } from "@/shared/theme/autoAccent";
import {
  type SeasonTheme,
  setSeasonalEnabled,
  setThemeViz,
  useSeasonTheme,
  whenIdle,
} from "@/shared/theme/seasonal";
import {
  ACCENT_SLUGS,
  type AccentSlug,
  type AccentSource,
  applyAppearance,
  applyGlass,
  applyZoom,
  type GlassPref,
  normalizeGlass,
  normalizeTheme,
  normalizeZoom,
  onSystemThemeChange,
  resolveTheme,
  type ThemePref,
} from "@/shared/theme/theme";
import { type Notice, notify, onNotify } from "@/shared/ui/notify";
import { PlaybackPaused } from "@/shared/ui/PlayingBars";
import { Toast } from "@/shared/ui/Toast";
import { DndRoot } from "./dnd/dnd";
import type { Open } from "./library/CollectionScreen";
import { DropOverlay } from "./library/DropOverlay";
import { DuplicatesDialog } from "./library/DuplicatesDialog";
import { ImportQualityDialog } from "./library/ImportQualityDialog";
import { ImportReportDialog } from "./library/ImportReportDialog";
import type { GoTo } from "./library/TrackList";
import { Onboarding, Tips } from "./onboarding/Onboarding";
import { PlaylistScreen } from "./playlists/PlaylistScreen";
import { blankDraft, SmartEditor } from "./playlists/SmartEditor";
import { nextName, usePlaylists } from "./playlists/usePlaylists";
import { SearchScreen } from "./search/SearchScreen";
import { EmptyScreen } from "./shell/EmptyScreen";
import { FeedbackDialog } from "./shell/FeedbackDialog";
import { FocusBanner } from "./shell/FocusBanner";
import { HelpHost, openHelp } from "./shell/HelpDialog";
import { PlayerBar } from "./shell/PlayerBar";
import { QueuePanel } from "./shell/QueuePanel";
import { SettingsScreen } from "./shell/SettingsScreen";
import { type Screen, Sidebar } from "./shell/Sidebar";
import { SleepBanner } from "./shell/SleepBanner";
import { TopBar } from "./shell/TopBar";
import { useAutoDegrade } from "./shell/useAutoDegrade";
import { usePerformance } from "./shell/usePerformance";
import { usePlayback } from "./shell/usePlayback";
import { usePlayingPlaylist } from "./shell/usePlayingPlaylist";
import { useVideoDrops } from "./wave/useVideoDrops";
import { WaveScreen } from "./wave/WaveScreen";

/** One place in the app: a sidebar section, maybe with an album/artist opened. */
type NavEntry = {
  screen: Screen;
  open: Open | null;
  /** A playlist page; `fresh` — just created, the name starts in edit mode. */
  playlist?: number;
  fresh?: boolean;
  /** An opened genre page. */
  genre?: GenreItem;
};

/** Shell (prototype slice of T2.1/T2.2): three zones from DESIGN.md §7. Appearance lives in Rust settings (T0.6). */
type Appearance = {
  theme: ThemePref;
  accent: AccentSource;
  /** «Тема по сезону» (T4.18) and the manual accents of its themes (Q-15). */
  seasonal: boolean;
  themeAccents: Record<string, AccentSource>;
  glass: GlassPref;
  zoom: number;
};
const DEFAULT: Appearance = {
  theme: "system",
  accent: { kind: "preset", slug: "sirkov" },
  seasonal: false,
  themeAccents: {},
  glass: "medium",
  zoom: 100,
};

type AccentDoc = { source: string; preset: string; custom: string | null };

function fromDoc(doc: SettingsDoc): Appearance {
  const themeAccents: Record<string, AccentSource> = {};
  for (const [id, a] of Object.entries(doc.appearance.theme_accents ?? {})) {
    if (a) themeAccents[id] = parseAccent(a);
  }
  return {
    // Removed themes (ember, mono, …) open as «Авто» (D-155).
    theme: normalizeTheme(doc.appearance.theme),
    accent: parseAccent(doc.appearance.accent),
    seasonal: Boolean(doc.appearance.seasonal_theme),
    themeAccents,
    glass: normalizeGlass(doc.appearance.glass),
    zoom: normalizeZoom(doc.appearance.zoom),
  };
}

function parseAccent(a: AccentDoc): AccentSource {
  return a.source === "auto"
    ? { kind: "auto" }
    : a.source === "custom" && a.custom
      ? { kind: "custom", hex: a.custom }
      : {
          kind: "preset",
          slug: (ACCENT_SLUGS as readonly string[]).includes(a.preset)
            ? (a.preset as AccentSlug)
            : "sirkov",
        };
}

function accentDoc(a: AccentSource): Record<string, unknown> {
  return a.kind === "auto"
    ? { source: "auto" }
    : a.kind === "custom"
      ? { source: "custom", custom: a.hex }
      : { source: "preset", preset: a.slug };
}

function toPatch(a: Appearance): SettingsPatch {
  return {
    appearance: { theme: a.theme, accent: accentDoc(a.accent), glass: a.glass, zoom: a.zoom },
  };
}

const NARROW = "(max-width: 899px)";

export function App() {
  const { t } = useTranslation("shell");
  const { t: tc } = useTranslation("common");
  const { snap, receivedAt, error, clearError, hydrate } = usePlayback();
  // Navigation stack (T2.1): sidebar sections and opened albums/artists; «назад» pops.
  const { t: tn } = useTranslation("nav");
  const [stack, setStack] = useState<NavEntry[]>([{ screen: "wave", open: null }]);
  // «Вперёд» of the top bar: what «назад» popped, until a new step is taken.
  const [forward, setForward] = useState<NavEntry[]>([]);
  const here = stack[stack.length - 1] ?? { screen: "wave" as Screen, open: null };
  const screen = here.screen;
  const push = (e: NavEntry) =>
    setStack((s) => {
      const top = s[s.length - 1];
      if (
        top &&
        top.screen === e.screen &&
        top.open?.id === e.open?.id &&
        top.open?.kind === e.open?.kind &&
        top.playlist === e.playlist &&
        top.genre?.key === e.genre?.key
      ) {
        return s;
      }
      setForward([]);
      return [...s.slice(-49), e];
    });
  const setScreen = (sc: Screen) => push({ screen: sc, open: null });
  const back = () => {
    const top = stack[stack.length - 1];
    if (stack.length < 2 || !top) return;
    setForward((f) => [...f, top]);
    setStack((s) => s.slice(0, -1));
  };
  const goForward = () => {
    const next = forward[forward.length - 1];
    if (!next) return;
    setForward((f) => f.slice(0, -1));
    setStack((s) => [...s.slice(-49), next]);
  };
  const [bootLibrary, setBootLibrary] = useState<LibraryStatus | null>(null);
  const lib = useLibrary(bootLibrary);
  // The question about vanished files is answered optimistically: the toast goes at once.
  const confirmGone = () => {
    confirmMissing();
    lib.setStatus((st) => ({ ...st, goneQuestion: null }));
  };
  const dismissGone = () => {
    dismissQuestion();
    lib.setStatus((st) => ({ ...st, goneQuestion: null }));
  };
  // «Добавить папку» pressed before a library folder existed: pick sources right after.
  const [addAfterRoot, setAddAfterRoot] = useState(false);
  const [importRequests, setImportRequests] = useState<string[][]>([]);
  const activeImport = importRequests[0] ?? null;
  const [appearance, setAppearanceState] = useState<Appearance>(DEFAULT);
  const [manualCollapsed, setManualCollapsed] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [onboard, setOnboard] = useState<"setup" | "tips" | null>(null);
  const [coverSlug, setCoverSlug] = useState<AccentSlug>("sirkov");
  const [toast, setToast] = useState<Notice | null>(null);
  // «Дубли» (T3.5): found in the background after the analysis — a toast at most every
  // 10 minutes (the first pass over a big library finds many), the dialog on «Показать».
  const [dupsFound, setDupsFound] = useState<number | null>(null);
  const [dupsOpen, setDupsOpen] = useState(false);
  const [reportBatch, setReportBatch] = useState<number | null>(null);
  const [reportErrorCode, setReportErrorCode] = useState<string | null>(null);
  // «Навести порядок» (T3.19): files added in Explorer, not where the rules say.
  const [organize, setOrganize] = useState<number | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    void onOrganizeSuggested(setOrganize).then((f) => {
      off = f;
    });
    return () => off?.();
  }, []);
  useEffect(() => {
    let off: (() => void) | undefined;
    void onImportQualityNeeded((paths) => setImportRequests((all) => [...all, paths])).then((f) => {
      off = f;
    });
    return () => off?.();
  }, []);
  // «Работаете? Включить фокус» (T5.18, FR-FOCUS-007): only offered, once a day.
  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void) | undefined;
    let alive = true;
    void events.focusSuggest
      .listen(() =>
        notify(t("focus.suggest"), {
          label: t("focus.suggestStart"),
          onClick: () => void focusStart(25, 5).catch(() => {}),
        }),
      )
      .then((u) => {
        if (alive) off = u;
        else u();
      });
    return () => {
      alive = false;
      off?.();
    };
  }, [t]);
  const dupsShownAt = useRef(0);
  useEffect(() => {
    let off: (() => void) | undefined;
    void onDuplicatesFound((n) => {
      if (Date.now() - dupsShownAt.current < 10 * 60_000) return;
      dupsShownAt.current = Date.now();
      setDupsFound(n);
    }).then((f) => {
      off = f;
    });
    return () => off?.();
  }, []);
  useEffect(() => onNotify(setToast), []);
  // «Сиртон обновлён до X» once, on the first start of a new version (D-76).
  const [updated, setUpdated] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    updateStatus().then((u) => {
      if (u?.justUpdated) setUpdated(u);
    });
  }, []);
  const playlists = usePlaylists();
  const playingPlaylist = usePlayingPlaylist(`${snap.trackId}-${snap.title}`);
  const leavePlaylist = (id: number | undefined) =>
    setStack((st) => {
      const left = st.filter((e) => e.playlist !== id);
      return left.length > 0 ? left : [{ screen: "wave", open: null }];
    });
  const openPlaylist = (id: number, fresh = false) =>
    push({ screen: "playlists", open: null, playlist: id, fresh });
  const newPlaylist = () => {
    const name = nextName(playlists, (n) => t("playlists.defaultName", { n }));
    createPlaylist(name)
      .then((id) => openPlaylist(id, true))
      .catch(() => notify(t("playlists.failed")));
  };
  // «Новый умный плейлист» (T3.13): the rules first, then the playlist (Apple).
  const [smartName, setSmartName] = useState<string | null>(null);
  const newSmart = () => setSmartName(nextName(playlists, (n) => t("smart.defaultName", { n })));
  const goTo: GoTo = (kind, id, title) =>
    push({ screen: kind, open: { kind, id, title, subtitle: "", cover: null } });

  // DESIGN.md §10 keys (Space lives in usePlayback): Alt+← / mouse «back» — назад,
  // Ctrl+→/← — next/previous track, Ctrl+, — settings.
  useEffect(() => {
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.isContentEditable || ["INPUT", "TEXTAREA"].includes(t.tagName));
    const key = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      if ((e.altKey && e.key === "ArrowLeft") || e.key === "BrowserBack") {
        e.preventDefault();
        back();
      } else if (e.ctrlKey && !e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        nextTrack();
      } else if (e.ctrlKey && !e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        prevTrack();
      } else if (e.ctrlKey && !e.altKey && (e.key === "f" || e.key === "F" || e.code === "KeyF")) {
        // DESIGN.md §10: Ctrl+F — поиск (instead of the WebView find bar).
        e.preventDefault();
        setScreen("search");
      } else if (e.ctrlKey && e.key === ",") {
        e.preventDefault();
        setScreen("settings");
      } else if (e.key === "F1") {
        // T7.8: the help.
        e.preventDefault();
        openHelp();
      }
    };
    const mouse = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("mouseup", mouse);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("mouseup", mouse);
    };
  });
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  usePerformance();
  // «Видео» clips dropped anywhere on the window (T4.4).
  useVideoDrops();
  // T4.16: a sustained frame-time problem lowers the level once and sticks (D-47).
  useAutoDegrade(screen);
  // UI sounds (T4.15, `06` §8): a click for buttons (switches have their own on/off sound).
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const b = (e.target as Element | null)?.closest("button, [role=menuitem]");
      if (b && b.getAttribute("role") !== "switch" && !(b as HTMLButtonElement).disabled) {
        sfx("click");
      }
    };
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, []);

  // Load settings once (and move prototype 0.1 choices over), then follow changes from Rust.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const reload = () => getSettings().then((doc) => setAppearanceState(fromDoc(doc)));
    migrateLegacyAppearance().finally(() =>
      bootstrap().then((b) => {
        setAppearanceState(fromDoc(b.settings));
        hydrate(b.playback);
        if (b.library) setBootLibrary(b.library);
        // FR-ONB-001: the first start (never set up, no music folder yet) opens the setup.
        const ob = (b.settings as { onboarding?: { done?: boolean } }).onboarding;
        // (Not in the browser preview: it has no library to set up.)
        if (isTauri() && !ob?.done && !b.library?.root) setOnboard("setup");
      }),
    );
    onSettingsChanged(reload).then((u) => {
      unlisten = u;
    });
    return () => unlisten?.();
  }, [hydrate]);

  /** Optimistic UI (DESIGN.md §1): apply at once, persist in the background, roll back on error. */
  const setAppearance = (next: (a: Appearance) => Appearance, patch?: SettingsPatch) => {
    const prev = appearance;
    const value = next(prev);
    setAppearanceState(value);
    patchSettings(patch ?? toPatch(value)).catch(() => setAppearanceState(prev));
  };

  // «Тема по сезону» (T4.18): today's theme from Rust; the daily drift between seasons is shown
  // only after 2 s without input and fades over 1.5 s (`14` §12); switching on is instant.
  useEffect(() => setSeasonalEnabled(appearance.seasonal), [appearance.seasonal]);
  const season = useSeasonTheme();
  const [shownSeason, setShownSeason] = useState<SeasonTheme | null>(null);
  const shownRef = useRef<SeasonTheme | null>(null);
  useEffect(() => {
    const prev = shownRef.current;
    const show = (s: SeasonTheme | null) => {
      shownRef.current = s;
      setShownSeason(s);
    };
    if (!season || !prev || prev.id !== season.id) {
      show(season);
      return;
    }
    if (prev.seed === season.seed && prev.viz.join() === season.viz.join()) return;
    const stop = new AbortController();
    let done: number | undefined;
    whenIdle(2000, stop.signal).then(() => {
      if (stop.signal.aborted) return;
      const root = document.documentElement;
      root.dataset.themeDrift = "";
      show(season);
      done = window.setTimeout(() => delete root.dataset.themeDrift, 1600);
    });
    return () => {
      stop.abort();
      window.clearTimeout(done);
    };
  }, [season]);
  const barTitle = here.open?.title || tn(screen);
  const seasonOn = appearance.seasonal && !!shownSeason;
  // Q-31 (D-155, T9.4): seasonal and event themes paint only the visualiser palette and the event
  // cards; the interface accent is always the person's own.
  const effAccent: AccentSource = appearance.accent;
  useEffect(
    () => setThemeViz(seasonOn ? (shownSeason?.viz ?? null) : null),
    [seasonOn, shownSeason],
  );
  const pickedAccent: AccentSource | null = appearance.accent;
  const pickAccent = (a: AccentSource | null) => {
    if (a) setAppearance((p) => ({ ...p, accent: a }));
  };

  useEffect(() => applyGlass(appearance.glass), [appearance.glass]);
  useEffect(() => applyZoom(appearance.zoom), [appearance.zoom]);
  // Ctrl + «+» / «−» / 0 (D-159).
  const setAppearanceRef = useRef(setAppearance);
  setAppearanceRef.current = setAppearance;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      const step = e.key === "+" || e.key === "=" ? 5 : e.key === "-" || e.key === "_" ? -5 : 0;
      if (e.key !== "0" && step === 0) return;
      e.preventDefault();
      setAppearanceRef.current((a) => ({
        ...a,
        zoom: e.key === "0" ? 100 : normalizeZoom(a.zoom + step),
      }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const apply = () => {
      applyAppearance(appearance.theme, effAccent, coverSlug);
      setWindowTheme(resolveTheme(appearance.theme));
    };
    apply();
    if (appearance.theme !== "system") return;
    return onSystemThemeChange(apply);
  }, [appearance.theme, effAccent, coverSlug]);

  // «Авто» (T2.2): the playing cover picks the set; computed once per cover (cached).
  useEffect(() => {
    if (effAccent.kind !== "auto" || !snap.cover) return;
    let alive = true;
    autoSlug(snap.cover)
      .then((s) => {
        if (alive) setCoverSlug(s);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [effAccent.kind, snap.cover]);

  useEffect(() => {
    const m = window.matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    on(); // the window may have resized before we subscribed (hidden at start)
    return () => m.removeEventListener("change", on);
  }, []);

  const addMusic = async () => {
    if (!lib.status.root) {
      setAddAfterRoot(true);
      lib.setRootNeeded(true);
      return;
    }
    const folder = await pickFolder();
    if (folder) setImportRequests((all) => [...all, [folder]]);
  };
  const rootChosen = async (s: LibraryStatus) => {
    lib.setStatus(s);
    lib.setRootNeeded(false);
    if (addAfterRoot) {
      setAddAfterRoot(false);
      const folder = await pickFolder();
      if (folder) setImportRequests((all) => [...all, [folder]]);
    }
  };
  const hasMusic = lib.status.tracks > 0;
  const report = lib.report;
  // The import ended: a soft «done» or a low «error» (T4.15).
  useEffect(() => {
    if (report) sfx("import_done");
  }, [report]);
  useEffect(() => {
    if (error) sfx("import_error");
  }, [error]);

  return (
    <PlaybackPaused value={snap.state !== "playing"}>
      <DndRoot onNavigate={setScreen}>
        <div className="flex h-full flex-col gap-2 p-2">
          <div className="flex min-h-0 flex-1 gap-2">
            <Sidebar
              current={screen}
              collapsed={narrow || manualCollapsed}
              onNavigate={setScreen}
              badges={{ unknown: lib.status.unknown }}
              onToggle={() => setManualCollapsed((c) => !c)}
              progress={lib.progress}
              onCancelImport={cancelImport}
              offline={lib.status.offline}
              playlists={playlists}
              currentPlaylist={screen === "playlists" ? (here.playlist ?? null) : null}
              playingPlaylist={playingPlaylist}
              onPlaylistDeleted={leavePlaylist}
              onOpenPlaylist={(id) => openPlaylist(id)}
              onNewPlaylist={lib.status.tracks > 0 ? newPlaylist : undefined}
              onNewSmart={lib.status.tracks > 0 ? newSmart : undefined}
            />
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-(--radius-xl)">
              {/* «Моя волна» is one big rounded panel of the visualiser, no bar over it (owner, proto 44). */}
              {!(screen === "wave" && hasMusic) && (
                <TopBar
                  title={barTitle}
                  canBack={stack.length > 1}
                  canForward={forward.length > 0}
                  onBack={back}
                  onForward={goForward}
                />
              )}
              <main
                key={screen}
                className={cn(
                  "screen-in flex min-w-0 flex-1 flex-col [container-type:inline-size]",
                  screen === "wave" && hasMusic
                    ? "overflow-hidden bg-transparent p-0"
                    : "overflow-auto bg-bg-layer p-6",
                )}
              >
                {lib.rootNeeded && <RootPanel status={lib.status} onDone={rootChosen} />}
                {screen === "settings" ? (
                  <SettingsScreen
                    theme={appearance.theme}
                    accent={pickedAccent}
                    onTheme={(theme) => setAppearance((a) => ({ ...a, theme }))}
                    glass={appearance.glass}
                    onGlass={(glass) => setAppearance((a) => ({ ...a, glass }))}
                    zoom={appearance.zoom}
                    onZoom={(zoom) => setAppearance((a) => ({ ...a, zoom: normalizeZoom(zoom) }))}
                    onAccent={pickAccent}
                    library={lib.status}
                    onChooseLibrary={() => lib.setRootNeeded(true)}
                    onReplaySetup={() => setOnboard("setup")}
                    onReplayTips={() => setOnboard("tips")}
                    onShowDuplicates={() => setDupsOpen(true)}
                  />
                ) : screen === "wave" && hasMusic ? (
                  <WaveScreen snap={snap} onGo={goTo} />
                ) : screen === "search" && hasMusic ? (
                  <SearchScreen
                    playingId={snap.trackId}
                    version={lib.version}
                    onGo={goTo}
                    onOpenPlaylist={(id) => openPlaylist(id)}
                  />
                ) : screen === "genres" && hasMusic ? (
                  <GenresScreen
                    version={lib.version}
                    playingId={snap.trackId}
                    open={here.genre ?? null}
                    onOpen={(g) => push({ screen: "genres", open: null, genre: g })}
                    onBack={back}
                    onGo={goTo}
                  />
                ) : screen === "playlists" && here.playlist != null ? (
                  <PlaylistScreen
                    key={here.playlist}
                    id={here.playlist}
                    version={lib.version}
                    playingId={snap.trackId}
                    editName={here.fresh ?? false}
                    onGo={goTo}
                    onOpen={(id) => openPlaylist(id)}
                    onDeleted={() => leavePlaylist(here.playlist)}
                  />
                ) : hasMusic && screen === "unknown" && lib.status.unknown > 0 ? (
                  <UnknownScreen version={lib.version} playingId={snap.trackId} onGo={goTo} />
                ) : screen === "phones" ? (
                  <PhonesScreen />
                ) : screen === "tracks" && hasMusic ? (
                  <TracksScreen
                    status={lib.status}
                    version={lib.version}
                    playingId={snap.trackId}
                    onGo={goTo}
                  />
                ) : hasMusic && (screen === "albums" || screen === "artists") ? (
                  <CollectionScreen
                    key={screen}
                    kind={screen}
                    status={lib.status}
                    version={lib.version}
                    playingId={snap.trackId}
                    open={here.open}
                    onOpen={(o) => push({ screen, open: o })}
                    onBack={back}
                  />
                ) : (
                  <EmptyScreen
                    screen={screen}
                    onAdd={
                      ["wave", "albums", "artists", "tracks"].includes(screen)
                        ? addMusic
                        : undefined
                    }
                  />
                )}
              </main>
            </div>
            {queueOpen && (
              <div className="flex shrink-0 bg-bg-layer p-3 pl-0">
                <QueuePanel
                  onClose={() => setQueueOpen(false)}
                  trackKey={`${snap.trackId}-${snap.title}`}
                />
              </div>
            )}
          </div>
          <SleepBanner />
          <FocusBanner />
          <div className="t-caption bg-bg-base px-4 pt-1 text-center text-text-tertiary">
            {t("proto")}
          </div>
          <ExportHost />
          <ToPhoneHost />
          <HelpHost />
          <DropOverlay />
          <PlayerBar
            snap={snap}
            receivedAt={receivedAt}
            queueOpen={queueOpen}
            onQueue={() => setQueueOpen((o) => !o)}
          />
          {lib.status.goneQuestion != null && !error && !report && (
            <Toast
              tone="info"
              heading={t("library.goneTitle")}
              message={t("library.gone", { count: lib.status.goneQuestion })}
              closeLabel={tc("errors.close")}
              action={{ label: t("library.goneConfirm"), onClick: confirmGone }}
              onClose={dismissGone}
            />
          )}
          {updated?.justUpdated && !error && !report && (
            <Toast
              tone="info"
              heading={t("updates.updatedTitle", { version: updated.justUpdated })}
              message={firstLine(updated.notes) ?? t("updates.updatedText")}
              closeLabel={tc("errors.close")}
              timeoutMs={8000}
              onClose={() => setUpdated(null)}
            />
          )}
          {dupsFound !== null && !dupsOpen && !error && !report && (
            <Toast
              tone="info"
              heading={t("dups.foundTitle")}
              message={t("dups.found", { count: dupsFound })}
              closeLabel={tc("errors.close")}
              timeoutMs={12000}
              action={{
                label: t("dups.show"),
                onClick: () => {
                  setDupsFound(null);
                  setDupsOpen(true);
                },
              }}
              onClose={() => setDupsFound(null)}
            />
          )}
          {organize !== null && !error && !report && (
            <Toast
              tone="info"
              heading={t("organize.title")}
              message={t("organize.found", { count: organize })}
              closeLabel={tc("errors.close")}
              timeoutMs={15000}
              action={{
                label: t("organize.do"),
                onClick: () => {
                  setOrganize(null);
                  organizeLibrary(false)
                    .then((n) => notify(t("organize.done", { count: n })))
                    .catch(() => notify(t("organize.failed")));
                },
              }}
              onClose={() => setOrganize(null)}
            />
          )}
          {toast && !error && !report && (
            <Toast
              tone="info"
              heading={toast.text}
              message=""
              closeLabel={tc("errors.close")}
              timeoutMs={toast.action ? 8000 : 3000}
              action={
                toast.action
                  ? {
                      label: toast.action.label,
                      onClick: () => {
                        toast.action?.onClick();
                        setToast(null);
                      },
                    }
                  : undefined
              }
              onClose={() => setToast(null)}
            />
          )}
          {report && !error && (
            <Toast
              tone="info"
              heading={t("import.doneTitle")}
              message={[
                t("import.report", {
                  added: report.added,
                  unknown: report.unknown,
                  duplicates: report.duplicates,
                  rejected: report.rejected,
                }),
                report.rejectedReasons.length > 0
                  ? t("import.reasons", {
                      list: report.rejectedReasons.map((r) => t(`import.reason.${r}`)).join(", "),
                    })
                  : "",
                report.canEject ? t("import.eject") : "",
              ]
                .filter(Boolean)
                .join(" · ")}
              closeLabel={tc("errors.close")}
              timeoutMs={10000}
              action={{
                label: t("importReport.more"),
                onClick: () => {
                  setReportBatch(report.batch);
                  lib.clearReport();
                },
              }}
              onClose={lib.clearReport}
            />
          )}
          {error && (
            <Toast
              heading={tc("errors.title")}
              message={[
                tc(`errors.${error.error.code}`, { defaultValue: tc("errors.generic") }),
                error.file,
              ]
                .filter(Boolean)
                .join(" · ")}
              closeLabel={tc("errors.close")}
              action={
                error.error.retryable
                  ? {
                      label: tc("errors.retry"),
                      onClick: () => {
                        clearError();
                        togglePlay();
                      },
                    }
                  : undefined
              }
              actions={[
                {
                  label: t("feedback.reportBug"),
                  onClick: () => setReportErrorCode(error.error.code),
                },
              ]}
              onClose={clearError}
            />
          )}
          {reportErrorCode && (
            <FeedbackDialog
              kind="bug"
              errorCode={reportErrorCode}
              onClose={() => setReportErrorCode(null)}
            />
          )}
          {onboard === "setup" && (
            <Onboarding
              theme={appearance.theme}
              accent={pickedAccent}
              onTheme={(theme) => setAppearance((a) => ({ ...a, theme }))}
              onAccent={pickAccent}
              status={lib.status}
              onRoot={rootChosen}
              onFinish={() => setOnboard("tips")}
            />
          )}
          {onboard === "tips" && <Tips onClose={() => setOnboard(null)} />}
          {activeImport && (
            <ImportQualityDialog
              paths={activeImport}
              onClose={() => setImportRequests((all) => all.slice(1))}
              onChoose={(quality: ImportQuality) => {
                const paths = activeImport;
                setImportRequests((all) => all.slice(1));
                void importPaths(paths, quality).catch(() => notify(t("importQuality.failed")));
              }}
            />
          )}
          {dupsOpen && <DuplicatesDialog onClose={() => setDupsOpen(false)} />}
          {reportBatch !== null && (
            <ImportReportDialog
              batch={reportBatch}
              onClose={() => setReportBatch(null)}
              onUnknown={() => {
                setReportBatch(null);
                setScreen("unknown");
              }}
              onDuplicates={() => {
                setReportBatch(null);
                setDupsOpen(true);
              }}
            />
          )}
          {smartName !== null && (
            <SmartEditor
              initial={blankDraft()}
              name={smartName}
              onName={setSmartName}
              onClose={() => setSmartName(null)}
              onSave={(json) => {
                const name = smartName.trim() || t("smart.defaultName", { n: 1 });
                setSmartName(null);
                smartCreate(name, json)
                  .then((id) => openPlaylist(id))
                  .catch(() => notify(t("smart.invalid")));
              }}
            />
          )}
        </div>
      </DndRoot>
    </PlaybackPaused>
  );
}

/** The first line of release notes, for a one-line toast. */
function firstLine(text: string | null): string | null {
  const line = text?.split(/\r?\n/).find((l) => l.trim() !== "");
  return line ? line.replace(/^[#*\s-]+/, "").replace(/\*\*/g, "") : null;
}
