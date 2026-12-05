//! Opening `library.db` (docs/03 §7): pragmas by medium, forward-only migrations, `meta` keys.

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use rusqlite_migration::{M, Migrations};

use crate::error::LibraryError;

/// Where the database lives decides the journal mode (docs/03 §7).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Medium {
    /// Fixed disk: WAL + `synchronous=NORMAL`.
    Fixed,
    /// Removable drive (portable mode on a flash drive): rollback journal + `synchronous=FULL`,
    /// no `-wal/-shm` files that could be lost when the stick is pulled.
    Removable,
}

const MIGRATIONS: &[M<'static>] = &[
    M::up(include_str!("../migrations/0001_init.sql")),
    M::up(include_str!("../migrations/0002_wave.sql")),
    M::up(include_str!("../migrations/0003_fs.sql")),
    M::up(include_str!("../migrations/0004_dup.sql")),
    M::up(include_str!("../migrations/0005_artists.sql")),
    M::up(include_str!("../migrations/0006_continuation.sql")),
    M::up(include_str!("../migrations/0007_loudness.sql")),
    M::up(include_str!("../migrations/0008_transfer.sql")),
    M::up(include_str!("../migrations/0009_copies.sql")),
    M::up(include_str!("../migrations/0010_web_covers.sql")),
    M::up(include_str!("../migrations/0011_search_history.sql")),
    M::up(include_str!("../migrations/0012_auto.sql")),
];

/// Current schema version (`PRAGMA user_version` and `meta.schema_version`).
pub const SCHEMA_VERSION: usize = MIGRATIONS.len();

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn pragmas(conn: &Connection, medium: Medium) -> rusqlite::Result<()> {
    let journal = match medium {
        Medium::Fixed => "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;",
        Medium::Removable => "PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;",
    };
    conn.execute_batch(journal)?;
    conn.execute_batch(
        "PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY;
         PRAGMA mmap_size=268435456; PRAGMA cache_size=-65536; PRAGMA busy_timeout=5000;",
    )
}

/// Opens (or creates) the database, migrates it forward and fills `meta` on first creation.
pub fn open(path: &Path, medium: Medium) -> Result<Connection, LibraryError> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut conn = Connection::open(path)?;
    pragmas(&conn, medium)?;
    migrate(&mut conn)?;
    Ok(conn)
}

/// Opens an existing library only: never creates the file or its folders. A configured root
/// whose database is gone (renamed folder, another stick on the same letter) must stay offline
/// instead of silently getting a new empty library (docs/05 §7).
pub fn open_existing(path: &Path, medium: Medium) -> Result<Connection, LibraryError> {
    if !path.is_file() {
        return Err(LibraryError::Io(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            "library.db not found",
        )));
    }
    let mut conn = Connection::open_with_flags(
        path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    pragmas(&conn, medium)?;
    migrate(&mut conn)?;
    Ok(conn)
}

/// In-memory database with the full schema (tests, benchmarks).
pub fn open_in_memory() -> Result<Connection, LibraryError> {
    let mut conn = Connection::open_in_memory()?;
    conn.execute_batch("PRAGMA foreign_keys=ON;")?;
    migrate(&mut conn)?;
    Ok(conn)
}

fn migrate(conn: &mut Connection) -> Result<(), LibraryError> {
    Migrations::from_slice(MIGRATIONS)
        .to_latest(conn)
        .map_err(|e| LibraryError::Migration(e.to_string()))?;
    let tx = conn.transaction()?;
    let existing: Option<String> = tx
        .query_row(
            "SELECT value FROM meta WHERE key = 'library_uid'",
            [],
            |r| r.get(0),
        )
        .optional()?;
    if existing.is_none() {
        tx.execute(
            "INSERT INTO meta(key, value) VALUES ('library_uid', ?1), ('created_at', ?2)",
            params![uuid::Uuid::now_v7().to_string(), now_ms().to_string()],
        )?;
    }
    tx.execute(
        "INSERT INTO meta(key, value) VALUES ('schema_version', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![SCHEMA_VERSION.to_string()],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn meta(conn: &Connection, key: &str) -> Result<Option<String>, LibraryError> {
    Ok(conn
        .query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
        .optional()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_are_valid_and_idempotent() {
        Migrations::from_slice(MIGRATIONS).validate().unwrap();
        let dir = std::env::temp_dir().join(format!("sirtone-lib-{}", std::process::id()));
        let path = dir.join("library.db");
        let _ = std::fs::remove_dir_all(&dir);
        let uid = {
            let c = open(&path, Medium::Fixed).unwrap();
            let mode: String = c
                .query_row("PRAGMA journal_mode", [], |r| r.get(0))
                .unwrap();
            assert_eq!(mode, "wal");
            meta(&c, "library_uid").unwrap().unwrap()
        };
        // Reopen: same library, nothing re-created.
        let c = open(&path, Medium::Fixed).unwrap();
        assert_eq!(meta(&c, "library_uid").unwrap().unwrap(), uid);
        assert_eq!(
            meta(&c, "schema_version").unwrap(),
            Some(SCHEMA_VERSION.to_string())
        );
        let v: i64 = c
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(v as usize, SCHEMA_VERSION);
        drop(c);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The owner's library was created by 0001 (prototypes 0.5–0.8): 0002 must keep every row,
    /// the search index and the covers, and add the journal next to them.
    #[test]
    fn upgrade_from_0001_keeps_data() {
        use crate::repo::{artist_get_or_create, track_count, track_insert};
        let dir = std::env::temp_dir().join(format!("sirtone-lib-up-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("library.db");
        let t = {
            let mut c = Connection::open(&path).unwrap();
            c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
            Migrations::from_slice(&MIGRATIONS[..1])
                .to_latest(&mut c)
                .unwrap();
            let a = artist_get_or_create(&c, "Кино").unwrap();
            let t = track_insert(&mut c, &crate::wave::tests::new_track("Город.flac", a)).unwrap();
            c.execute(
                "INSERT INTO cover(hash, source, width, height, created_at) VALUES ('h', 'embedded', 1, 1, 0)",
                [],
            )
            .unwrap();
            t
        };
        let c = open(&path, Medium::Fixed).unwrap();
        assert_eq!(track_count(&c).unwrap(), 1);
        let found: i64 = c
            .query_row(
                "SELECT rowid FROM search_fts WHERE search_fts MATCH 'город'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(found, t);
        let covers: i64 = c
            .query_row("SELECT count(*) FROM cover", [], |r| r.get(0))
            .unwrap();
        assert_eq!(covers, 1);
        let liked: Option<i64> = c
            .query_row("SELECT liked_at FROM track WHERE id = ?1", [t], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(liked, None);
        for table in [
            "play_event",
            "feedback",
            "track_features",
            "wave_state",
            "event_pref",
        ] {
            let n: i64 = c
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(n, 1, "{table}");
        }
        drop(c);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn removable_medium_uses_rollback_journal() {
        let dir = std::env::temp_dir().join(format!("sirtone-lib-rm-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let c = open(&dir.join("library.db"), Medium::Removable).unwrap();
        let mode: String = c
            .query_row("PRAGMA journal_mode", [], |r| r.get(0))
            .unwrap();
        assert_eq!(mode, "delete");
        drop(c);
        assert!(!dir.join("library.db-wal").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn schema_has_fts_and_keyset_indexes() {
        let c = open_in_memory().unwrap();
        for name in [
            "search_fts",
            "search_tri",
            "ix_track_title",
            "ix_track_added",
            "fs_journal",
        ] {
            let n: i64 = c
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE name = ?1",
                    [name],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(n, 1, "{name}");
        }
    }
}

/// D-66: a migration is frozen once a prototype shipped it to the owner's PC (0001 since 0.5,
/// 0002–0003 since 0.9). Schema changes go into a new file. Line endings are normalised so
/// checkouts do not matter.
#[cfg(test)]
mod frozen {
    const FROZEN: &[(&str, &str, &str)] = &[
        (
            "0001_init.sql",
            include_str!("../migrations/0001_init.sql"),
            "bb3f77ac9688b26753a51718a33e66a1d0149515e6b572ed310874d9e85b17d8",
        ),
        (
            "0002_wave.sql",
            include_str!("../migrations/0002_wave.sql"),
            "afa6a810efebaae0994711175d1cb22115151c3dd80675a7c4337e4544aff267",
        ),
        (
            "0003_fs.sql",
            include_str!("../migrations/0003_fs.sql"),
            "7266cb76e1aaaf258d8982407cd4265a90521a4ca819d70ff66b2a9c86c4f56b",
        ),
        (
            "0004_dup.sql",
            include_str!("../migrations/0004_dup.sql"),
            "943945b1b17d646cf5493b91764c1374089049f9dba80a5f276929ba1895c762",
        ),
        (
            "0005_artists.sql",
            include_str!("../migrations/0005_artists.sql"),
            "cee5e34208836b5575793946fceec61e904c628bca71962cf7ae79275a8e0128",
        ),
    ];

    #[test]
    fn shipped_migrations_are_frozen() {
        for (name, sql, want) in FROZEN {
            let sql = sql.replace("\r\n", "\n");
            let hash = blake3::hash(sql.as_bytes()).to_hex().to_string();
            assert_eq!(
                hash, *want,
                "{name} changed — add a new migration instead (D-66)"
            );
        }
    }

    #[test]
    fn auto_migration_preserves_data_from_both_version_eleven_branches() {
        use super::{Connection, MIGRATIONS, Migrations};

        for prototype in [false, true] {
            let mut connection = Connection::open_in_memory().unwrap();
            Migrations::from_slice(&MIGRATIONS[..if prototype { 10 } else { 11 }])
                .to_latest(&mut connection)
                .unwrap();
            if prototype {
                let sql = include_str!("../migrations/0012_auto.sql");
                connection
                    .execute_batch(sql.split("-- A device").next().unwrap())
                    .unwrap();
                connection.execute_batch("INSERT INTO auto_settings VALUES ('test', 'kept', 0); PRAGMA user_version=11;").unwrap();
            } else {
                connection
                    .execute_batch("INSERT INTO search_history VALUES ('test', 'kept', 0);")
                    .unwrap();
            }
            Migrations::from_slice(MIGRATIONS)
                .to_latest(&mut connection)
                .unwrap();
            for table in ["auto_settings", "search_history"] {
                let count: u32 = connection
                    .query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
                    .unwrap();
                assert_eq!(count, u32::from((table == "auto_settings") == prototype));
            }
        }
    }
}
