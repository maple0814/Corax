use objc2::{AllocAnyThread, MainThreadMarker};
use objc2_app_kit::{NSApplication, NSImage};
use objc2_foundation::NSData;

const UNAVAILABLE: &str = "dock_icon_unavailable";

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Palette {
    Indigo,
    Ocean,
    Forest,
    Sunset,
    Rose,
    Iris,
}

impl Palette {
    fn icon(self) -> &'static [u8] {
        match self {
            Self::Indigo => include_bytes!("../icons/dock/indigo.png"),
            Self::Ocean => include_bytes!("../icons/dock/ocean.png"),
            Self::Forest => include_bytes!("../icons/dock/forest.png"),
            Self::Sunset => include_bytes!("../icons/dock/sunset.png"),
            Self::Rose => include_bytes!("../icons/dock/rose.png"),
            Self::Iris => include_bytes!("../icons/dock/iris.png"),
        }
    }
}

// Synchronous Tauri commands run on the main thread, in webview invocation order.
#[tauri::command]
pub(crate) fn set_dock_palette(
    window: tauri::WebviewWindow,
    palette: Palette,
) -> Result<(), &'static str> {
    super::trusted(&window).map_err(|_| UNAVAILABLE)?;
    let main = MainThreadMarker::new().ok_or(UNAVAILABLE)?;
    let data = NSData::with_bytes(palette.icon());
    let icon = NSImage::initWithData(NSImage::alloc(), &data)
        .filter(|image| image.isValid())
        .ok_or(UNAVAILABLE)?;
    // SAFETY: AppKit receives a non-null, decoded image on the main thread.
    unsafe { NSApplication::sharedApplication(main).setApplicationIconImage(Some(&icon)) };
    Ok(())
}
