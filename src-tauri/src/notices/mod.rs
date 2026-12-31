use std::{collections::HashMap, sync::Mutex};
use tauri::{ipc::Channel, State, WebviewWindow};
#[cfg(target_os = "macos")]
#[path = "mac.rs"]
mod platform;
#[cfg(windows)]
#[path = "win.rs"]
mod platform;
#[cfg(not(any(windows, target_os = "macos")))]
mod platform {
    pub type Ticket = ();
    pub fn permission(_: bool) -> &'static str {
        "unavailable"
    }
    pub fn show(_: &str, _: &str, _: super::Click) -> Result<Ticket, String> {
        Err("notice_unavailable".into())
    }
}
#[derive(Default)]
pub struct Notices(Mutex<HashMap<String, platform::Ticket>>);
impl Notices {
    pub fn clear(&self) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clear();
    }
}
struct Click {
    window: WebviewWindow,
    id: String,
    channel: Channel<String>,
}
impl Click {
    fn activate(&self) {
        if super::trusted(&self.window).is_err() {
            return;
        }
        let _ = self.channel.send(self.id.clone());
        let _ = self.window.show();
        let _ = self.window.unminimize();
        let _ = self.window.set_focus();
    }
}
#[tauri::command]
pub async fn notice_permission(
    window: WebviewWindow,
    request: bool,
) -> Result<&'static str, String> {
    super::trusted(&window)?;
    tauri::async_runtime::spawn_blocking(move || platform::permission(request))
        .await
        .map_err(|_| "notice_unavailable".into())
}
// Allow only localized, fixed text. No project information crosses this boundary.
fn body(category: &str, language: &str) -> Option<&'static str> {
    let (zh, en) = match category {
        "input" => ("Agent 需要你回答问题。", "An agent needs your input."),
        "approval" => (
            "Agent 正在等待授权。",
            "An agent is waiting for permission.",
        ),
        "review" => ("有新的编排计划待审阅。", "A plan is ready for review."),
        "completed" => ("后台任务已完成。", "A background task has finished."),
        "failed" => ("任务执行失败。", "A task failed."),
        _ => return None,
    };
    match language {
        "zh-CN" => Some(zh),
        "en-US" => Some(en),
        _ => None,
    }
}
fn valid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
#[tauri::command]
pub fn notice_show(
    window: WebviewWindow,
    state: State<'_, Notices>,
    id: String,
    category: String,
    language: String,
    channel: Channel<String>,
) -> Result<(), String> {
    super::trusted(&window)?;
    let text = body(&category, &language).ok_or("notice_invalid")?;
    let mut active = state.0.lock().map_err(|_| "notice_unavailable")?;
    if !valid(&id) || active.contains_key(&id) || active.len() >= 128 {
        return Err("notice_invalid".into());
    }
    let ticket = platform::show(
        &id,
        text,
        Click {
            window,
            id: id.clone(),
            channel,
        },
    )?;
    active.insert(id, ticket);
    Ok(())
}
#[tauri::command]
pub fn notice_cancel(
    window: WebviewWindow,
    state: State<'_, Notices>,
    id: String,
) -> Result<(), String> {
    super::trusted(&window)?;
    if !valid(&id) {
        return Err("notice_invalid".into());
    }
    state
        .0
        .lock()
        .map_err(|_| "notice_unavailable")?
        .remove(&id);
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_messages_and_opaque_routes() {
        assert!(valid("2243dbff-9f88-4633-bf04-5af6fa10d019"));
        assert!(!valid("/Users/project/a"));
        assert!(body("<text>", "zh-CN").is_none());
        assert!(body("approval", "unknown").is_none());
        for key in ["input", "approval", "review", "completed", "failed"] {
            assert_ne!(body(key, "en-US"), body(key, "zh-CN"));
        }
    }
}
