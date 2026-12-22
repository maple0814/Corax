#[cfg(all(debug_assertions, feature = "desktop-smoke"))]
mod desktop_smoke;
#[cfg(debug_assertions)]
mod runner_diagnostic;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent};

struct RunnerProcess(Mutex<Option<Child>>);

fn stop_runner(state: &RunnerProcess) {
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
                    return;
                }
                Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
                Ok(None) => break,
                Err(error) => {
                    eprintln!("Could not verify Corax Runner exit: {error}");
                    return;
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
    }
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
        .setup(|app| {
            if cfg!(debug_assertions) {
                let project_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .parent()
                    .expect("Tauri crate must live under the Corax project root")
                    .to_path_buf();
                let workspace = std::env::var("CORAX_WORKSPACE")
                    .unwrap_or_else(|_| project_root.to_string_lossy().into_owned());
                let mut command = Command::new("node");
                command
                    .arg("--import")
                    .arg(project_root.join("node_modules/tsx/dist/loader.mjs"))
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
                    .arg(std::env::var("CORAX_SMOKE_INSTANCE").expect("smoke instance required"));
                let child = command
                    .spawn()
                    .map_err(|error| Box::new(error) as Box<dyn std::error::Error>)?;
                #[cfg(debug_assertions)]
                let child = {
                    let mut child = child;
                    if let Some(stderr) = child.stderr.take() {
                        runner_diagnostic::watch(app.handle().clone(), stderr);
                    }
                    child
                };
                let state = app.state::<RunnerProcess>();
                let mut guard = state.0.lock().map_err(|error| error.to_string())?;
                *guard = Some(child);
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
