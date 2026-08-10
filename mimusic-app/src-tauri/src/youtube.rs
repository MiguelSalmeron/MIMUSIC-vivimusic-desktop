// YouTube search + audio stream URL resolution (handles cipher deciphering via rusty_ytdl).
use rusty_ytdl::search::{SearchOptions, SearchResult, SearchType, YouTube};
use rusty_ytdl::Video;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SongMeta {
    pub id: String,
    pub title: String,
    pub artist: String,
    #[serde(rename = "durationSecs")]
    pub duration_secs: i64,
    pub thumbnail: String,
}

pub async fn search(query: &str) -> anyhow::Result<Vec<SongMeta>> {
    let yt = YouTube::new().map_err(|e| anyhow::anyhow!("yt init: {e}"))?;
    let opts = SearchOptions {
        limit: 25,
        search_type: SearchType::Video,
        safe_search: false,
    };
    let results = yt
        .search(query, Some(&opts))
        .await
        .map_err(|e| anyhow::anyhow!("search: {e}"))?;

    let songs = results
        .into_iter()
        .filter_map(|r| match r {
            SearchResult::Video(v) => Some(SongMeta {
                id: v.id,
                title: v.title,
                artist: v.channel.name,
                duration_secs: (v.duration / 1000) as i64,
                thumbnail: v
                    .thumbnails
                    .first()
                    .map(|t| t.url.clone())
                    .unwrap_or_default(),
            }),
            _ => None,
        })
        .collect();
    Ok(songs)
}

/// Resolve a playable audio stream URL for a video id.
/// (Unused: playback goes through mpv+yt-dlp. Kept as a fallback reference.)
#[allow(dead_code)]
pub async fn resolve_stream(id: &str) -> anyhow::Result<String> {
    let video = Video::new(id).map_err(|e| anyhow::anyhow!("video: {e}"))?;
    let info = video
        .get_info()
        .await
        .map_err(|e| anyhow::anyhow!("get_info: {e}"))?;

    // Prefer audio-only formats, highest bitrate.
    let best = info
        .formats
        .iter()
        .filter(|f| f.has_audio && !f.has_video && !f.url.is_empty())
        .max_by_key(|f| f.audio_bitrate.unwrap_or(0));

    let chosen = best.or_else(|| {
        info.formats
            .iter()
            .filter(|f| f.has_audio && !f.url.is_empty())
            .max_by_key(|f| f.audio_bitrate.unwrap_or(0))
    });

    chosen
        .map(|f| f.url.clone())
        .ok_or_else(|| anyhow::anyhow!("no audio stream found for {id}"))
}

/// Fetch richer metadata for a single video (used after search / from sync).
pub async fn track_meta(id: &str) -> anyhow::Result<SongMeta> {
    let video = Video::new(id).map_err(|e| anyhow::anyhow!("video: {e}"))?;
    let info = video
        .get_info()
        .await
        .map_err(|e| anyhow::anyhow!("get_info: {e}"))?;
    let d = info.video_details;
    Ok(SongMeta {
        id: d.video_id,
        title: d.title,
        artist: d.author.map(|a| a.name).unwrap_or_default(),
        duration_secs: d.length_seconds.parse().unwrap_or(0),
        thumbnail: d
            .thumbnails
            .first()
            .map(|t| t.url.clone())
            .unwrap_or_default(),
    })
}
