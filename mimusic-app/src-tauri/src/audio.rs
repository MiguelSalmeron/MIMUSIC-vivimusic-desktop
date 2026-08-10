// Audio engine — libmpv backend. Audio-only playback of remote stream URLs.
use libmpv2::Mpv;
use parking_lot::Mutex;

pub struct Player {
    mpv: Mutex<Mpv>,
}

impl Player {
    pub fn new() -> anyhow::Result<Self> {
        // libmpv requires the C numeric locale. GTK init resets it to the
        // system locale, so force it back right before creating the handle.
        unsafe {
            libc::setlocale(libc::LC_NUMERIC, c"C".as_ptr());
        }
        let mpv = Mpv::new().map_err(|e| anyhow::anyhow!("mpv init: {e:?}"))?;
        // audio only, no video window
        let _ = mpv.set_property("vid", "no");
        let _ = mpv.set_property("video", "no");
        let _ = mpv.set_property("volume", 80i64);
        // keep player alive between tracks
        let _ = mpv.set_property("idle", "yes");
        // let mpv resolve YouTube watch URLs via yt-dlp (audio only)
        let _ = mpv.set_property("ytdl", "yes");
        let _ = mpv.set_property("ytdl-format", "bestaudio/best");
        Ok(Self { mpv: Mutex::new(mpv) })
    }

    pub fn load(&self, url: &str) -> anyhow::Result<()> {
        let mpv = self.mpv.lock();
        mpv.command("loadfile", &[url, "replace"])
            .map_err(|e| anyhow::anyhow!("loadfile: {e:?}"))?;
        mpv.set_property("pause", false)
            .map_err(|e| anyhow::anyhow!("unpause: {e:?}"))?;
        Ok(())
    }

    pub fn play(&self) -> anyhow::Result<()> {
        self.mpv.lock().set_property("pause", false)
            .map_err(|e| anyhow::anyhow!("{e:?}"))?;
        Ok(())
    }

    pub fn pause(&self) -> anyhow::Result<()> {
        self.mpv.lock().set_property("pause", true)
            .map_err(|e| anyhow::anyhow!("{e:?}"))?;
        Ok(())
    }

    pub fn toggle(&self) -> anyhow::Result<bool> {
        let mpv = self.mpv.lock();
        let paused: bool = mpv.get_property("pause").unwrap_or(false);
        mpv.set_property("pause", !paused)
            .map_err(|e| anyhow::anyhow!("{e:?}"))?;
        Ok(!paused) // returns new paused state
    }

    pub fn seek(&self, secs: f64) -> anyhow::Result<()> {
        let mpv = self.mpv.lock();
        mpv.command("seek", &[&secs.to_string(), "absolute"])
            .map_err(|e| anyhow::anyhow!("seek: {e:?}"))?;
        Ok(())
    }

    pub fn set_volume(&self, vol: i64) -> anyhow::Result<()> {
        let v = vol.clamp(0, 100);
        self.mpv.lock().set_property("volume", v)
            .map_err(|e| anyhow::anyhow!("{e:?}"))?;
        Ok(())
    }

    pub fn position(&self) -> f64 {
        self.mpv.lock().get_property("time-pos").unwrap_or(0.0)
    }

    pub fn duration(&self) -> f64 {
        self.mpv.lock().get_property("duration").unwrap_or(0.0)
    }

    pub fn is_paused(&self) -> bool {
        self.mpv.lock().get_property("pause").unwrap_or(true)
    }

    /// true when current track has reached end of file
    pub fn eof_reached(&self) -> bool {
        self.mpv.lock().get_property("eof-reached").unwrap_or(false)
    }
}
