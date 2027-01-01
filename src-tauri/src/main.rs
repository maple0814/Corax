#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod corax_root;
#[cfg(all(debug_assertions, feature = "desktop-smoke"))]
mod desktop_smoke;
#[cfg(target_os = "macos")]
mod dock;
mod fonts;
#[cfg(windows)]
mod job;
mod markdown;
mod notices;
mod projects;
mod reconnect;
mod releases;
#[cfg(debug_assertions)]
mod runner_diagnostic;
#[cfg(not(debug_assertions))]
mod runtime;
#[cfg(any(test, not(debug_assertions)))]
mod runtime_validation;
use rfd::FileDialog;
use std::path::{Path, PathBuf};
#[cfg(debug_assertions)]
use std::process::Command;
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, RunEvent, State};

struct RunnerProcess {
    #[cfg(all(debug_assertions, feature = "desktop-smoke"))]
    project_leg: std::sync::atomic::AtomicUsize,
    port: u16,
    closing: AtomicBool,
    transition: Mutex<()>,
    selection: Mutex<Option<reconnect::Selection>>,
    child: Mutex<Option<Child>>,
    bootstrap: Mutex<Option<serde_json::Value>>,
    #[cfg(windows)]
    job: Mutex<Option<job::Job>>,
}

impl RunnerProcess {
    fn new() -> Self {
        Self {
            #[cfg(all(debug_assertions, feature = "desktop-smoke"))]
            project_leg: std::sync::atomic::AtomicUsize::new(0),
            port: 4310,
            closing: AtomicBool::new(false),
            transition: Mutex::new(()),
            selection: Mutex::new(None),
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

#[cfg(all(debug_assertions, feature = "desktop-smoke"))]
fn debug_data_root(_app: &AppHandle) -> Result<PathBuf, String> {
    if desktop_smoke::unassociated() {
        return desktop_smoke::chat_root();
    }
    Ok(project_root())
}

#[cfg(all(debug_assertions, not(feature = "desktop-smoke")))]
fn debug_data_root(app: &AppHandle) -> Result<PathBuf, String> {
    corax_root::ensure_user_root(app, env!("CARGO_PKG_VERSION"))
}

#[cfg(not(debug_assertions))]
fn start_runner(
    app: &AppHandle,
    state: &RunnerProcess,
    workspace: &Path,
    provider_only: bool,
    unassociated: bool,
) -> Result<String, String> {
    let (mut command, frame) = runtime::command(app, workspace, provider_only, unassociated)?;
    let instance = frame["instanceId"]
        .as_str()
        .ok_or("runner_start_failed")?
        .to_owned();
    if state.port != 4310 {
        command.arg(format!("--project-port={}", state.port));
    }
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
    let result = runtime::handshake(&mut child, frame, state.port);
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
    Ok(instance)
}
#[cfg(debug_assertions)]
fn start_runner(
    app: &AppHandle,
    state: &RunnerProcess,
    workspace: &Path,
    provider_only: bool,
    unassociated: bool,
) -> Result<String, String> {
    let root = project_root();
    let data_root = debug_data_root(app)?;
    if state.port != 4310 {
        return projects::launch_dev(state, root, data_root, workspace);
    }
    let mut command = Command::new("node");
    #[cfg(feature = "desktop-smoke")]
    let measuring = matches!(
        std::env::var("CORAX_SMOKE_CASE").as_deref(),
        Ok("paired-plan"
            | "paired-run"
            | "paired-replay"
            | "paired-followup"
            | "paired-return"
            | "paired-revise"
            | "paired-restore"
            | "paired-intervention"
            | "observation"
            | "continuity"
            | "history"
            | "local-history"
            | "intervention"
            | "delegation-fixture"
            | "diagram"
            | "payment"
            | "payment-replay"
            | "projects")
    );
    #[cfg(not(feature = "desktop-smoke"))]
    let measuring = false;
    #[cfg(feature = "desktop-smoke")]
    let f1 = matches!(
        std::env::var("CORAX_SMOKE_CASE").as_deref(),
        Ok("f1-window" | "f1-reopen")
    );
    #[cfg(not(feature = "desktop-smoke"))]
    let f1 = false;
    #[cfg(feature = "desktop-smoke")]
    let reconnect_probe = matches!(
        std::env::var("CORAX_SMOKE_CASE").as_deref(),
        Ok("runner-reconnect" | "runner-tool-reconnect")
    );
    #[cfg(not(feature = "desktop-smoke"))]
    let reconnect_probe = false;
    let entry = if reconnect_probe {
        "scripts/desktop-reconnect-runner.ts"
    } else if f1 {
        "scripts/desktop-f1-runner.ts"
    } else if measuring {
        "scripts/observation-runner.ts"
    } else {
        "apps/runner/src/main.ts"
    };
    command
        .arg("--disable-warning=ExperimentalWarning")
        .arg("--import")
        .arg("tsx")
        .arg(root.join(entry))
        .args(["--serve", "--supervised", "--workspace"])
        .arg(workspace)
        .args(["--project-root"])
        .arg(&data_root)
        .current_dir(&root)
        .env("CORAX_MODE", "dev-isolated")
        .stdin(Stdio::piped())
        .stdout(if measuring || f1 || reconnect_probe {
            Stdio::inherit()
        } else {
            Stdio::null()
        })
        .stderr(Stdio::piped());
    if provider_only {
        command.arg("--provider-only");
    }
    if unassociated {
        command.arg("--unassociated");
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(all(debug_assertions, feature = "desktop-smoke"))]
    let instance = desktop_smoke::configure_runner(&mut command, &state.project_leg, workspace)?;
    #[cfg(not(feature = "desktop-smoke"))]
    let instance = {
        let mut bytes = [0_u8; 16];
        getrandom::fill(&mut bytes).map_err(|_| "runner_start_failed")?;
        let id = format!("dev-{:032x}", u128::from_le_bytes(bytes));
        if !provider_only {
            command.arg("--native-history");
        }
        command.arg("--restore-channels");
        command.arg("--instance-id").arg(&id);
        id
    };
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
    Ok(instance)
}

fn open_workspace(
    app: &AppHandle,
    state: &RunnerProcess,
    workspace: PathBuf,
    unassociated: bool,
) -> Result<String, String> {
    if !unassociated {
        validate_project_path(app, &workspace)?;
    }
    let selected = reconnect::Selection::capture(workspace)?;
    if app.state::<projects::OpenProjects>().contains(&selected)? {
        return Err("workspace_selection_busy".into());
    }
    state
        .selection
        .lock()
        .map_err(|_| "runner_not_ready")?
        .take();
    if !stop_runner(state) {
        return Err("runner_shutdown_incomplete".into());
    }
    selected.verify()?;
    let directory = selected.runner_path();
    let instance = start_runner(app, state, directory, false, unassociated)?;
    let path = directory.to_string_lossy().into_owned();
    if let Err(error) = selected.activate(state, instance) {
        stop_runner(state);
        return Err(error);
    }
    Ok(path)
}

#[cfg(debug_assertions)]
fn provider_runner_root(_app: &AppHandle) -> Result<PathBuf, String> {
    debug_data_root(_app)
}

#[cfg(not(debug_assertions))]
fn provider_runner_root(app: &AppHandle) -> Result<PathBuf, String> {
    corax_root::ensure(app, env!("CARGO_PKG_VERSION"))
}

fn validate_project_path(app: &AppHandle, path: &std::path::Path) -> Result<(), String> {
    let root = provider_runner_root(app)?
        .canonicalize()
        .map_err(|_| "corax_root_invalid")?;
    if root.file_name() == Some(std::ffi::OsStr::new(".corax")) && path.starts_with(root) {
        return Err("workspace_invalid".into());
    }
    Ok(())
}

fn open_provider_runner(app: &AppHandle, state: &RunnerProcess) -> Result<(), String> {
    let root = provider_runner_root(app)?;
    if !root.is_dir() {
        std::fs::create_dir_all(&root).map_err(|_| "corax_root_unavailable")?;
    }
    let _ = start_runner(app, state, &root, true, false)?;
    Ok(())
}

fn trusted_root(label: &str, url: &str, origin: &str) -> bool {
    let page = url.split('#').next().unwrap_or_default();
    label == "main" && matches!(page.strip_prefix(origin), Some("" | "/"))
}

#[cfg(test)]
mod tests {
    use super::trusted_root;

    #[test]
    fn only_main_local_root_can_choose_a_workspace() {
        for origin in [
            "tauri://localhost",
            "http://tauri.localhost",
            "http://127.0.0.1:4173",
        ] {
            for suffix in ["", "/", "#conversation", "/#conversation"] {
                assert!(trusted_root("main", &format!("{origin}{suffix}"), origin));
            }
            for suffix in [
                ".example",
                "@example.org/",
                ":8080/",
                "/other",
                "/?q=1",
                "//",
            ] {
                assert!(!trusted_root("main", &format!("{origin}{suffix}"), origin));
            }
            assert!(!trusted_root("other", origin, origin));
            assert!(!trusted_root("main", "https://localhost/", origin));
        }
    }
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
    if trusted_root(window.label(), url.as_str(), origin) {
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
async fn reconnect_runner(
    window: tauri::WebviewWindow,
    app: AppHandle,
    instance_id: String,
) -> Result<String, String> {
    trusted(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<RunnerProcess>();
        reconnect::reconnect(&state, &instance_id, |selected| {
            let root = provider_runner_root(&app)?;
            let unassociated = corax_root::is_unassociated_workspace(&root, selected.path());
            start_runner(&app, &state, selected.runner_path(), false, unassociated)
        })
    })
    .await
    .map_err(|_| "runner_not_ready".to_string())?
}

#[tauri::command]
async fn choose_workspace(window: tauri::WebviewWindow, app: AppHandle) -> Result<String, String> {
    trusted(&window)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let state = app.state::<RunnerProcess>();
        #[cfg(all(debug_assertions, feature = "desktop-smoke"))]
        let selected = desktop_smoke::choose(&state.project_leg)?;
        #[cfg(not(all(debug_assertions, feature = "desktop-smoke")))]
        let selected = FileDialog::new().pick_folder();
        let Some(selected) = selected else {
            return Err("workspace_selection_cancelled".into());
        };
        let workspace = selected
            .canonicalize()
            .map_err(|_| "workspace_invalid".to_string())?;
        if !workspace.is_dir() {
            return Err("workspace_invalid".into());
        }
        let _transition = state
            .transition
            .try_lock()
            .map_err(|_| "workspace_selection_busy")?;
        if state.closing.load(Ordering::Acquire) {
            return Err("runner_not_ready".into());
        }
        open_workspace(&app, &state, workspace, false)
    })
    .await
    .map_err(|_| "workspace_selection_unavailable".to_string())?
}

#[tauri::command]
async fn start_unassociated_conversation(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<String, String> {
    trusted(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<RunnerProcess>();
        let root = provider_runner_root(&app)?;
        let workspace = corax_root::ensure_unassociated_workspace(&root)?;
        let _transition = state
            .transition
            .try_lock()
            .map_err(|_| "workspace_selection_busy")?;
        if state.closing.load(Ordering::Acquire) {
            return Err("runner_not_ready".into());
        }
        open_workspace(&app, &state, workspace, true)
    })
    .await
    .map_err(|_| "workspace_selection_unavailable".to_string())?
}

#[tauri::command]
fn uninstall_corax(
    window: tauri::WebviewWindow,
    app: AppHandle,
    remove_data: bool,
) -> Result<corax_root::UninstallResult, String> {
    trusted(&window)?;
    let state = app.state::<RunnerProcess>();
    let _transition = state.transition.try_lock().map_err(|_| "uninstall_busy")?;
    state.closing.store(true, Ordering::Release);
    if !app.state::<projects::OpenProjects>().stop_all() || !stop_runner(&state) {
        state.closing.store(false, Ordering::Release);
        return Ok(corax_root::blocked(&app, "runner_shutdown_incomplete"));
    }
    let result = corax_root::uninstall(&app, remove_data)?;
    if matches!(result.status.as_str(), "blocked" | "partial") {
        state.closing.store(false, Ordering::Release);
    }
    Ok(result)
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
        .manage(notices::Notices::default())
        .manage(RunnerProcess::new())
        .manage(projects::OpenProjects::default())
        .invoke_handler(tauri::generate_handler![
            markdown::save_answer_markdown,
            releases::desktop_release,
            releases::open_release_page,
            notices::notice_permission,
            notices::notice_show,
            notices::notice_cancel,
            choose_workspace,
            start_unassociated_conversation,
            projects::add_project,
            projects::project_bootstrap,
            projects::close_project,
            projects::open_projects,
            runner_bootstrap,
            reconnect_runner,
            uninstall_corax,
            #[cfg(target_os = "macos")]
            dock::set_dock_palette,
            fonts::list_system_fonts
        ])
        .setup(|app| {
            let _ = app;
            #[cfg(all(debug_assertions, feature = "desktop-smoke"))]
            {
                let workspace = PathBuf::from(
                    std::env::var("CORAX_WORKSPACE").map_err(|_| "smoke workspace required")?,
                )
                .canonicalize()
                .map_err(|_| "smoke workspace missing")?;
                if desktop_smoke::unassociated() {
                    open_provider_runner(app.handle(), &app.state::<RunnerProcess>())
                        .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
                    return Ok(());
                }
                open_workspace(
                    app.handle(),
                    &app.state::<RunnerProcess>(),
                    workspace,
                    false,
                )
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            }
            #[cfg(all(debug_assertions, not(feature = "desktop-smoke")))]
            open_provider_runner(app.handle(), &app.state::<RunnerProcess>())
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            #[cfg(not(debug_assertions))]
            open_provider_runner(app.handle(), &app.state::<RunnerProcess>())
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Corax desktop shell")
        .run(|app, event| {
            if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
                app.state::<notices::Notices>().clear();
                let state = app.state::<RunnerProcess>();
                state.closing.store(true, Ordering::Release);
                let _transition = state.transition.lock().unwrap_or_else(|p| p.into_inner());
                app.state::<projects::OpenProjects>().stop_all();
                stop_runner(&state);
            }
        });
}
