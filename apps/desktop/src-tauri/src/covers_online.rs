//! Covers from the Cover Art Archive (T3.3, FR-REC-009 «встроенная → файл в папке → CAA →
//! заглушка», `05` §4.6): albums without a cover that know their MusicBrainz release or release
//! group (Picard tags, the online lookup D-87) get the front cover, 500 px. Only when there is a
//! network; ≤ 4 req/s and 90 days of cache in `sirtone-net`; a cover the user chose is never
//! replaced (`cover_locked`). An album asked once in a session is not asked again until restart.
//! Albums that stay without a cover are then searched on Deezer and iTunes by artist and title
//! (D-162, `08` §4): a close match only. Then artists still without a picture get a Deezer photo and
//! tracks without any cover get the cover of the found track's album, else the artist's photo
//! (D-173). Stored with source `caa` (the column means «from the web»).

use std::collections::HashSet;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use sirtone_core::ports::{CoverSource, valid_mbid};
use sirtone_library::covers;
use sirtone_net::{Host, NetError, encode};
use sirtone_recognize::web_covers;
use tauri::{AppHandle, Manager};

use crate::library::Library;
use crate::net::NetState;

/// Albums per run.
const RUN: u32 = 200;

#[derive(Default)]
pub struct CoversOnline {
    running: AtomicBool,
    asked: Mutex<HashSet<i64>>,
    asked_web: Mutex<HashSet<i64>>,
    asked_artists: Mutex<HashSet<i64>>,
    asked_tracks: Mutex<HashSet<i64>>,
}

/// «Найти обложки» (D-162): asks every album without a cover again, now. `false` — offline.
#[tauri::command]
#[specta::specta]
pub fn covers_find_online(app: AppHandle) -> bool {
    if crate::net::offline(&app) {
        return false;
    }
    if let Some(c) = app.try_state::<CoversOnline>() {
        if let Ok(mut a) = c.asked.lock() {
            a.clear();
        }
        if let Ok(mut a) = c.asked_web.lock() {
            a.clear();
        }
        if let Ok(mut a) = c.asked_artists.lock() {
            a.clear();
        }
        if let Ok(mut a) = c.asked_tracks.lock() {
            a.clear();
        }
    }
    kick(&app);
    true
}

pub fn kick(app: &AppHandle) {
    let Some(c) = app.try_state::<CoversOnline>() else {
        return;
    };
    if crate::net::offline(app) || c.running.swap(true, Ordering::AcqRel) {
        return;
    }
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("sirtone-caa".into())
        .spawn(move || {
            sirtone_platform::power::background_thread();
            let me = app.state::<CoversOnline>();
            let n = run(&app, &me)
                + run_web(&app, &me)
                + run_artists(&app, &me)
                + run_tracks(&app, &me);
            if n > 0 {
                tracing::info!(target: "sirtone::covers", albums = n, "covers from the Cover Art Archive");
                app.state::<Library>().notify_changed(&app);
            }
            me.running.store(false, Ordering::Release);
        });
    if spawned.is_err() {
        c.running.store(false, Ordering::Release);
    }
}

fn run(app: &AppHandle, me: &CoversOnline) -> usize {
    let lib = app.state::<Library>();
    let Some(root) = lib.root() else {
        return 0;
    };
    let Ok(albums) = lib.with_read(|c| sirtone_library::online::albums_for_caa(c, RUN)) else {
        return 0;
    };
    let net = &app.state::<NetState>().0;
    let mut got = 0;
    for (album, release, group) in albums {
        if !me
            .asked
            .lock()
            .map(|mut a| a.insert(album))
            .unwrap_or(false)
        {
            continue;
        }
        // The release group's front first (any edition of the album), then the release's.
        let paths = [
            group
                .filter(|g| valid_mbid(g))
                .map(|g| format!("release-group/{g}/front-500")),
            release
                .filter(|r| valid_mbid(r))
                .map(|r| format!("release/{r}/front-500")),
        ];
        // Asked again next run unless an answer came (a cover, or «no art» for every edition).
        let forget = || {
            if let Ok(mut a) = me.asked.lock() {
                a.remove(&album);
            }
        };
        for path in paths.into_iter().flatten() {
            match net.get(Host::CoverArt, &path) {
                Ok(bytes) => {
                    let stored = lib.with_write(|c| {
                        let id = covers::store(c, &root, &bytes, CoverSource::Caa)?;
                        covers::link_album(c, album, id)
                    });
                    if stored.is_ok() {
                        got += 1;
                    }
                    break;
                }
                Err(NetError::Offline | NetError::Network(_)) => {
                    // No network right now (a laptop just woke): this album and the rest wait
                    // for the next run, not for a restart.
                    forget();
                    return got;
                }
                Err(NetError::Status(404)) => {}
                // 429/503 and the like: next run.
                Err(_) => {
                    forget();
                    break;
                }
            }
        }
    }
    got
}

/// Albums still without a cover: Deezer first, then iTunes. Closed matches only.
fn run_web(app: &AppHandle, me: &CoversOnline) -> usize {
    let lib = app.state::<Library>();
    let Some(root) = lib.root() else {
        return 0;
    };
    let Ok(albums) = lib.with_read(|c| sirtone_library::online::albums_for_web_cover(c, RUN))
    else {
        return 0;
    };
    let net = &app.state::<NetState>().0;
    let mut got = 0;
    for (album, title, artist) in albums {
        if artist.trim().is_empty()
            || !me
                .asked_web
                .lock()
                .map(|mut a| a.insert(album))
                .unwrap_or(false)
        {
            continue;
        }
        let found = fetch(
            net,
            Host::Deezer,
            web_covers::deezer_path(&artist, &title, encode),
            |j| web_covers::deezer_pick(j, &artist, &title),
            Host::DeezerImages,
        )
        .and_then(|d| match d {
            Some(b) => Ok(Some(b)),
            None => fetch(
                net,
                Host::Itunes,
                web_covers::itunes_path(&artist, &title, encode),
                |j| web_covers::itunes_pick(j, &artist, &title),
                Host::AppleImages,
            ),
        });
        match found {
            Ok(Some(bytes)) => {
                let stored = lib.with_write(|c| {
                    let id = covers::store(c, &root, &bytes, CoverSource::Caa)?;
                    covers::link_album(c, album, id)
                });
                if stored.is_ok() {
                    got += 1;
                }
            }
            Ok(None) => {}
            Err(_) => {
                // Offline, busy or an odd answer: this album waits for the next run.
                if let Ok(mut a) = me.asked_web.lock() {
                    a.remove(&album);
                }
                return got;
            }
        }
    }
    got
}

/// Search → pick a path from the answer → the image. `Ok(None)`: no confident match.
fn fetch(
    net: &sirtone_net::Net,
    host_search: Host,
    search: String,
    pick: impl Fn(&[u8]) -> Option<String>,
    host_image: Host,
) -> Result<Option<Vec<u8>>, NetError> {
    let json = match net.get(host_search, &search) {
        Ok(j) => j,
        Err(NetError::Status(_)) => return Ok(None),
        Err(e) => return Err(e),
    };
    match pick(&json) {
        Some(path) => match net.get(host_image, &path) {
            Ok(b) => Ok(Some(b)),
            Err(NetError::Status(_)) => Ok(None),
            Err(e) => Err(e),
        },
        None => Ok(None),
    }
}

/// Deezer photos for artists with playable tracks (D-189).
fn run_artists(app: &AppHandle, me: &CoversOnline) -> usize {
    let lib = app.state::<Library>();
    let Some(root) = lib.root() else {
        return 0;
    };
    let mut artists = Vec::new();
    let mut after = 0;
    while artists.len() < RUN as usize {
        let Ok(page) = lib.with_read(|c| sirtone_library::online::artists_for_photo(c, after, RUN))
        else {
            return 0;
        };
        let Some((last, _)) = page.last() else { break };
        after = *last;
        let Ok(asked) = me.asked_artists.lock() else {
            return 0;
        };
        let remaining = RUN as usize - artists.len();
        artists.extend(
            page.into_iter()
                .filter(|(id, name)| !name.trim().is_empty() && !asked.contains(id))
                .take(remaining),
        );
    }
    let net = &app.state::<NetState>().0;
    let mut got = 0;
    for (id, name) in artists {
        if !me
            .asked_artists
            .lock()
            .map(|mut a| a.insert(id))
            .unwrap_or(false)
        {
            continue;
        }
        match fetch(
            net,
            Host::Deezer,
            web_covers::deezer_artist_path(&name, encode),
            |j| web_covers::deezer_artist_pick(j, &name),
            Host::DeezerImages,
        ) {
            Ok(Some(bytes)) => {
                let stored = lib.with_write(|c| {
                    let cover = covers::store(c, &root, &bytes, CoverSource::Caa)?;
                    covers::link_artist(c, id, cover)
                });
                if stored.is_ok() {
                    got += 1;
                }
            }
            Ok(None) => {}
            Err(_) => {
                if let Ok(mut a) = me.asked_artists.lock() {
                    a.remove(&id);
                }
                return got;
            }
        }
    }
    got
}

/// Tracks without any cover: the found track's album cover, else the artist's photo (D-173).
fn run_tracks(app: &AppHandle, me: &CoversOnline) -> usize {
    let lib = app.state::<Library>();
    let Some(root) = lib.root() else {
        return 0;
    };
    let Ok(tracks) = lib.with_read(|c| sirtone_library::online::tracks_for_web_cover(c, RUN))
    else {
        return 0;
    };
    let net = &app.state::<NetState>().0;
    let mut got = 0;
    for (track, title, artist, name) in tracks {
        if name.trim().is_empty()
            || !me
                .asked_tracks
                .lock()
                .map(|mut a| a.insert(track))
                .unwrap_or(false)
        {
            continue;
        }
        let found = fetch(
            net,
            Host::Deezer,
            web_covers::deezer_track_path(&name, &title, encode),
            |j| web_covers::deezer_track_pick(j, &name, &title),
            Host::DeezerImages,
        );
        let stored = match found {
            Ok(Some(bytes)) => lib.with_write(|c| {
                let cover = covers::store(c, &root, &bytes, CoverSource::Caa)?;
                covers::link_track(c, track, cover).map(|()| true)
            }),
            // No confident match: the artist's photo, if there is one; else the placeholder.
            Ok(None) => lib.with_write(|c| match covers::artist_photo(c, artist)? {
                Some(cover) => covers::link_track(c, track, cover).map(|()| true),
                None => Ok(false),
            }),
            Err(_) => {
                if let Ok(mut a) = me.asked_tracks.lock() {
                    a.remove(&track);
                }
                return got;
            }
        };
        if matches!(stored, Ok(true)) {
            got += 1;
        }
    }
    got
}
