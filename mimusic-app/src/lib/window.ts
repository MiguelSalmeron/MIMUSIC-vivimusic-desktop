// Tauri window helpers. Centralized so multiple components can open the same
// floating windows (Karaoke, PiP, etc.) without duplicating the spawn logic.

async function focusOrCreate(
  label: string,
  options: ConstructorParameters<
    typeof import("@tauri-apps/api/webviewWindow").WebviewWindow
  >[1]
) {
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const existing = await WebviewWindow.getByLabel(label);
  if (existing) {
    await existing.show();
    await existing.setFocus();
    return existing;
  }
  const webview = new WebviewWindow(label, options);
  webview.once("tauri://error", (e) => {
    console.error(`Failed to create window "${label}"`, e);
  });
  return webview;
}

/** Compact always-on-top mini player (picture-in-picture style). */
export async function openPipWindow() {
  try {
    await focusOrCreate("pip", {
      url: "/#/pip",
      title: "MIMUSIC",
      width: 300,
      height: 380,
      minWidth: 240,
      minHeight: 280,
      maxWidth: 420,
      maxHeight: 520,
      resizable: true,
      alwaysOnTop: true,
      decorations: false,
      transparent: false,
      skipTaskbar: false,
      focus: true,
    });
  } catch (err) {
    console.error("Error launching PiP window:", err);
  }
}

export async function closePipWindow() {
  try {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const existing = await WebviewWindow.getByLabel("pip");
    if (existing) await existing.close();
  } catch (err) {
    console.error("Error closing PiP window:", err);
  }
}
