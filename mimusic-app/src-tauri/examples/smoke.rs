// Smoke test: resolve a YouTube audio stream and play 4s via libmpv.
use rusty_ytdl::Video;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    unsafe { libc::setlocale(libc::LC_NUMERIC, c"C".as_ptr()); }

    let query = std::env::args().nth(1).unwrap_or_else(|| "lofi hip hop".into());
    println!("searching: {query}");
    let yt = rusty_ytdl::search::YouTube::new()?;
    let res = yt.search(&query, None).await?;
    let id = match res.first() {
        Some(rusty_ytdl::search::SearchResult::Video(v)) => v.id.clone(),
        _ => { println!("no video result"); return Ok(()); }
    };
    println!("video id: {id}");

    let _ = Video::new(&id); // (rusty_ytdl get_info is flaky; mpv+yt-dlp does extraction)
    let watch = format!("https://www.youtube.com/watch?v={id}");
    println!("loading via mpv+ytdl: {watch}");
    let mpv = libmpv2::Mpv::new().map_err(|e| anyhow::anyhow!("mpv: {e:?}"))?;
    mpv.set_property("vid", "no").ok();
    mpv.set_property("ytdl", "yes").ok();
    mpv.set_property("ytdl-format", "bestaudio/best").ok();
    mpv.command("loadfile", &[&watch, "replace"]).map_err(|e| anyhow::anyhow!("loadfile: {e:?}"))?;
    mpv.set_property("pause", false).ok();
    for i in 0..30 {
        std::thread::sleep(std::time::Duration::from_millis(500));
        let pos: f64 = mpv.get_property("time-pos").unwrap_or(-1.0);
        let paused: bool = mpv.get_property("pause").unwrap_or(true);
        println!("t={i} pos={pos:.2} paused={paused}");
    }
    Ok(())
}
