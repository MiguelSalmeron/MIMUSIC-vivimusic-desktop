use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};

// ── Result type returned to the frontend ──
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricsResult {
    pub synced: Option<String>,
    pub plain: Option<String>,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize)]
struct LyricsProgress {
    pub tried: Vec<String>,
    pub current: String,
    pub found: bool,
}

// ── In-memory cache (24h TTL) ──
static LYRICS_CACHE: OnceLock<Mutex<HashMap<String, (LyricsResult, i64)>>> = OnceLock::new();
const CACHE_TTL_SECS: i64 = 24 * 60 * 60;

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn cache_key(title: &str, artist: &str, duration: Option<i64>, video_id: Option<&str>) -> String {
    format!(
        "{}|{}|{}|{}",
        title.to_lowercase(),
        artist.to_lowercase(),
        duration.map(|d| d.to_string()).unwrap_or_default(),
        video_id.unwrap_or("")
    )
}

fn cache_get(key: &str) -> Option<LyricsResult> {
    let cache = LYRICS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let guard = cache.lock().ok()?;
    if let Some((res, ts)) = guard.get(key) {
        if now_secs() - ts < CACHE_TTL_SECS {
            return Some(res.clone());
        }
    }
    None
}

fn cache_put(key: String, res: &LyricsResult) {
    let cache = LYRICS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(mut guard) = cache.lock() {
        // simple eviction if too large
        if guard.len() > 500 {
            guard.clear();
        }
        guard.insert(key, (res.clone(), now_secs()));
    }
}

// ── LRCLIB response structures ──
#[derive(Debug, Clone, Serialize, Deserialize)]
struct LrclibResponse {
    pub id: Option<i64>,
    #[serde(rename = "trackName")]
    pub track_name: Option<String>,
    #[serde(rename = "artistName")]
    pub artist_name: Option<String>,
    pub duration: Option<f64>,
    #[serde(rename = "plainLyrics")]
    pub plain_lyrics: Option<String>,
    #[serde(rename = "syncedLyrics")]
    pub synced_lyrics: Option<String>,
}

// ── NetEase response structures ──
#[derive(Debug, Clone, Deserialize)]
struct NetEaseSearchResult {
    result: Option<NetEaseSearchSongs>,
}
#[derive(Debug, Clone, Deserialize)]
struct NetEaseSearchSongs {
    songs: Option<Vec<NetEaseSong>>,
}
#[derive(Debug, Clone, Deserialize)]
struct NetEaseSong {
    id: i64,
}
#[derive(Debug, Clone, Deserialize)]
struct NetEaseLyricResult {
    lrc: Option<NetEaseLrc>,
}
#[derive(Debug, Clone, Deserialize)]
struct NetEaseLrc {
    lyric: Option<String>,
}

// ── YouLyPlus / LyricsPlus response structures ──
#[derive(Debug, Clone, Deserialize)]
struct YouLyPlusResponse {
    #[serde(rename = "syncedLyrics")]
    pub synced_lyrics: Option<String>,
    #[serde(rename = "plainLyrics")]
    pub plain_lyrics: Option<String>,
    pub lyrics: Option<Vec<YouLyPlusItem>>,
}
#[derive(Debug, Clone, Deserialize)]
struct YouLyPlusItem {
    pub text: Option<String>,
    pub time: Option<i64>,
    pub syllabus: Option<Vec<YouLyPlusSyllable>>,
}
#[derive(Debug, Clone, Deserialize)]
struct YouLyPlusSyllable {
    pub text: Option<String>,
    pub time: Option<i64>,
    #[serde(rename = "isBackground")]
    pub is_background: Option<bool>,
}

// ── BetterLyrics response structures ──
#[derive(Debug, Clone, Deserialize)]
struct BetterLyricsResponse {
    pub ttml: String,
}

// ── SimpMusic response structures ──
#[derive(Debug, Clone, Deserialize)]
struct SimpMusicApiResponse {
    #[serde(rename = "type")]
    pub resp_type: Option<String>,
    pub data: Option<Vec<SimpMusicTrack>>,
}
#[derive(Debug, Clone, Deserialize)]
struct SimpMusicTrack {
    #[serde(rename = "durationSeconds")]
    pub duration: Option<i64>,
    #[serde(rename = "syncedLyrics")]
    pub synced_lyrics: Option<String>,
    #[serde(rename = "plainLyric")]
    pub plain_lyrics: Option<String>,
    #[serde(rename = "richSyncLyrics")]
    pub rich_sync_lyrics: Option<String>,
}

// ── KuGou response structures ──
#[derive(Debug, Clone, Deserialize)]
struct KugouSearchResp {
    pub candidates: Option<Vec<KugouCandidate>>,
}
#[derive(Debug, Clone, Deserialize)]
struct KugouCandidate {
    pub id: String,
    pub accesskey: String,
    pub duration: Option<i64>,
}
#[derive(Debug, Clone, Deserialize)]
struct KugouDownloadResp {
    pub content: Option<String>,
}

// ── Paxsenix response structures ──
#[derive(Debug, Clone, Deserialize)]
struct PaxsenixResponse {
    #[serde(rename = "syncedLyrics")]
    pub synced_lyrics: Option<String>,
    #[serde(rename = "plainLyrics")]
    pub plain_lyrics: Option<String>,
}

// ── Clean up YouTube video titles ──
fn clean_string(s: &str) -> String {
    let mut cleaned = s.to_lowercase();
    let patterns = [
        "official music video",
        "official video",
        "official audio",
        "music video",
        "lyric video",
        "lyrics video",
        "lyrics",
        "sub español",
        "sub espanol",
        "subtitulado",
        "traducida",
        "official",
        "video",
        "audio",
        "mv",
        "hd",
        "4k",
        "ft.",
        "feat.",
        "(", ")", "[", "]",
    ];
    for pat in &patterns {
        cleaned = cleaned.replace(pat, "");
    }
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn build_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("MIMUSIC (github.com/mimusic/desktop)")
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())
}

// ═══════════════════════════════════════════
// Provider: LRCLIB
// ═══════════════════════════════════════════
async fn fetch_lrclib(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration_secs: Option<i64>,
) -> Option<LyricsResult> {
    let cleaned_artist = artist.replace("VEVO", "").trim().to_string();
    let cleaned_title = clean_string(title);

    // 1. Exact match
    let mut query_params = vec![
        ("artist", cleaned_artist.clone()),
        ("track_name", cleaned_title.clone()),
    ];
    if let Some(dur) = duration_secs {
        query_params.push(("duration", dur.to_string()));
    }

    if let Ok(resp) = client
        .get("https://lrclib.net/api/get")
        .query(&query_params)
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(lyrics) = resp.json::<LrclibResponse>().await {
                if lyrics.synced_lyrics.is_some() || lyrics.plain_lyrics.is_some() {
                    return Some(LyricsResult {
                        synced: lyrics.synced_lyrics,
                        plain: lyrics.plain_lyrics,
                        provider: "LRCLIB".to_string(),
                    });
                }
            }
        }
    }

    // 2. Fuzzy search fallback
    let search_query = format!("{} {}", cleaned_title, cleaned_artist);
    if let Ok(resp) = client
        .get("https://lrclib.net/api/search")
        .query(&[("q", &search_query)])
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(results) = resp.json::<Vec<LrclibResponse>>().await {
                let with_lyrics: Vec<LrclibResponse> = results
                    .into_iter()
                    .filter(|l| l.synced_lyrics.is_some() || l.plain_lyrics.is_some())
                    .collect();

                let best = if let Some(target_dur) = duration_secs {
                    with_lyrics.into_iter().min_by_key(|l| {
                        let diff = (l.duration.unwrap_or(0.0) - target_dur as f64).abs();
                        diff as i64
                    })
                } else {
                    with_lyrics.into_iter().next()
                };

                if let Some(lyrics) = best {
                    return Some(LyricsResult {
                        synced: lyrics.synced_lyrics,
                        plain: lyrics.plain_lyrics,
                        provider: "LRCLIB".to_string(),
                    });
                }
            }
        }
    }

    None
}

// ═══════════════════════════════════════════
// Provider: YouLyPlus (race 6 servers)
// ═══════════════════════════════════════════
const YOULYPLUS_SERVERS: &[&str] = &[
    "https://lyricsplus.prjktla.my.id",
    "https://lyricsplus.atomix.one",
    "https://lyricsplus.binimum.org",
    "https://lyricsplus.prjktla.workers.dev",
    "https://lyricsplus-seven.vercel.app",
    "https://lyrics-plus-backend.vercel.app",
];

fn youlyplus_item_to_lrc(items: &[YouLyPlusItem]) -> Option<String> {
    if items.is_empty() {
        return None;
    }
    let mut out = String::new();
    for item in items {
        let time_ms = item.time.unwrap_or(0);
        let minutes = time_ms / 60000;
        let seconds = (time_ms % 60000) / 1000;
        let millis = time_ms % 1000;
        let ts = format!("[{:02}:{:02}.{:03}]", minutes, seconds, millis);

        let is_bg = item
            .syllabus
            .as_ref()
            .map(|s| s.iter().any(|x| x.is_background == Some(true)))
            .unwrap_or(false);
        let bg = if is_bg { "{bg}" } else { "" };

        if let Some(sylls) = &item.syllabus {
            if !sylls.is_empty() {
                let mut line = String::from(ts);
                line.push_str(bg);
                for syl in sylls {
                    let st = syl.time.unwrap_or(0);
                    let sm = st / 60000;
                    let ss = (st % 60000) / 1000;
                    let sms = st % 1000;
                    line.push_str(&format!("<{:02}:{:02}.{:03}>", sm, ss, sms));
                    line.push_str(syl.text.as_deref().unwrap_or(""));
                    if !syl.text.as_deref().unwrap_or("").ends_with(' ') {
                        line.push(' ');
                    }
                }
                out.push_str(line.trim());
                out.push('\n');
                continue;
            }
        }

        out.push_str(&ts);
        out.push_str(bg);
        out.push_str(item.text.as_deref().unwrap_or(""));
        out.push('\n');
    }
    let trimmed = out.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

async fn fetch_youlyplus_server(
    client: &reqwest::Client,
    server: &str,
    title: &str,
    artist: &str,
    duration: Option<i64>,
) -> Option<LyricsResult> {
    let url = format!("{}/v2/lyrics/get", server.trim_end_matches('/'));
    let mut req = client
        .get(&url)
        .query(&[("title", title), ("artist", artist)]);
    if let Some(d) = duration {
        req = req.query(&[("duration", d.to_string())]);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body = resp.json::<YouLyPlusResponse>().await.ok()?;

    if let Some(synced) = body.synced_lyrics.filter(|s| !s.trim().is_empty()) {
        return Some(LyricsResult {
            synced: Some(synced),
            plain: body.plain_lyrics,
            provider: "YouLyPlus".to_string(),
        });
    }
    if let Some(items) = body.lyrics {
        if let Some(lrc) = youlyplus_item_to_lrc(&items) {
            return Some(LyricsResult {
                synced: Some(lrc),
                plain: body.plain_lyrics,
                provider: "YouLyPlus".to_string(),
            });
        }
    }
    if let Some(plain) = body.plain_lyrics.filter(|s| !s.trim().is_empty()) {
        return Some(LyricsResult {
            synced: None,
            plain: Some(plain),
            provider: "YouLyPlus".to_string(),
        });
    }
    None
}

async fn fetch_youlyplus(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration_secs: Option<i64>,
) -> Option<LyricsResult> {
    let mut handles = Vec::new();
    for server in YOULYPLUS_SERVERS {
        let client = client.clone();
        let title = title.to_string();
        let artist = artist.to_string();
        let server = server.to_string();
        handles.push(tokio::spawn(async move {
            fetch_youlyplus_server(&client, &server, &title, &artist, duration_secs).await
        }));
    }
    for h in handles {
        if let Ok(Some(res)) = h.await {
            return Some(res);
        }
    }
    None
}

// ═══════════════════════════════════════════
// Provider: BetterLyrics (TTML → LRC)
// ═══════════════════════════════════════════
fn parse_ttml_time(ts: &str) -> Option<f64> {
    // Formats: "12.345s", "1:23.45", "01:02:03.456"
    let ts = ts.trim();
    if let Some(stripped) = ts.strip_suffix('s') {
        return stripped.parse::<f64>().ok();
    }
    let parts: Vec<&str> = ts.split(':').collect();
    match parts.len() {
        2 => {
            let m = parts[0].parse::<f64>().ok()?;
            let s = parts[1].parse::<f64>().ok()?;
            Some(m * 60.0 + s)
        }
        3 => {
            let h = parts[0].parse::<f64>().ok()?;
            let m = parts[1].parse::<f64>().ok()?;
            let s = parts[2].parse::<f64>().ok()?;
            Some(h * 3600.0 + m * 60.0 + s)
        }
        _ => None,
    }
}

fn ttml_to_lrc(ttml: &str) -> Option<String> {
    let mut lines = Vec::new();
    let mut rest = ttml;
    while let Some(start) = rest.find("<p") {
        let tag_end = rest[start..].find('>')? + start;
        let tag = &rest[start..=tag_end];
        let begin = tag
            .split("begin=\"")
            .nth(1)
            .and_then(|s| s.split('"').next())
            .and_then(parse_ttml_time);
        let close_start = rest[tag_end + 1..].find("</p>")? + tag_end + 1;
        let inner = &rest[tag_end + 1..close_start];
        // strip XML tags
        let mut text = String::new();
        let mut in_tag = false;
        for c in inner.chars() {
            match c {
                '<' => in_tag = true,
                '>' => in_tag = false,
                _ if !in_tag => text.push(c),
                _ => {}
            }
        }
        let text = text.trim();
        if let Some(secs) = begin {
            if !text.is_empty() {
                let m = (secs / 60.0).floor() as u32;
                let s = (secs % 60.0).floor() as u32;
                let ms = ((secs * 1000.0) % 1000.0) as u32;
                lines.push(format!("[{:02}:{:02}.{:03}]{}", m, s, ms, text));
            }
        }
        rest = &rest[close_start + 4..];
    }
    if lines.is_empty() {
        None
    } else {
        Some(lines.join("\n"))
    }
}

async fn fetch_betterlyrics(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration_secs: Option<i64>,
) -> Option<LyricsResult> {
    let mut req = client
        .get("https://lyrics-api.boidu.dev/getLyrics")
        .query(&[("s", title), ("a", artist)]);
    if let Some(d) = duration_secs {
        req = req.query(&[("d", d.to_string())]);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body = resp.json::<BetterLyricsResponse>().await.ok()?;
    let lrc = ttml_to_lrc(&body.ttml)?;
    Some(LyricsResult {
        synced: Some(lrc),
        plain: None,
        provider: "BetterLyrics".to_string(),
    })
}

// ═══════════════════════════════════════════
// Provider: NetEase Cloud Music
// ═══════════════════════════════════════════
async fn fetch_netease(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    _duration_secs: Option<i64>,
) -> Option<LyricsResult> {
    let cleaned_title = clean_string(title);
    let cleaned_artist = artist.replace("VEVO", "").trim().to_string();
    let query = format!("{} {}", cleaned_title, cleaned_artist);

    // Step 1: Search for the song
    let search_url = format!(
        "https://music.163.com/api/search/get/web?s={}&type=1&limit=5",
        urlencoding::encode(&query)
    );
    let song_id = match client
        .get(&search_url)
        .header("Referer", "https://music.163.com")
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            match resp.json::<NetEaseSearchResult>().await {
                Ok(sr) => sr
                    .result
                    .and_then(|r| r.songs)
                    .and_then(|songs| songs.first().map(|s| s.id)),
                Err(_) => None,
            }
        }
        _ => None,
    };

    let song_id = song_id?;

    // Step 2: Fetch lyrics for the song
    let lyric_url = format!(
        "https://music.163.com/api/song/lyric?id={}&lv=1&tv=-1",
        song_id
    );
    match client
        .get(&lyric_url)
        .header("Referer", "https://music.163.com")
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            match resp.json::<NetEaseLyricResult>().await {
                Ok(lr) => {
                    let lyric_text = lr.lrc.and_then(|l| l.lyric)?;
                    // NetEase returns LRC format — check if it has timestamps
                    let has_sync = lyric_text.contains('[')
                        && lyric_text.lines().any(|l| {
                            l.trim_start().starts_with('[')
                                && l.contains(':')
                                && l.contains('.')
                        });
                    Some(LyricsResult {
                        synced: if has_sync {
                            Some(lyric_text.clone())
                        } else {
                            None
                        },
                        plain: Some(
                            lyric_text
                                .lines()
                                .map(|l| {
                                    // Strip timestamp tags for plain text
                                    let stripped = l.trim();
                                    if stripped.starts_with('[') {
                                        if let Some(end) = stripped.find(']') {
                                            stripped[end + 1..].trim().to_string()
                                        } else {
                                            stripped.to_string()
                                        }
                                    } else {
                                        stripped.to_string()
                                    }
                                })
                                .collect::<Vec<_>>()
                                .join("\n"),
                        ),
                        provider: "NetEase".to_string(),
                    })
                }
                Err(_) => None,
            }
        }
        _ => None,
    }
}

// ═══════════════════════════════════════════
// Provider: SimpMusic (by YouTube videoId)
// ═══════════════════════════════════════════
async fn fetch_simpmusic(
    client: &reqwest::Client,
    video_id: &str,
    duration_secs: Option<i64>,
) -> Option<LyricsResult> {
    if video_id.trim().is_empty() {
        return None;
    }
    let urls = [
        format!("https://api-lyrics.simpmusic.org/v1/{}", video_id),
        format!("https://vivi-yt-music-server.onrender.com/v1/{}", video_id),
    ];
    for url in &urls {
        let resp = client
            .get(url)
            .header("Accept", "application/json")
            .header("User-Agent", "SimpMusicLyrics/1.0")
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            continue;
        }
        let body = resp.json::<SimpMusicApiResponse>().await.ok()?;
        if body.resp_type.as_deref() != Some("success") {
            continue;
        }
        let tracks = body.data.unwrap_or_default();
        let valid: Vec<&SimpMusicTrack> = if let Some(dur) = duration_secs {
            tracks
                .iter()
                .filter(|t| (t.duration.unwrap_or(0) - dur).abs() <= 10)
                .collect()
        } else {
            tracks.iter().collect()
        };
        let best = valid.first()?;
        let synced = best
            .rich_sync_lyrics
            .as_ref()
            .filter(|s| !s.trim().is_empty())
            .or(best.synced_lyrics.as_ref().filter(|s| !s.trim().is_empty()));
        let plain = best.plain_lyrics.as_ref().filter(|s| !s.trim().is_empty());
        if synced.is_some() || plain.is_some() {
            return Some(LyricsResult {
                synced: synced.cloned(),
                plain: plain.cloned(),
                provider: "SimpMusic".to_string(),
            });
        }
    }
    None
}

// ═══════════════════════════════════════════
// Provider: KuGou
// ═══════════════════════════════════════════
async fn fetch_kugou(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration_secs: Option<i64>,
) -> Option<LyricsResult> {
    let clean_art = artist
        .split(&[',', '&', '/'][..])
        .next()
        .unwrap_or(artist)
        .replace("VEVO", "")
        .trim()
        .to_string();
    let clean_t = clean_string(title);
    let search_term = format!("{} {}", clean_t, clean_art);
    let keyword = urlencoding::encode(&search_term);
    let dur_ms = duration_secs.unwrap_or(0) * 1000;

    let search_url = format!(
        "http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword={}&duration={}",
        keyword, dur_ms
    );

    let resp = client.get(&search_url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }

    let search_body = resp.json::<KugouSearchResp>().await.ok()?;
    let candidates = search_body.candidates?;
    if candidates.is_empty() {
        return None;
    }

    let best = if let Some(target_dur) = duration_secs {
        let target_ms = target_dur * 1000;
        candidates.into_iter().min_by_key(|c| {
            (c.duration.unwrap_or(0) - target_ms).abs()
        })?
    } else {
        candidates.into_iter().next()?
    };

    let dl_url = format!(
        "http://lyrics.kugou.com/download?ver=1&client=pc&id={}&accesskey={}&fmt=lrc",
        best.id, best.accesskey
    );

    let dl_resp = client.get(&dl_url).send().await.ok()?;
    if !dl_resp.status().is_success() {
        return None;
    }

    let dl_body = dl_resp.json::<KugouDownloadResp>().await.ok()?;
    let b64_content = dl_body.content?;
    let decoded_bytes = base64::engine::general_purpose::STANDARD.decode(b64_content).ok()?;
    let lrc_text = String::from_utf8(decoded_bytes).ok()?;

    if lrc_text.trim().is_empty() {
        return None;
    }

    Some(LyricsResult {
        synced: Some(lrc_text),
        plain: None,
        provider: "KuGou".to_string(),
    })
}

// ═══════════════════════════════════════════
// Provider: Paxsenix
// ═══════════════════════════════════════════
async fn fetch_paxsenix(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
) -> Option<LyricsResult> {
    let clean_art = artist
        .split(&[',', '&', '/'][..])
        .next()
        .unwrap_or(artist)
        .replace("VEVO", "")
        .trim()
        .to_string();
    let clean_t = clean_string(title);
    let url = format!(
        "https://lyric-api.paxsenix.org/v2/lyrics?title={}&artist={}",
        urlencoding::encode(&clean_t),
        urlencoding::encode(&clean_art)
    );

    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }

    let body = resp.json::<PaxsenixResponse>().await.ok()?;
    if body.synced_lyrics.is_none() && body.plain_lyrics.is_none() {
        return None;
    }

    Some(LyricsResult {
        synced: body.synced_lyrics,
        plain: body.plain_lyrics,
        provider: "Paxsenix".to_string(),
    })
}

// ═══════════════════════════════════════════
// Main command: get_lyrics with provider selection and fallback
// ═══════════════════════════════════════════
#[tauri::command]
pub async fn get_lyrics(
    app: AppHandle,
    title: String,
    artist: String,
    duration_secs: Option<i64>,
    provider: Option<String>,
    video_id: Option<String>,
) -> Result<LyricsResult, String> {
    let client = build_client()?;
    let prov = provider.as_deref().unwrap_or("auto");
    let key = cache_key(&title, &artist, duration_secs, video_id.as_deref());

    if let Some(cached) = cache_get(&key) {
        let _ = app.emit(
            "lyrics-progress",
            LyricsProgress {
                tried: vec![cached.provider.clone()],
                current: cached.provider.clone(),
                found: true,
            },
        );
        return Ok(cached);
    }

    let providers: Vec<&str> = match prov {
        "auto" => vec![
            "lrclib",
            "kugou",
            "paxsenix",
            "youlyplus",
            "betterlyrics",
            "netease",
            "simpmusic",
        ],
        p => vec![p],
    };

    let mut tried: Vec<String> = Vec::new();
    for p in &providers {
        let _ = app.emit(
            "lyrics-progress",
            LyricsProgress {
                tried: tried.clone(),
                current: p.to_string(),
                found: false,
            },
        );

        let result = match *p {
            "lrclib" => fetch_lrclib(&client, &title, &artist, duration_secs).await,
            "kugou" => fetch_kugou(&client, &title, &artist, duration_secs).await,
            "paxsenix" => fetch_paxsenix(&client, &title, &artist).await,
            "youlyplus" => fetch_youlyplus(&client, &title, &artist, duration_secs).await,
            "betterlyrics" => fetch_betterlyrics(&client, &title, &artist, duration_secs).await,
            "netease" => fetch_netease(&client, &title, &artist, duration_secs).await,
            "simpmusic" => {
                if let Some(vid) = video_id.as_deref() {
                    fetch_simpmusic(&client, vid, duration_secs).await
                } else {
                    None
                }
            }
            _ => None,
        };

        if let Some(res) = result {
            tried.push(res.provider.clone());
            let _ = app.emit(
                "lyrics-progress",
                LyricsProgress {
                    tried: tried.clone(),
                    current: res.provider.clone(),
                    found: true,
                },
            );
            cache_put(key, &res);
            return Ok(res);
        }
        tried.push(p.to_string());
    }

    // Fallback: If auto mode failed and artist contains collaborators/features, try main artist
    if prov == "auto" {
        let main_art = artist
            .split(&[',', '&', '/'][..])
            .next()
            .unwrap_or(&artist)
            .split(" feat.")
            .next()
            .unwrap_or(&artist)
            .split(" ft.")
            .next()
            .unwrap_or(&artist)
            .trim();

        if !main_art.is_empty() && main_art != artist {
            for p in &["lrclib", "kugou", "paxsenix"] {
                let res = match *p {
                    "lrclib" => fetch_lrclib(&client, &title, main_art, duration_secs).await,
                    "kugou" => fetch_kugou(&client, &title, main_art, duration_secs).await,
                    "paxsenix" => fetch_paxsenix(&client, &title, main_art).await,
                    _ => None,
                };
                if let Some(res) = res {
                    cache_put(key, &res);
                    return Ok(res);
                }
            }
        }
    }

    let _ = app.emit(
        "lyrics-progress",
        LyricsProgress {
            tried,
            current: "".to_string(),
            found: false,
        },
    );
    Err("No lyrics found".to_string())
}
