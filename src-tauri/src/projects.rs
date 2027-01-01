//! Additional projects belong to this desktop lifetime. The primary Runner
//! owns the global channels; a project slot never accepts a caller-supplied path.
use super::{reconnect, start_runner, stop_runner, trusted, RunnerProcess};
use serde_json::{json, Value};
use std::sync::{atomic::Ordering, Mutex};
use tauri::{AppHandle, Manager, WebviewWindow};
const BUSY: &str = "workspace_selection_busy";
const FAILED: &str = "runner_not_ready";
struct Slot {
    key: String,
    runner: RunnerProcess,
}
#[derive(Default)]
pub(super) struct OpenProjects(Mutex<Vec<Slot>>);
fn descriptor(key: &str, selection: &reconnect::Selection) -> Value {
    json!({"key":key,"path":selection.runner_path()})
}
fn matches(runner: &RunnerProcess, selection: &reconnect::Selection) -> Result<bool, String> {
    match runner.selection.lock().map_err(|_| FAILED)?.as_ref() {
        Some(current) => current.matches(selection),
        None => Ok(false),
    }
}
impl OpenProjects {
    pub(super) fn contains(&self, selected: &reconnect::Selection) -> Result<bool, String> {
        for slot in self.0.lock().map_err(|_| FAILED)?.iter() {
            if matches(&slot.runner, selected)? {
                return Ok(true);
            }
        }
        Ok(false)
    }
    pub(super) fn stop_all(&self) -> bool {
        let mut clean = true;
        for slot in self.0.lock().unwrap_or_else(|p| p.into_inner()).drain(..) {
            clean &= stop_runner(&slot.runner);
        }
        clean
    }
}
fn locked<T>(
    app: &AppHandle,
    run: impl FnOnce(&RunnerProcess, &mut Vec<Slot>) -> Result<T, String>,
) -> Result<T, String> {
    let main = app.state::<RunnerProcess>();
    let _transition = main.transition.lock().map_err(|_| BUSY)?;
    if main.closing.load(Ordering::Acquire) {
        return Err(FAILED.into());
    }
    let projects = app.state::<OpenProjects>();
    let mut slots = projects.0.lock().map_err(|_| FAILED)?;
    run(&main, &mut slots)
}
#[tauri::command]
pub(super) async fn open_projects(
    window: WebviewWindow,
    app: AppHandle,
) -> Result<Vec<Value>, String> {
    trusted(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        locked(&app, |_, slots| {
            slots
                .iter()
                .map(|slot| {
                    let binding = slot.runner.selection.lock().map_err(|_| FAILED)?;
                    Ok(descriptor(&slot.key, binding.as_ref().ok_or(FAILED)?))
                })
                .collect()
        })
    })
    .await
    .map_err(|_| FAILED)?
}
#[tauri::command]
pub(super) async fn add_project(
    window: WebviewWindow,
    app: AppHandle,
    expected: Option<String>,
) -> Result<Value, String> {
    trusted(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut chooser = super::FileDialog::new();
        // Hold the directory identity while the native chooser is open. Git and
        // Windows canonical paths may use different extended-length prefixes.
        let expected = expected
            .map(|target| {
                let path = std::path::PathBuf::from(target);
                if !path.is_absolute() {
                    return Err("workspace_invalid".to_string());
                }
                reconnect::Selection::capture(path.canonicalize().map_err(|_| "workspace_invalid")?)
            })
            .transpose()?;
        if let Some(ref target) = expected {
            chooser = chooser.set_directory(target.path());
        }
        let path = chooser
            .pick_folder()
            .ok_or("workspace_selection_cancelled")?
            .canonicalize()
            .map_err(|_| "workspace_invalid")?;
        if let Some(target) = expected {
            target.verify()?;
            if target.path() != path {
                return Err("workspace_invalid".into());
            }
        }
        super::validate_project_path(&app, &path)?;
        let selected = reconnect::Selection::capture(path)?;
        locked(&app, |main, slots| {
            selected.verify()?;
            if matches(main, &selected)? {
                return Ok(descriptor("main", &selected));
            }
            for slot in slots.iter() {
                if matches(&slot.runner, &selected)? {
                    return Ok(descriptor(&slot.key, &selected));
                }
            }
            let port = (4311..=4317)
                .find(|p| {
                    slots.iter().all(|s| s.runner.port != *p)
                        && std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, *p)).is_ok()
                })
                .ok_or("project_limit")?;
            let runner = RunnerProcess {
                port,
                ..RunnerProcess::new()
            };
            let instance = start_runner(&app, &runner, selected.runner_path(), false, false)?;
            let result = descriptor(&instance, &selected);
            if let Err(e) = selected.activate(&runner, instance.clone()) {
                stop_runner(&runner);
                return Err(e);
            }
            slots.push(Slot {
                key: instance,
                runner,
            });
            Ok(result)
        })
    })
    .await
    .map_err(|_| FAILED)?
}
#[tauri::command]
pub(super) async fn project_bootstrap(
    window: WebviewWindow,
    app: AppHandle,
    key: String,
    previous: Option<String>,
) -> Result<Value, String> {
    trusted(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        locked(&app, |_, slots| {
            let runner = &slots.iter().find(|s| s.key == key).ok_or(FAILED)?.runner;
            if let Some(id) = previous {
                reconnect::reconnect(runner, &id, |selected| {
                    start_runner(&app, runner, selected.runner_path(), false, false)
                })?;
            }
            runner
                .selection
                .lock()
                .map_err(|_| FAILED)?
                .as_ref()
                .ok_or(FAILED)?
                .verify()?;
            if !matches!(
                runner
                    .child
                    .lock()
                    .map_err(|_| FAILED)?
                    .as_mut()
                    .map(|c| c.try_wait()),
                Some(Ok(None))
            ) {
                return Err(FAILED.into());
            }
            runner
                .bootstrap
                .lock()
                .map_err(|_| FAILED)?
                .clone()
                .ok_or_else(|| FAILED.into())
        })
    })
    .await
    .map_err(|_| FAILED)?
}
#[tauri::command]
pub(super) async fn close_project(
    window: WebviewWindow,
    app: AppHandle,
    key: String,
) -> Result<(), String> {
    trusted(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        locked(&app, |_, slots| {
            let i = slots.iter().position(|s| s.key == key).ok_or(FAILED)?;
            if !stop_runner(&slots[i].runner) {
                return Err("runner_shutdown_incomplete".into());
            }
            slots.remove(i);
            Ok(())
        })
    })
    .await
    .map_err(|_| FAILED)?
}

#[cfg(debug_assertions)]
pub(super) fn launch_dev(
    state: &RunnerProcess,
    root: std::path::PathBuf,
    data: std::path::PathBuf,
    workspace: &std::path::Path,
) -> Result<String, String> {
    use std::io::{BufRead, BufReader, Read};
    use std::process::{Command, Stdio};
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| FAILED)?;
    let id = format!("dev-{:032x}", u128::from_le_bytes(bytes));
    let mut command = Command::new("node");
    command
        .args(["--disable-warning=ExperimentalWarning", "--import", "tsx"])
        .arg(root.join("apps/runner/src/main.ts"))
        .args(["--serve", "--supervised", "--native-history", "--workspace"])
        .arg(workspace)
        .arg("--project-root")
        .arg(data)
        .arg("--instance-id")
        .arg(&id)
        .arg(format!("--project-port={}", state.port))
        .current_dir(root)
        .env("CORAX_MODE", "dev-isolated")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command.spawn().map_err(|_| FAILED)?;
    let pid = child.id();
    let stdout = child.stdout.take();
    *state.child.lock().unwrap_or_else(|p| p.into_inner()) = Some(child);
    let result = (|| -> Result<(), String> {
        #[cfg(windows)]
        {
            let child = state.child.lock().map_err(|_| FAILED)?;
            *state.job.lock().map_err(|_| FAILED)? =
                Some(super::job::Job::attach(child.as_ref().ok_or(FAILED)?)?);
        }
        let stdout = stdout.ok_or(FAILED)?;
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut line = String::new();
            if BufReader::new(stdout.take(2048))
                .read_line(&mut line)
                .is_ok()
                && line.ends_with('\n')
            {
                let _ = tx.send(line);
            }
        });
        let line = rx
            .recv_timeout(std::time::Duration::from_secs(15))
            .map_err(|_| FAILED)?;
        let ready: Value = serde_json::from_str(&line).map_err(|_| FAILED)?;
        let token = ready["token"].as_str().ok_or(FAILED)?;
        if ready["mode"] != "dev-isolated"
            || ready["status"] != "runner_ready"
            || ready["instanceId"] != id
            || ready["coraxVersion"] != env!("CARGO_PKG_VERSION")
            || ready["protocolVersion"] != 1
            || ready["pid"] != pid
            || ready["port"] != state.port
            || token.len() != 48
            || !token
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        {
            return Err(FAILED.into());
        }
        *state.bootstrap.lock().map_err(|_| FAILED)? = Some(
            json!({"version":ready["coraxVersion"],"protocolVersion":1,"workspace":workspace,"scope":"workspace","secretBearing":true,"instanceId":id,"token":token,"port":state.port,"codexVersion":ready["codexVersion"],"retained":ready["retained"]}),
        );
        Ok(())
    })();
    if let Err(e) = result {
        stop_runner(state);
        return Err(e);
    }
    Ok(id)
}
