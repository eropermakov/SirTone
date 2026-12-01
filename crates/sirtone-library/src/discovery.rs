//! Local discovery shelves for an empty search (FR-SRCH-006).  They deliberately only read the
//! library: opening search must never affect play history or the taste model.

use rusqlite::{Connection, OptionalExtension, params};

use crate::collection::{AlbumRow, TRACK_COLS, track_row};
use crate::error::LibraryError;
use crate::repo::TrackRow;

const DAY_MS: i64 = 24 * 60 * 60 * 1000;

fn album_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<AlbumRow> {
    Ok(AlbumRow {
        id: r.get(0)?,
        title: r.get(1)?,
        artist: r.get(2)?,
        year: r.get(3)?,
        tracks: r.get(4)?,
        cover_id: r.get(5)?,
        cover: r.get(6)?,
        added_at: r.get(7)?,
    })
}

const ALBUMS: &str = "SELECT al.id, al.title, a.name, al.year, \
    (SELECT count(*) FROM track t WHERE t.album_id = al.id AND t.state = 'ok') AS n, \
    al.cover_id, cv.hash, \
    (SELECT coalesce(max(t.added_at), 0) FROM track t WHERE t.album_id = al.id AND t.state = 'ok') AS added \
    FROM album al JOIN artist a ON a.id = al.album_artist_id \
    LEFT JOIN cover cv ON cv.id = al.cover_id \
    WHERE n > 0";

/// Albums with the newest playable track first.  This is a shelf rather than the collection's
/// alphabetic page, so an import becomes visible immediately.
pub fn recent_albums(conn: &Connection, limit: u32) -> Result<Vec<AlbumRow>, LibraryError> {
    let mut st = conn.prepare_cached(&format!(
        "{ALBUMS} ORDER BY added DESC, al.id DESC LIMIT ?1"
    ))?;
    Ok(st
        .query_map([limit], album_row)?
        .collect::<Result<_, _>>()?)
}

/// A stable pseudo-random slot for a local calendar day.  Including the library UID means two
/// different libraries do not get the same fixed rotation merely because their ids match.
pub fn daily_slot(library_uid: &str, now_ms: i64, len: usize) -> Option<usize> {
    if len == 0 {
        return None;
    }
    let day = now_ms.div_euclid(DAY_MS);
    let hash = blake3::hash(format!("{library_uid}:{day}").as_bytes());
    let bytes: [u8; 8] = hash.as_bytes()[..8].try_into().ok()?;
    Some((u64::from_le_bytes(bytes) % len as u64) as usize)
}

/// One album for the current local day.  Its identity remains stable until the next day, while a
/// library change may naturally replace it if the old position no longer exists.
pub fn album_of_day(
    conn: &Connection,
    library_uid: &str,
    now_ms: i64,
) -> Result<Option<AlbumRow>, LibraryError> {
    let count: i64 = conn.query_row(
        "SELECT count(*) FROM album al WHERE EXISTS\
         (SELECT 1 FROM track t WHERE t.album_id = al.id AND t.state = 'ok')",
        [],
        |r| r.get(0),
    )?;
    let Some(offset) = daily_slot(library_uid, now_ms, count.max(0) as usize) else {
        return Ok(None);
    };
    Ok(conn
        .query_row(
            &format!("{ALBUMS} ORDER BY al.id LIMIT 1 OFFSET ?1"),
            [offset as i64],
            album_row,
        )
        .optional()?)
}

/// One deterministic daily random choice from playable tracks.  The endpoint is intentionally
/// read-only; playback is the only action that can add a history event.
pub fn random_track(
    conn: &Connection,
    library_uid: &str,
    now_ms: i64,
) -> Result<Option<TrackRow>, LibraryError> {
    let count: i64 = conn.query_row("SELECT count(*) FROM track WHERE state = 'ok'", [], |r| {
        r.get(0)
    })?;
    let Some(offset) = daily_slot(
        &format!("track:{library_uid}"),
        now_ms,
        count.max(0) as usize,
    ) else {
        return Ok(None);
    };
    Ok(conn
        .query_row(
            &format!(
                "SELECT {TRACK_COLS} FROM track t LEFT JOIN album al ON al.id = t.album_id \
                      WHERE t.state = 'ok' ORDER BY t.id LIMIT 1 OFFSET ?1"
            ),
            params![offset as i64],
            track_row,
        )
        .optional()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::repo::{
        Identity, NewTrack, album_get_or_create, artist_get_or_create, track_insert,
    };

    fn add(c: &mut Connection, album: &str, title: &str) {
        let artist = artist_get_or_create(c, "Artist").unwrap();
        let album = album_get_or_create(c, album, artist, Some(2026)).unwrap();
        track_insert(
            c,
            &NewTrack {
                rel_path: format!("{title}.mp3"),
                size_bytes: 1,
                mtime_ms: 0,
                content_hash: format!("hash-{title}"),
                container: "mp3".into(),
                codec: "mp3".into(),
                lossless: false,
                sample_rate: None,
                channels: None,
                duration_ms: 180_000,
                title: title.into(),
                album_id: Some(album),
                disc_no: None,
                track_no: None,
                year: None,
                identity: Identity::Inferred,
                identity_conf: 0.9,
                unknown_reason: None,
                artists: vec![artist],
            },
        )
        .unwrap();
    }

    #[test]
    fn shelves_are_stable_and_read_only() {
        let mut c = open_in_memory().unwrap();
        add(&mut c, "First", "one");
        add(&mut c, "Second", "two");
        c.execute(
            "UPDATE track SET added_at = CASE title WHEN 'one' THEN 1 ELSE 2 END",
            [],
        )
        .unwrap();
        assert_eq!(recent_albums(&c, 2).unwrap()[0].title, "Second");
        let day = 2_000 * DAY_MS;
        assert_eq!(daily_slot("uid", day, 2), daily_slot("uid", day, 2));
        assert_ne!(daily_slot("uid", day, 2), None);
        assert!(album_of_day(&c, "uid", day).unwrap().is_some());
        assert!(random_track(&c, "uid", day).unwrap().is_some());
        let plays: i64 = c
            .query_row("SELECT sum(play_count) FROM track", [], |r| r.get(0))
            .unwrap();
        assert_eq!(plays, 0);
    }
}
