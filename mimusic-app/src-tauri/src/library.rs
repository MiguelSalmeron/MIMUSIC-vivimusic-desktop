// Local library — SQLite via rusqlite. Songs cache, favorites, history, playlists.
use crate::youtube::SongMeta;
use parking_lot::Mutex;
use rusqlite::Connection;
use serde::Serialize;
use std::path::Path;

pub struct Library {
    conn: Mutex<Connection>,
}

#[derive(Serialize)]
pub struct Playlist {
    pub id: i64,
    pub name: String,
}

impl Library {
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        let mut conn = Connection::open(path)?;
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS songs (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                duration_secs INTEGER NOT NULL DEFAULT 0,
                thumbnail TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS favorites (
                song_id TEXT PRIMARY KEY REFERENCES songs(id),
                added_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                song_id TEXT NOT NULL REFERENCES songs(id),
                played_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS playlists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS playlist_songs (
                playlist_id INTEGER NOT NULL REFERENCES playlists(id),
                song_id TEXT NOT NULL REFERENCES songs(id),
                position INTEGER NOT NULL,
                PRIMARY KEY (playlist_id, song_id)
            );
            CREATE INDEX IF NOT EXISTS idx_favorites_added_at ON favorites(added_at DESC);
            CREATE INDEX IF NOT EXISTS idx_history_played_at ON history(played_at DESC);
            CREATE INDEX IF NOT EXISTS idx_playlist_songs_pos ON playlist_songs(playlist_id, position);

            -- App config (key-value, used for OAuth client_id/secret)
            CREATE TABLE IF NOT EXISTS app_config (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            -- YouTube Music OAuth credentials (single user)
            CREATE TABLE IF NOT EXISTS ytmusic_credentials (
                id            INTEGER PRIMARY KEY CHECK (id = 1),
                access_token  TEXT NOT NULL,
                refresh_token TEXT NOT NULL,
                scope         TEXT NOT NULL,
                token_type    TEXT NOT NULL,
                expires_at    INTEGER NOT NULL,
                account_email TEXT,
                account_name  TEXT
            );

            -- YouTube Music playlists cache
            CREATE TABLE IF NOT EXISTS ytmusic_playlists (
                id            TEXT PRIMARY KEY,
                title         TEXT NOT NULL,
                description   TEXT NOT NULL DEFAULT '',
                item_count    INTEGER NOT NULL DEFAULT 0,
                thumbnail     TEXT NOT NULL DEFAULT '',
                privacy       TEXT NOT NULL DEFAULT 'private',
                kind          TEXT NOT NULL DEFAULT 'user',
                synced_at     INTEGER NOT NULL
            );

            -- YouTube Music playlist items cache.
            -- PK is (playlist_id, position) so the same video can appear more
            -- than once in a playlist (YouTube Music allows duplicates).
            CREATE TABLE IF NOT EXISTS ytmusic_playlist_items (
                playlist_id   TEXT NOT NULL,
                video_id      TEXT NOT NULL,
                position      INTEGER NOT NULL,
                title         TEXT NOT NULL,
                artist        TEXT NOT NULL,
                duration_secs INTEGER NOT NULL DEFAULT 0,
                thumbnail     TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (playlist_id, position),
                UNIQUE (playlist_id, position)
            );
            CREATE INDEX IF NOT EXISTS idx_ytmusic_items_pos
                ON ytmusic_playlist_items(playlist_id, position);
            CREATE INDEX IF NOT EXISTS idx_ytmusic_items_vid
                ON ytmusic_playlist_items(playlist_id, video_id);
            "#,
        )?;

        // ── Migrations (PRAGMA user_version) ──
        // v0 = no migrations applied (fresh DBs created with full schema above
        // start at v0 too, but already have all columns — migrations are
        // idempotent so re-running them is safe).
        //
        // IMPORTANT: CREATE TABLE IF NOT EXISTS does NOT alter existing tables.
        // Schema changes for already-deployed DBs live only in the migration
        // blocks below.
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;

        // v0 → v1: add `kind` column to ytmusic_playlists (schema was
        // introduced mid-development; existing DBs lack this column).
        if version < 1 {
            let has_kind: i64 = conn.query_row(
                "SELECT COUNT(*) FROM pragma_table_info('ytmusic_playlists') WHERE name='kind'",
                [],
                |r| r.get(0),
            )?;
            if has_kind == 0 {
                conn.execute(
                    "ALTER TABLE ytmusic_playlists ADD COLUMN kind TEXT NOT NULL DEFAULT 'user'",
                    [],
                )?;
            }
            conn.execute("PRAGMA user_version = 1", [])?;
        }

        // Re-read version after possible v1 bump so v0 DBs also apply v2.
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;

        // v1 → v2: allow duplicate video_id per playlist by switching PK to
        // (playlist_id, position). YT Music permits the same track more than
        // once; the old PRIMARY KEY (playlist_id, video_id) crashed sync with
        // UNIQUE constraint failed.
        if version < 2 {
            let tx = conn.transaction()?;
            tx.execute_batch(
                r#"
                CREATE TABLE ytmusic_playlist_items_new (
                    playlist_id   TEXT NOT NULL,
                    video_id      TEXT NOT NULL,
                    position      INTEGER NOT NULL,
                    title         TEXT NOT NULL,
                    artist        TEXT NOT NULL,
                    duration_secs INTEGER NOT NULL DEFAULT 0,
                    thumbnail     TEXT NOT NULL DEFAULT '',
                    PRIMARY KEY (playlist_id, position),
                    UNIQUE (playlist_id, position)
                );
                "#,
            )?;
            // GROUP BY playlist_id, position keeps one row per slot if the old
            // table somehow had corrupt duplicate positions.
            tx.execute_batch(
                r#"
                INSERT INTO ytmusic_playlist_items_new
                    (playlist_id, video_id, position, title, artist, duration_secs, thumbnail)
                SELECT playlist_id, video_id, position, title, artist, duration_secs, thumbnail
                FROM ytmusic_playlist_items
                GROUP BY playlist_id, position;
                DROP TABLE ytmusic_playlist_items;
                ALTER TABLE ytmusic_playlist_items_new RENAME TO ytmusic_playlist_items;
                CREATE INDEX IF NOT EXISTS idx_ytmusic_items_pos
                    ON ytmusic_playlist_items(playlist_id, position);
                CREATE INDEX IF NOT EXISTS idx_ytmusic_items_vid
                    ON ytmusic_playlist_items(playlist_id, video_id);
                PRAGMA user_version = 2;
                "#,
            )?;
            tx.commit()?;
        }

        Ok(Self { conn: Mutex::new(conn) })
    }

    fn upsert_song(conn: &Connection, s: &SongMeta) -> rusqlite::Result<()> {
        conn.execute(
            "INSERT INTO songs (id,title,artist,duration_secs,thumbnail)
             VALUES (?1,?2,?3,?4,?5)
             ON CONFLICT(id) DO UPDATE SET title=?2,artist=?3,duration_secs=?4,thumbnail=?5",
            rusqlite::params![s.id, s.title, s.artist, s.duration_secs, s.thumbnail],
        )?;
        Ok(())
    }

    /// Upsert a song's metadata only (no favorite/history side effects).
    /// Used when syncing from external sources like YouTube Music playlists.
    pub fn upsert_song_meta(&self, s: &SongMeta) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        Self::upsert_song(&conn, s)?;
        Ok(())
    }

    pub fn add_favorite(&self, s: &SongMeta, now: i64) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        Self::upsert_song(&conn, s)?;
        conn.execute(
            "INSERT OR IGNORE INTO favorites (song_id, added_at) VALUES (?1,?2)",
            rusqlite::params![s.id, now],
        )?;
        Ok(())
    }

    pub fn remove_favorite(&self, id: &str) -> anyhow::Result<()> {
        self.conn.lock()
            .execute("DELETE FROM favorites WHERE song_id=?1", [id])?;
        Ok(())
    }

    pub fn is_favorite(&self, id: &str) -> anyhow::Result<bool> {
        let conn = self.conn.lock();
        let n: i64 = conn.query_row(
            "SELECT COUNT(*) FROM favorites WHERE song_id=?1",
            [id],
            |r| r.get(0),
        )?;
        Ok(n > 0)
    }

    pub fn list_favorites(&self) -> anyhow::Result<Vec<SongMeta>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT s.id,s.title,s.artist,s.duration_secs,s.thumbnail
             FROM favorites f JOIN songs s ON s.id=f.song_id
             ORDER BY f.added_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(SongMeta {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    artist: r.get(2)?,
                    duration_secs: r.get(3)?,
                    thumbnail: r.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn add_history(&self, s: &SongMeta, now: i64) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        Self::upsert_song(&conn, s)?;
        conn.execute(
            "INSERT INTO history (song_id, played_at) VALUES (?1,?2)",
            rusqlite::params![s.id, now],
        )?;
        Ok(())
    }

    pub fn list_history(&self, limit: i64) -> anyhow::Result<Vec<SongMeta>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT s.id,s.title,s.artist,s.duration_secs,s.thumbnail
             FROM history h JOIN songs s ON s.id=h.song_id
             GROUP BY s.id ORDER BY MAX(h.played_at) DESC LIMIT ?1",
        )?;
        let rows = stmt
            .query_map([limit], |r| {
                Ok(SongMeta {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    artist: r.get(2)?,
                    duration_secs: r.get(3)?,
                    thumbnail: r.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn create_playlist(&self, name: &str) -> anyhow::Result<i64> {
        let conn = self.conn.lock();
        conn.execute("INSERT INTO playlists (name) VALUES (?1)", [name])?;
        Ok(conn.last_insert_rowid())
    }

    pub fn list_playlists(&self) -> anyhow::Result<Vec<Playlist>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare("SELECT id,name FROM playlists ORDER BY id DESC")?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Playlist { id: r.get(0)?, name: r.get(1)? })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn add_to_playlist(&self, playlist_id: i64, s: &SongMeta) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        Self::upsert_song(&conn, s)?;
        let pos: i64 = conn.query_row(
            "SELECT COALESCE(MAX(position),-1)+1 FROM playlist_songs WHERE playlist_id=?1",
            [playlist_id],
            |r| r.get(0),
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO playlist_songs (playlist_id,song_id,position) VALUES (?1,?2,?3)",
            rusqlite::params![playlist_id, s.id, pos],
        )?;
        Ok(())
    }

    pub fn list_playlist_songs(&self, playlist_id: i64) -> anyhow::Result<Vec<SongMeta>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT s.id,s.title,s.artist,s.duration_secs,s.thumbnail
             FROM playlist_songs ps JOIN songs s ON s.id=ps.song_id
             WHERE ps.playlist_id=?1 ORDER BY ps.position",
        )?;
        let rows = stmt
            .query_map([playlist_id], |r| {
                Ok(SongMeta {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    artist: r.get(2)?,
                    duration_secs: r.get(3)?,
                    thumbnail: r.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    // ── App config (key-value) ──
    pub fn config_get(&self, key: &str) -> anyhow::Result<Option<String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare("SELECT value FROM app_config WHERE key=?1")?;
        let mut rows = stmt.query([key])?;
        if let Some(row) = rows.next()? {
            Ok(Some(row.get(0)?))
        } else {
            Ok(None)
        }
    }

    pub fn config_set(&self, key: &str, value: &str) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO app_config (key,value) VALUES (?1,?2)
             ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            rusqlite::params![key, value],
        )?;
        Ok(())
    }

    pub fn config_delete(&self, key: &str) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM app_config WHERE key=?1", [key])?;
        Ok(())
    }

    // ── YouTube Music credentials ──
    pub fn ytmusic_get_credentials(&self) -> anyhow::Result<Option<crate::ytmusic::StoredCredentials>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT access_token, refresh_token, scope, token_type, expires_at,
                    account_email, account_name
             FROM ytmusic_credentials WHERE id=1",
        )?;
        let mut rows = stmt.query([])?;
        if let Some(row) = rows.next()? {
            Ok(Some(crate::ytmusic::StoredCredentials {
                access_token: row.get(0)?,
                refresh_token: row.get(1)?,
                scope: row.get(2)?,
                token_type: row.get(3)?,
                expires_at: row.get(4)?,
                account_email: row.get(5)?,
                account_name: row.get(6)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn ytmusic_save_credentials(&self, c: &crate::ytmusic::StoredCredentials) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO ytmusic_credentials
                (id, access_token, refresh_token, scope, token_type, expires_at, account_email, account_name)
             VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                access_token=excluded.access_token,
                refresh_token=excluded.refresh_token,
                scope=excluded.scope,
                token_type=excluded.token_type,
                expires_at=excluded.expires_at,
                account_email=COALESCE(excluded.account_email, ytmusic_credentials.account_email),
                account_name=COALESCE(excluded.account_name, ytmusic_credentials.account_name)",
            rusqlite::params![
                c.access_token, c.refresh_token, c.scope, c.token_type,
                c.expires_at, c.account_email, c.account_name
            ],
        )?;
        Ok(())
    }

    pub fn ytmusic_update_tokens(
        &self,
        access_token: &str,
        expires_at: i64,
        scope: &str,
        token_type: &str,
    ) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE ytmusic_credentials
             SET access_token=?1, expires_at=?2, scope=?3, token_type=?4
             WHERE id=1",
            rusqlite::params![access_token, expires_at, scope, token_type],
        )?;
        Ok(())
    }

    pub fn ytmusic_clear(&self) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM ytmusic_credentials", [])?;
        conn.execute("DELETE FROM ytmusic_playlists", [])?;
        conn.execute("DELETE FROM ytmusic_playlist_items", [])?;
        Ok(())
    }

    // ── YouTube Music playlist cache ──
    pub fn ytmusic_upsert_playlist(&self, p: &crate::ytmusic::CachedPlaylist) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO ytmusic_playlists
                (id, title, description, item_count, thumbnail, privacy, kind, synced_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
             ON CONFLICT(id) DO UPDATE SET
                title=excluded.title,
                description=excluded.description,
                item_count=excluded.item_count,
                thumbnail=excluded.thumbnail,
                privacy=excluded.privacy,
                kind=excluded.kind,
                synced_at=excluded.synced_at",
            rusqlite::params![
                p.id, p.title, p.description, p.item_count,
                p.thumbnail, p.privacy, p.kind, p.synced_at
            ],
        )?;
        Ok(())
    }

    pub fn ytmusic_replace_playlist_items(
        &self,
        playlist_id: &str,
        items: &[crate::ytmusic::CachedPlaylistItem],
    ) -> anyhow::Result<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM ytmusic_playlist_items WHERE playlist_id=?1",
            [playlist_id],
        )?;
        {
            let mut stmt = tx.prepare(
                "INSERT INTO ytmusic_playlist_items
                    (playlist_id, video_id, position, title, artist, duration_secs, thumbnail)
                 VALUES (?1,?2,?3,?4,?5,?6,?7)",
            )?;
            for it in items {
                stmt.execute(rusqlite::params![
                    playlist_id, it.video_id, it.position,
                    it.title, it.artist, it.duration_secs, it.thumbnail
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn ytmusic_list_playlists(&self) -> anyhow::Result<Vec<crate::ytmusic::CachedPlaylist>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, title, description, item_count, thumbnail, privacy, kind, synced_at
             FROM ytmusic_playlists
             ORDER BY (kind='user') DESC, title COLLATE NOCASE",
        )?;
        let mut rows = stmt
            .query_map([], |r| {
                Ok(crate::ytmusic::CachedPlaylist {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    description: r.get(2)?,
                    item_count: r.get(3)?,
                    thumbnail: r.get(4)?,
                    privacy: r.get(5)?,
                    kind: r.get(6)?,
                    synced_at: r.get(7)?,
                    // Filled below from items table.
                    cached_item_count: 0,
                    fallback_thumbs: Vec::new(),
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        // Enrich with real local item count + up to 4 item thumbnails for
        // card fallback mosaics. 2 queries per playlist; N is typically < 60.
        for p in &mut rows {
            p.cached_item_count = conn
                .query_row(
                    "SELECT COUNT(*) FROM ytmusic_playlist_items WHERE playlist_id=?1",
                    [&p.id],
                    |r| r.get(0),
                )
                .unwrap_or(0);

            let mut thumb_stmt = conn.prepare(
                "SELECT thumbnail FROM ytmusic_playlist_items
                 WHERE playlist_id=?1 AND thumbnail != ''
                 ORDER BY position LIMIT 4",
            )?;
            let thumbs = thumb_stmt
                .query_map([&p.id], |r| r.get::<_, String>(0))?
                .filter_map(|r| r.ok())
                .filter(|t| !t.is_empty())
                .collect::<Vec<_>>();
            p.fallback_thumbs = thumbs;
        }

        Ok(rows)
    }

    pub fn ytmusic_get_playlist_items(
        &self,
        playlist_id: &str,
    ) -> anyhow::Result<Vec<crate::ytmusic::CachedPlaylistItem>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT playlist_id, video_id, position, title, artist, duration_secs, thumbnail
             FROM ytmusic_playlist_items WHERE playlist_id=?1 ORDER BY position",
        )?;
        let rows = stmt
            .query_map([playlist_id], |r| {
                Ok(crate::ytmusic::CachedPlaylistItem {
                    playlist_id: r.get(0)?,
                    video_id: r.get(1)?,
                    position: r.get(2)?,
                    title: r.get(3)?,
                    artist: r.get(4)?,
                    duration_secs: r.get(5)?,
                    thumbnail: r.get(6)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    /// Remove a playlist and its items from the cache (used by auto-sync when
    /// a playlist no longer exists remotely).
    pub fn ytmusic_delete_playlist(&self, playlist_id: &str) -> anyhow::Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "DELETE FROM ytmusic_playlist_items WHERE playlist_id=?1",
            [playlist_id],
        )?;
        conn.execute("DELETE FROM ytmusic_playlists WHERE id=?1", [playlist_id])?;
        Ok(())
    }
}

#[cfg(test)]
mod schema_tests {
    use super::*;
    use std::path::PathBuf;

    /// Opens a copy of the developer DB (if present) and asserts v2 PK migration.
    #[test]
    fn migrates_to_v2_pk_by_position() {
        let home = std::env::var("HOME").unwrap_or_default();
        let candidates = [
            PathBuf::from(&home).join(".local/share/com.mimusic.desktop/mimusic.db"),
            PathBuf::from(&home).join(".local/share/mimusic/mimusic.db"),
        ];
        let src = candidates.into_iter().find(|p| p.exists());
        let Some(src) = src else {
            eprintln!("skip: no local mimusic.db");
            return;
        };
        let tmp = std::env::temp_dir().join("mimusic-migrate-test.db");
        std::fs::copy(&src, &tmp).expect("copy db");
        let before_items: i64 = {
            let c = Connection::open(&tmp).unwrap();
            c.query_row("SELECT COUNT(*) FROM ytmusic_playlist_items", [], |r| r.get(0))
                .unwrap_or(0)
        };
        let lib = Library::open(&tmp).expect("open/migrate");
        drop(lib);
        let conn = Connection::open(&tmp).unwrap();
        let v: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, 2, "user_version should be 2");
        let sql: String = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE name='ytmusic_playlist_items'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(
            sql.contains("PRIMARY KEY (playlist_id, position)")
                || sql.contains("PRIMARY KEY(playlist_id, position)"),
            "unexpected schema: {sql}"
        );
        let after_items: i64 = conn
            .query_row("SELECT COUNT(*) FROM ytmusic_playlist_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(before_items, after_items, "items must survive migration");
        println!("migration ok: version={v} items={after_items}");
        let _ = std::fs::remove_file(&tmp);
    }
}

#[cfg(test)]
mod live_migrate {
    use super::*;
    use std::path::PathBuf;

    /// One-shot: `MIGRATE_LIVE=1 cargo test live_migrate -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn open_live_db() {
        let path = PathBuf::from(std::env::var("HOME").unwrap())
            .join(".local/share/com.mimusic.desktop/mimusic.db");
        let lib = Library::open(&path).expect("open live");
        drop(lib);
        let conn = Connection::open(&path).unwrap();
        let v: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        println!("live db user_version={v}");
        assert_eq!(v, 2);
    }
}
