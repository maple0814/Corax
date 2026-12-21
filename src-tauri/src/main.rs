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
        let pid = child.id().to_string();
        let group_id = format!("-{pid}");
        let signal_sent = Command::new("/bin/kill")
            .args(["-TERM", group_id.as_str()])
            .status()
            .map(|status| status.success())
            .unwrap_or(false);
        if !signal_sent {
            let _ = child.kill();
        }
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            match child.try_wait() {
                Ok(Some(_)) => return,
                Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
                Ok(None) => break,
                Err(_) => break,
            }
        }
        let _ = Command::new("/bin/kill")
            .args(["-KILL", group_id.as_str()])
            .status();
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn main() {
    tauri::Builder::default()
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
                    .args(["--serve", "--workspace"])
                    .arg(workspace)
                    .current_dir(&project_root)
                    .env("CORAX_MODE", "dev-isolated")
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::inherit());
                #[cfg(unix)]
                {
                    use std::os::unix::process::CommandExt;
                    command.process_group(0);
                }
                let child = command
                    .spawn()
                    .map_err(|error| Box::new(error) as Box<dyn std::error::Error>)?;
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
