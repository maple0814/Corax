//! Only fixed startup codes cross this one-way development diagnostic path.
use std::io::{BufRead, BufReader};
use std::process::ChildStderr;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[derive(Default)]
pub struct StartupFailure(Mutex<Option<&'static str>>);

fn known_code(line: &str) -> Option<&'static str> {
    let code = line.strip_prefix("Corax dev-isolated runner error: ")?;
    [
        "codex_not_found",
        "codex_spawn_failed",
        "codex_initialize_failed",
        "codex_auth_required",
        "codex_timeout",
        "codex_protocol_error",
        "codex_process_exited",
        "runner_start_failed",
        "cleanup_incomplete",
    ]
    .into_iter()
    .find(|known| *known == code)
}

pub fn publish(app: &AppHandle) {
    let state = app.state::<StartupFailure>();
    let Some(code) = state.0.lock().ok().and_then(|guard| *guard) else {
        return;
    };
    let Some(view) = app.get_webview_window("main") else {
        return;
    };
    if view
        .url()
        .is_ok_and(|url| url.origin().ascii_serialization() == "http://127.0.0.1:4173")
    {
        let _ = view.eval(format!("document.documentElement.dataset.coraxFailure='{code}';window.dispatchEvent(new Event('corax-startup-failure'))"));
    }
}

pub fn clear(app: &AppHandle) {
    if let Ok(mut guard) = app.state::<StartupFailure>().0.lock() {
        *guard = None;
    }
}

pub fn watch(app: AppHandle, stderr: ChildStderr) {
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if let Some(code) = known_code(&line) {
                eprintln!("Corax dev-isolated runner error: {code}");
                if let Ok(mut guard) = app.state::<StartupFailure>().0.lock() {
                    *guard = Some(code);
                }
                publish(&app);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_only_fixed_codes_and_never_forwards_details() {
        let prefix = "Corax dev-isolated runner error: ";
        assert_eq!(
            known_code(&format!("{prefix}codex_not_found")),
            Some("codex_not_found")
        );
        assert_eq!(
            known_code(&format!("{prefix}codex_auth_required: private detail")),
            None
        );
        assert_eq!(known_code("untrusted diagnostic"), None);
    }
}
