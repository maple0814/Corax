#[cfg(all(debug_assertions, feature = "desktop-smoke"))]
mod desktop_smoke;
#[cfg(debug_assertions)]
mod runner_diagnostic;
use rfd::FileDialog;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, RunEvent, State};

struct RunnerProcess(Mutex<Option<Child>>);

fn stop_runner(state: &RunnerProcess) -> bool {
    let mut guard = match state.0.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    if let Some(mut child) = guard.take() {
        // Dropping our pipe asks precisely this Runner to drain, including during startup.
        drop(child.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    if !status.success() {
                        eprintln!(
                            "Corax Runner exited without confirming clean shutdown: {status}"
                        );
                    }
                    return status.success();
                }
                Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
                Ok(None) => break,
                Err(error) => {
                    eprintln!("Could not verify Corax Runner exit: {error}");
                    if matches!(child.try_wait(), Ok(None)) {
                        let _ = child.kill();
                    }
                    let _ = child.wait();
                    return false;
                }
            }
        }
        eprintln!(
            "Corax Runner exceeded its shutdown grace period; process-tree cleanup is unverified"
        );
        if matches!(child.try_wait(), Ok(None)) {
            let _ = child.kill();
        }
        let _ = child.wait();
        false
    } else {
        true
    }
}

fn project_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("Tauri crate must live under the Corax project root")
        .to_path_buf()
}

fn start_runner(app: &AppHandle, state: &RunnerProcess, workspace: PathBuf) -> Result<(), String> {
    #[cfg(not(debug_assertions))]
    let _ = app;
    let project_root = project_root();
    let mut command = Command::new("node");
    command
        .arg("--disable-warning=ExperimentalWarning")
        .arg("--import")
        .arg("tsx")
        .arg(project_root.join("apps/runner/src/main.ts"))
        .args(["--serve", "--supervised", "--workspace"])
        .arg(workspace)
        .current_dir(&project_root)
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
    let mut child = command
        .spawn()
        .map_err(|_| "runner_start_failed".to_string())?;
    #[cfg(debug_assertions)]
    let stderr = child.stderr.take();
    let mut guard = match state.0.lock() {
        Ok(guard) => guard,
        Err(_) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("runner_state_poisoned".to_string());
        }
    };
    *guard = Some(child);
    drop(guard);
    #[cfg(debug_assertions)]
    if let Some(stderr) = stderr {
        runner_diagnostic::clear(app);
        runner_diagnostic::watch(app.clone(), stderr);
    }
    Ok(())
}

#[tauri::command]
fn choose_workspace(app: AppHandle, state: State<'_, RunnerProcess>) -> Result<String, String> {
    if !cfg!(debug_assertions) {
        return Err("workspace_selection_unavailable".to_string());
    }
    let Some(selected) = FileDialog::new().pick_folder() else {
        return Err("workspace_selection_cancelled".to_string());
    };
    let workspace = selected
        .canonicalize()
        .map_err(|_| "workspace_invalid".to_string())?;
    if !workspace.is_dir() {
        return Err("workspace_invalid".to_string());
    }
    if !stop_runner(&state) {
        return Err("runner_shutdown_incomplete".to_string());
    }
    start_runner(&app, &state, workspace.clone())?;
    Ok(workspace.to_string_lossy().into_owned())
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
        .manage(RunnerProcess(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![choose_workspace])
        .setup(|app| {
            #[cfg(not(all(debug_assertions, feature = "desktop-smoke")))]
            let _ = app;
            #[cfg(all(debug_assertions, feature = "desktop-smoke"))]
            {
                let workspace = PathBuf::from(
                    std::env::var("CORAX_WORKSPACE").map_err(|_| "smoke workspace required")?,
                )
                .canonicalize()
                .map_err(|_| "smoke workspace missing")?;
                if !workspace.is_dir() {
                    return Err("smoke workspace missing".into());
                }
                let state = app.state::<RunnerProcess>();
                start_runner(app.handle(), &state, workspace)
                    .map_err(|error| -> Box<dyn std::error::Error> { error.into() })?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Corax desktop shell")
        .run(|app, event| {
            if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
                let state = app.state::<RunnerProcess>();
                stop_runner(&state);
            }
        });
}
