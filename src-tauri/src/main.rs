#[cfg(all(debug_assertions, feature = "desktop-smoke"))]
mod desktop_smoke;
#[cfg(windows)]
mod job;
#[cfg(debug_assertions)]
mod runner_diagnostic;
#[cfg(not(debug_assertions))]
mod runtime;
use rfd::FileDialog;
use std::path::PathBuf;
#[cfg(debug_assertions)]
use std::process::Command;
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, RunEvent, State};

struct RunnerProcess {
    closing: AtomicBool,
    transition: Mutex<()>,
    child: Mutex<Option<Child>>,
    bootstrap: Mutex<Option<serde_json::Value>>,
    #[cfg(windows)]
    job: Mutex<Option<job::Job>>,
}

impl RunnerProcess {
    fn new() -> Self {
        Self {
            closing: AtomicBool::new(false),
            transition: Mutex::new(()),
            child: Mutex::new(None),
            bootstrap: Mutex::new(None),
            #[cfg(windows)]
            job: Mutex::new(None),
        }
    }
}

fn stop_runner(state: &RunnerProcess) -> bool {
    let mut guard = state.child.lock().unwrap_or_else(|p| p.into_inner());
    let Some(mut child) = guard.take() else {
        return true;
    };
    drop(child.stdin.take());
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut clean = false;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                clean = status.success();
                break;
            }
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                break;
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                break;
            }
        }
    }
    if !clean {
        eprintln!("Corax Runner exited without confirming clean shutdown");
    }
    *state.bootstrap.lock().unwrap_or_else(|p| p.into_inner()) = None;
    #[cfg(windows)]
    {
        if let Some(job) = state.job.lock().unwrap_or_else(|p| p.into_inner()).take() {
            if !job.empty() {
                clean = false;
            }
        }
    }
    clean
}

#[cfg(debug_assertions)]
fn project_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("Tauri crate must live under Corax project root")
        .to_path_buf()
}

#[cfg(not(debug_assertions))]
fn start_runner(app: &AppHandle, state: &RunnerProcess, workspace: PathBuf) -> Result<(), String> {
    let (mut command, frame) = runtime::command(app, &workspace)?;
    let intent = runtime::LaunchIntent::register(&frame)?;
    command.stdin(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|_| {
        let _ = intent.finish();
        "runner_start_failed".to_string()
    })?;
    #[cfg(windows)]
    let child_job = match job::Job::attach(&child) {
        Ok(job) => job,
        Err(error) => {
            drop(child.stdin.take());
            let _ = child.kill();
            let _ = child.wait();
            return Err(error);
        }
    };
    #[cfg(windows)]
    {
        *state.job.lock().unwrap_or_else(|p| p.into_inner()) = Some(child_job);
    }
    let result = runtime::handshake(&mut child, frame);
    *state.child.lock().unwrap_or_else(|p| p.into_inner()) = Some(child);
    let bootstrap = match result {
        Ok(value) => value,
        Err(error) => {
            stop_runner(state);
            return Err(error);
        }
    };
    *state.bootstrap.lock().unwrap_or_else(|p| p.into_inner()) = Some(bootstrap);

    if intent.finish().is_err() {
        stop_runner(state);
        return Err("cleanup_incomplete".into());
    }
    Ok(())
}
#[cfg(debug_assertions)]
fn start_runner(app: &AppHandle, state: &RunnerProcess, workspace: PathBuf) -> Result<(), String> {
    let root = project_root();
    let mut command = Command::new("node");
    command
        .arg("--disable-warning=ExperimentalWarning")
        .arg("--import")
        .arg("tsx")
        .arg(root.join("apps/runner/src/main.ts"))
        .args(["--serve", "--supervised", "--workspace"])
        .arg(&workspace)
        .current_dir(&root)
        .env("CORAX_MODE", "dev-isolated")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(all(debug_assertions, feature = "desktop-smoke"))]
    command
        .arg("--instance-id")
        .arg(std::env::var("CORAX_SMOKE_INSTANCE").map_err(|_| "smoke instance required")?);
    #[allow(unused_mut)]
    let mut child = command
        .spawn()
        .map_err(|_| "runner_start_failed".to_string())?;
    #[cfg(windows)]
    {
        match job::Job::attach(&child) {
            Ok(job) => *state.job.lock().unwrap_or_else(|p| p.into_inner()) = Some(job),
            Err(error) => {
                drop(child.stdin.take());
                let _ = child.kill();
                let _ = child.wait();
                return Err(error);
            }
        }
    }
    #[cfg(debug_assertions)]
    let stderr = child.stderr.take();
    let mut guard = state.child.lock().unwrap_or_else(|p| p.into_inner());
    *guard = Some(child);
    drop(guard);
    #[cfg(debug_assertions)]
    if let Some(stderr) = stderr {
        runner_diagnostic::clear(app);
        runner_diagnostic::watch(app.clone(), stderr);
    }
    Ok(())
}

fn trusted(window: &tauri::WebviewWindow) -> Result<(), String> {
    let url = window
        .url()
        .map_err(|_| "workspace_selection_unavailable")?;
    let origin = if cfg!(debug_assertions) {
        "http://127.0.0.1:4173"
    } else if cfg!(windows) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    if window.label() == "main"
        && url
            .as_str()
            .strip_prefix(origin)
            .is_some_and(|tail| tail.starts_with('/'))
    {
        return Ok(());
    }
    Err("workspace_selection_unavailable".into())
}

#[tauri::command]
fn runner_bootstrap(
    window: tauri::WebviewWindow,
    state: State<'_, RunnerProcess>,
) -> Result<serde_json::Value, String> {
    trusted(&window)?;
    if cfg!(debug_assertions) {
        return Err("runner_not_ready".into());
    }
    let _transition = state
        .transition
        .try_lock()
        .map_err(|_| "runner_not_ready")?;
    let mut child = state.child.lock().map_err(|_| "runner_not_ready")?;
    if !matches!(child.as_mut().map(|child| child.try_wait()), Some(Ok(None))) {
        return Err("runner_not_ready".into());
    }
    state
        .bootstrap
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .clone()
        .ok_or_else(|| "runner_not_ready".into())
}

#[tauri::command]
async fn choose_workspace(window: tauri::WebviewWindow, app: AppHandle) -> Result<String, String> {
    trusted(&window)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let Some(selected) = FileDialog::new().pick_folder() else {
            return Err("workspace_selection_cancelled".into());
        };
        let workspace = selected
            .canonicalize()
            .map_err(|_| "workspace_invalid".to_string())?;
        if !workspace.is_dir() {
            return Err("workspace_invalid".into());
        }
        let state = app.state::<RunnerProcess>();
        let _transition = state
            .transition
            .try_lock()
            .map_err(|_| "workspace_selection_busy")?;
        if state.closing.load(Ordering::Acquire) {
            return Err("runner_not_ready".into());
        }
        if !stop_runner(&state) {
            return Err("runner_shutdown_incomplete".into());
        }
        start_runner(&app, &state, workspace.clone())?;
        Ok(workspace.to_string_lossy().into_owned())
    })
    .await
    .map_err(|_| "workspace_selection_unavailable".to_string())?
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(debug_assertions)]
    let builder = builder.manage(runner_diagnostic::StartupFailure::default());
    #[cfg(all(debug_assertions, not(feature = "desktop-smoke")))]
    let builder = builder.on_page_load(|view, payload| {
        if payload.event() == tauri::webview::PageLoadEvent::Finished {
            runner_diagnostic::publish(view.app_handle());
        }
    });
    #[cfg(all(debug_assertions, feature = "desktop-smoke"))]
    let builder = desktop_smoke::install(builder);
    builder
        .manage(RunnerProcess::new())
        .invoke_handler(tauri::generate_handler![choose_workspace, runner_bootstrap])
        .setup(|app| {
            let _ = app;
            #[cfg(all(debug_assertions, feature = "desktop-smoke"))]
            {
                let workspace = PathBuf::from(
                    std::env::var("CORAX_WORKSPACE").map_err(|_| "smoke workspace required")?,
                )
                .canonicalize()
                .map_err(|_| "smoke workspace missing")?;
                start_runner(app.handle(), &app.state::<RunnerProcess>(), workspace)
                    .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Corax desktop shell")
        .run(|app, event| {
            if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
                let state = app.state::<RunnerProcess>();
                state.closing.store(true, Ordering::Release);
                let _transition = state.transition.lock().unwrap_or_else(|p| p.into_inner());
                stop_runner(&state);
            }
        });
}
