//! Compiled only for an explicit debug smoke. No new IPC or application permissions.
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{webview::PageLoadEvent, Builder, LogicalSize, Wry};

pub fn install(builder: Builder<Wry>) -> Builder<Wry> {
    let workspace =
        PathBuf::from(std::env::var_os("CORAX_WORKSPACE").expect("smoke workspace required"));
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join(".corax/dev");
    let path = workspace.canonicalize().expect("missing smoke workspace");
    assert!(
        path.file_name().is_some_and(|n| n == "workspace")
            && path.parent().and_then(|p| p.parent())
                == Some(root.canonicalize().unwrap().as_path())
            && path.read_dir().unwrap().next().is_none()
    );
    let started = AtomicBool::new(false);
    builder.on_page_load(move |webview, page| {
        if page.event() != PageLoadEvent::Finished
            || webview.label() != "main"
            || page.url().as_str() != "http://127.0.0.1:4173/"
            || started.swap(true, Ordering::SeqCst)
        {
            return;
        }
        let view = webview.clone();
        thread::spawn(move || {
            let window = view.window();
            let start = Instant::now();
            let expected: &[&str] = if std::env::var("CORAX_SMOKE_CASE").as_deref() == Ok("restart")
            {
                &["ready", "restart", "passed"]
            } else {
                &[
                    "ready",
                    "width320",
                    "width768",
                    "width1440",
                    "first",
                    "second",
                    "stopping",
                    "approval",
                    "passed",
                ]
            };
            let mut index = 0;
            if std::env::var("CORAX_SMOKE_CASE").as_deref() == Ok("restart") {
                view.eval("window.__coraxRestartSmoke = true").unwrap();
            }
            view.eval(include_str!("../../scripts/desktop-window.js"))
                .unwrap();
            let mut passed = false;
            while start.elapsed() < Duration::from_secs(150) {
                thread::sleep(Duration::from_millis(50));
                let Ok(url) = view.url() else { break };
                if url.origin().ascii_serialization() != "http://127.0.0.1:4173"
                    || url.path() != "/"
                {
                    break;
                }
                if let Some(query) = url.query() {
                    if let Some(reason) = query.strip_prefix("smoke_error=") {
                        if reason.len() <= 300
                            && reason.bytes().all(|byte| {
                                byte.is_ascii_alphanumeric() || b"%._-~".contains(&byte)
                            })
                        {
                            println!("CORAX_WINDOW_REASON {reason}");
                        }
                    }
                    break;
                }
                let stage = url.fragment().unwrap_or_default();
                if stage.starts_with("ack-") || stage.is_empty() {
                    continue;
                }
                if let Some(reason) = stage.strip_prefix("failed:") {
                    println!("CORAX_WINDOW_REASON {}", reason.replace(['\n', '\r'], " "));
                    break;
                }
                if expected.get(index) != Some(&stage) {
                    break;
                }
                index += 1;
                match stage {
                    "width320" | "width768" | "width1440" => {
                        let width: u32 = stage[5..].parse().unwrap();
                        if window.set_size(LogicalSize::new(width, 760)).is_err() {
                            break;
                        }
                    }
                    "ready" | "layout" | "first" | "second" | "stopping" | "approval"
                    | "restart" => (),
                    "passed" => {
                        passed = true;
                        break;
                    }
                    "failed" => break,
                    _ => continue,
                }
                println!("CORAX_WINDOW {stage}");
                if view
                    .eval(format!("location.hash = 'ack-{}'", expected[index - 1]))
                    .is_err()
                {
                    break;
                }
            }
            println!("CORAX_WINDOW {}", if passed { "passed" } else { "failed" });
            if window.close().is_err() {
                eprintln!("CORAX_WINDOW close_failed");
            }
        });
    })
}
