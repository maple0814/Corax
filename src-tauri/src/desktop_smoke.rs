//! Compiled only for an explicit debug smoke. No new IPC or application permissions.
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{webview::PageLoadEvent, Builder, LogicalSize, Manager, Wry};

pub fn unassociated() -> bool {
    matches!(
        std::env::var("CORAX_SMOKE_CASE").as_deref(),
        Ok("unassociated" | "unassociated-reopen")
    )
}

pub fn chat_root() -> Result<PathBuf, String> {
    let path = PathBuf::from(std::env::var_os("CORAX_WORKSPACE").ok_or("invalid_project_fixture")?);
    let parent = path.parent().ok_or("invalid_project_fixture")?;
    if parent.parent() != std::env::temp_dir().canonicalize().ok().as_deref()
        || !parent
            .file_name()
            .is_some_and(|n| n.to_string_lossy().starts_with("dev-window-probe-"))
        || parent.canonicalize().ok().as_deref() != Some(parent)
    {
        return Err("invalid_project_fixture".into());
    }
    let root = parent.join(".corax");
    if !root.exists() {
        std::fs::create_dir(&root).map_err(|_| "invalid_project_fixture")?;
    }
    if root.canonicalize().ok().as_deref() != Some(root.as_path()) {
        return Err("invalid_project_fixture".into());
    }
    Ok(root)
}

fn projects() -> bool {
    matches!(
        std::env::var("CORAX_SMOKE_CASE").as_deref(),
        Ok("projects" | "f1-window")
    )
}

fn project(step: usize) -> Result<PathBuf, String> {
    let invalid = || "invalid_project_fixture".to_string();
    let root = super::project_root().join(".corax/dev");
    let dir = |name, used: bool| -> Result<PathBuf, String> {
        let path = PathBuf::from(std::env::var_os(name).ok_or_else(invalid)?);
        let parent = path.parent().ok_or_else(invalid)?;
        if path.file_name().is_none_or(|n| n != "workspace")
            || !parent
                .file_name()
                .is_some_and(|n| n.to_string_lossy().starts_with("dev-window-probe-"))
            || parent.parent() != Some(root.as_path())
            || path.canonicalize().map_err(|_| invalid())? != path
        {
            return Err(invalid());
        }
        let mut entries = path.read_dir().map_err(|_| invalid())?;
        if used {
            let entry = entries.next().ok_or_else(invalid)?.map_err(|_| invalid())?;
            if entry.file_name() != ".corax" || !entry.file_type().map_err(|_| invalid())?.is_dir()
            {
                return Err(invalid());
            }
        }
        if entries.next().is_some() {
            return Err(invalid());
        }
        Ok(path)
    };
    let reopened_f1 = std::env::var("CORAX_SMOKE_CASE").as_deref() == Ok("f1-reopen");
    let a = dir("CORAX_WORKSPACE", step >= 1 || reopened_f1)?;
    let b = dir("CORAX_PROJECT_B", step == 2)?;
    if a == b {
        return Err(invalid());
    }
    match step {
        0 | 2 => Ok(a),
        1 => Ok(b),
        _ => Err(invalid()),
    }
}

pub fn choose(step: &AtomicUsize) -> Result<Option<PathBuf>, String> {
    if projects() {
        let n = step.load(Ordering::Acquire);
        if n == 0 {
            return Err("invalid_project_fixture".into());
        }
        return project(n).map(Some);
    }
    Ok(super::FileDialog::new().pick_folder())
}

pub fn configure_runner(
    command: &mut Command,
    step: &AtomicUsize,
    workspace: &Path,
) -> Result<String, String> {
    let case = std::env::var("CORAX_SMOKE_CASE").unwrap_or_default();
    if unassociated() {
        let id = format!(
            "dev-{:032x}",
            u128::from_le_bytes({
                let mut bytes = [0u8; 16];
                getrandom::fill(&mut bytes).map_err(|_| "invalid_project_fixture")?;
                bytes
            })
        );
        command
            .arg("--instance-id")
            .arg(&id)
            .arg("--native-history");
        return Ok(id);
    }
    let key = if case == "runner-reconnect" {
        let n = step.fetch_add(1, Ordering::AcqRel);
        if n > 2
            || std::env::var_os("CORAX_WORKSPACE")
                .map(PathBuf::from)
                .as_deref()
                != Some(workspace)
        {
            return Err("invalid_project_fixture".into());
        }
        command.env("CORAX_RECONNECT_LEG", ["seed", "resume", "reopen"][n]);
        [
            "CORAX_SMOKE_INSTANCE",
            "CORAX_PROJECT_SECOND",
            "CORAX_PROJECT_RETURN",
        ][n]
    } else if case == "runner-tool-reconnect" {
        let n = step.fetch_add(1, Ordering::AcqRel);
        if n != 0
            || std::env::var_os("CORAX_WORKSPACE")
                .map(PathBuf::from)
                .as_deref()
                != Some(workspace)
        {
            return Err("invalid_project_fixture".into());
        }
        command.env("CORAX_RECONNECT_LEG", "tool");
        "CORAX_SMOKE_INSTANCE"
    } else if projects() {
        let n = step.fetch_add(1, Ordering::AcqRel);
        if workspace != project(n)? {
            return Err("invalid_project_fixture".into());
        }
        command.env("CORAX_PROJECT_LEG", ["first", "second", "return"][n]);
        [
            "CORAX_SMOKE_INSTANCE",
            "CORAX_PROJECT_SECOND",
            "CORAX_PROJECT_RETURN",
        ][n]
    } else {
        "CORAX_SMOKE_INSTANCE"
    };
    let id = std::env::var(key).map_err(|_| "smoke instance required")?;
    command
        .arg("--instance-id")
        .arg(&id)
        .env("CORAX_SMOKE_INSTANCE", &id);
    Ok(id)
}

pub fn install(builder: Builder<Wry>) -> Builder<Wry> {
    let workspace =
        PathBuf::from(std::env::var_os("CORAX_WORKSPACE").expect("smoke workspace required"));
    let root = if unassociated() {
        std::env::temp_dir()
    } else {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join(".corax/dev")
    };
    let path = workspace.canonicalize().expect("missing smoke workspace");
    let approval_workspace = format!("{:?}", path.to_string_lossy());
    let case = std::env::var("CORAX_SMOKE_CASE").unwrap_or_default();
    let payment_leg = if case == "payment" {
        match std::env::var("CORAX_PAYMENT_LEG").as_deref() {
            Ok("live") => "live",
            Ok("before") => "before",
            Ok("after") => "after",
            _ => panic!("invalid payment probe"),
        }
    } else {
        ""
    };
    let paired = matches!(
        case.as_str(),
        "paired-plan"
            | "paired-run"
            | "paired-replay"
            | "paired-followup"
            | "paired-return"
            | "paired-revise"
            | "paired-restore"
            | "paired-intervention"
    );
    let retry = match std::env::var("CORAX_PAIR_RETRY").as_deref() {
        Ok("1") if paired && case != "paired-intervention" => true,
        Ok("0") | Err(std::env::VarError::NotPresent) => false,
        _ => panic!("invalid retry probe"),
    };
    let replay_workspace = case == "payment-replay"
        || case == "f1-reopen"
        || payment_leg == "after"
        || case == "paired-run";
    let workspace_entries = path
        .read_dir()
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    let delegation = matches!(case.as_str(), "delegation-fixture" | "native-delegation");
    if delegation {
        let probe = path
            .parent()
            .and_then(Path::file_name)
            .and_then(|p| p.to_str())
            .and_then(|n| n.strip_prefix("dev-window-probe-"))
            .unwrap_or_default();
        assert!(
            workspace == path
                && workspace_entries.is_empty()
                && probe.len() == 36
                && probe
                    .bytes()
                    .enumerate()
                    .all(|(i, b)| if matches!(i, 8 | 13 | 18 | 23) {
                        b == b'-'
                    } else {
                        b.is_ascii_hexdigit()
                    })
        );
    }
    let paired_outputs = matches!(
        case.as_str(),
        "paired-replay" | "paired-followup" | "paired-return" | "paired-revise" | "paired-restore"
    ) && workspace_entries.len() == 3
        && workspace_entries.iter().all(|e| {
            e.file_type().is_ok_and(|kind| {
                (e.file_name() == ".corax" && kind.is_dir())
                    || (matches!(e.file_name().to_str(), Some("guard.js" | "notify.js"))
                        && kind.is_file())
            })
        });
    let permitted_replay_assets = replay_workspace
        && workspace_entries.len() == 1
        && workspace_entries[0].file_name() == ".corax"
        && workspace_entries[0]
            .file_type()
            .is_ok_and(|kind| kind.is_dir());
    let native_payment = matches!(
        case.as_str(),
        "native-payment"
            | "native-decline"
            | "native-cancel"
            | "native-expiry"
            | "native-followup"
            | "native-report"
    );
    let permitted_payment_assets = native_payment
        && path
            .parent()
            .and_then(Path::file_name)
            .is_some_and(|n| n.to_string_lossy().starts_with("dev-window-probe-"))
        && workspace_entries.len() == 6
        && workspace_entries.iter().all(|entry| {
            let name = entry.file_name();
            entry.file_type().is_ok_and(|kind| {
                (name == ".git" && kind.is_dir())
                    || (kind.is_file()
                        && matches!(
                            name.to_str(),
                            Some(
                                "entry.mjs"
                                    | "service.mjs"
                                    | "store.mjs"
                                    | "notify.mjs"
                                    | "payment.test.mjs"
                            )
                        ))
            })
        });
    let permitted_approval_assets = case == "approval"
        && workspace_entries.len() == 3
        && ["check.mjs", "command-result.txt", "target.txt"]
            .iter()
            .all(|name| {
                workspace_entries.iter().any(|entry| {
                    entry.file_name() == *name && entry.file_type().is_ok_and(|kind| kind.is_file())
                })
            });
    assert!(
        path.file_name().is_some_and(|n| n == "workspace")
            && path.parent().and_then(|p| p.parent())
                == Some(root.canonicalize().unwrap().as_path())
            && ((workspace_entries.is_empty() && !native_payment && case != "approval")
                || permitted_payment_assets
                || paired_outputs
                || permitted_replay_assets
                || permitted_approval_assets)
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
        let approval_workspace = approval_workspace.clone();
        thread::spawn(move || {
            let window = view.window();
            let start = Instant::now();
            let scenario = std::env::var("CORAX_SMOKE_CASE").unwrap_or_default();
            if scenario == "observation" {
                let passed = view
                    .eval(include_str!("../../scripts/observation-window.js"))
                    .is_ok()
                    && measure(&view, start);
                println!("CORAX_WINDOW {}", if passed { "passed" } else { "failed" });
                if window.close().is_err() {
                    eprintln!("CORAX_WINDOW close_failed");
                }
                return;
            }
            let settings_only = std::env::var("CORAX_SETTINGS_ONLY").as_deref() == Ok("1");
            let expected: &[&str] = match scenario.as_str() {
                "unassociated" | "unassociated-reopen" => &["ready", "first", "passed"],
                "paired-plan" => &["ready","first","passed"],
                "paired-run" if retry => &["ready","restart","approval","first","stopping","monitor","second","passed"],
                "paired-run" => &["ready","restart","approval","first","second","passed"],
                "paired-revise" => &["ready","restart","second","approval","sources","passed"],
                "paired-replay" | "paired-return" | "paired-restore" => &["ready","restart","second","passed"],
                "paired-followup" => &["ready","restart","second","handoff","passed"],
                "paired-intervention" => &["ready","approval","first","restart","second","passed"],
                "runner-reconnect" => &["ready","first","restart","second","handoff","passed"],
                "runner-tool-reconnect" => &["ready","first","restart","passed"],
                "f1-window" => &["ready", "first", "second", "restart", "passed"],
                "f1-reopen" => &["ready", "handoff", "stopping", "restart", "passed"],
                "projects" => &["ready", "first", "second", "restart", "handoff", "passed"],
                "intervention" => &["ready", "first", "restart", "second", "passed"],
                "payment-replay" => &["ready", "restart", "passed"],
                "payment" if payment_leg == "before" => &["ready", "passed"],
                "payment" if payment_leg == "after" => &["ready", "handoff", "first", "second", "passed"],
                "delegation-fixture" | "native-delegation" | "diagram" | "payment" => &["ready", "first", "second", "passed"],
                "continuity" => &[
                    "ready", "first", "second", "restart", "width320", "width768", "width1440",
                    "width320", "width768", "width1440", "passed",
                ],
                "local-history" if settings_only => &["ready", "width320", "width768", "width1440", "passed"],
                "local-history" => &["ready", "minimum", "first", "width320", "width768", "width1440", "width320", "width768", "width1440", "passed"],
                "history" => &[
                    "ready", "monitor", "first", "second", "restart", "handoff", "panels", "sources",
                    "preferences", "passed",
                ],
                "approval" => &["ready", "approval", "command_approval", "passed"],
                "native-followup" => &["ready", "approval", "followup_decline", "followup_cancel", "followup_expire", "passed"],
                "native-payment" | "native-decline" | "native-cancel" | "native-expiry" | "native-report" => &["ready", "approval", "passed"],
                "expiry" => &["ready", "approval", "expired", "passed"],
                "restart" => &["ready", "restart", "passed"],
                _ => &[
                    "ready",
                    "width320",
                    "width768",
                    "width1440",
                    "first",
                    "second",
                    "width320",
                    "width768",
                    "width1440",
                    "stopping",
                    "approval",
                    "passed",
                ],
            };
            let mut index = 0;
            let mut receipts = 0;
            if native_payment {
                assert!(matches!(scenario.as_str(), "native-payment" | "native-decline" | "native-cancel" | "native-expiry" | "native-followup" | "native-report"));
                view.eval(format!("window.__coraxPaymentAction = '{scenario}'")).unwrap();
                if scenario == "native-report" {
                    view.eval(include_str!("../../scripts/native-report-window.js")).unwrap();
                }
                view.eval(include_str!("../../scripts/native-payment-window.js")).unwrap();
            } else if scenario == "restart" {
                view.eval("window.__coraxRestartSmoke = true").unwrap();
            } else if scenario == "expiry" {
                view.eval("window.__coraxExpirySmoke = true").unwrap();
            } else if scenario == "approval" {
                view.eval(format!(
                    "window.__coraxApprovalSmoke = true; window.__coraxApprovalWorkspace = {approval_workspace};"
                ))
                .unwrap();
            }
            let script = if unassociated() {
                if scenario == "unassociated-reopen" {view.eval("window.__coraxReopen = true;").unwrap();}
                include_str!("../../scripts/unassociated-window.js")
            } else if paired {
                let hash=std::env::var("CORAX_PAIR_HASH").unwrap_or_default();
                assert!((matches!(scenario.as_str(), "paired-plan" | "paired-intervention") && hash.is_empty()) || (!matches!(scenario.as_str(), "paired-plan" | "paired-intervention") && hash.len()==64 && hash.bytes().all(|b|b.is_ascii_hexdigit())));
                view.eval(format!("window.__coraxPair = Object.freeze({{leg:'{scenario}',workspace:{approval_workspace},hash:'{hash}',retry:{retry}}});")).unwrap();
                if scenario == "paired-intervention" {
                    include_str!("../../scripts/paired-intervention-window.js")
                } else {
                    include_str!("../../scripts/paired-desktop-window.js")
                }
            } else if delegation {
                let fixture = scenario == "delegation-fixture";
                view.eval(format!("window.__coraxDelegation = Object.freeze({{fixture:{fixture},workspace:{approval_workspace}}});")).unwrap();
                include_str!("../../scripts/delegation-window.js")
            } else if matches!(scenario.as_str(), "f1-window" | "f1-reopen") {
                let seed=std::env::var("CORAX_F1_SEED").unwrap_or_default();
                assert!(seed.len()==64 && seed.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
                let reopen=scenario=="f1-reopen";
                view.eval(format!("window.__coraxF1 = Object.freeze({{seed:'{seed}',reopen:{reopen}}});")).unwrap();
                include_str!("../../scripts/desktop-f1-window.js")
            } else if scenario == "projects" {
                include_str!("../../scripts/projects-window.js")
            } else if scenario == "intervention" {
                include_str!("../../scripts/intervention-window.js")
            } else if scenario == "continuity" {
                include_str!("../../scripts/continuity-window.js")
            } else if scenario == "runner-reconnect" {
                let reconnect_mode = std::env::var("CORAX_RECONNECT_MODE").unwrap_or_default();
                let seed = std::env::var("CORAX_RECONNECT_SEED").unwrap_or_default();
                assert!(
                    (reconnect_mode == "synthetic" && seed.is_empty())
                        || (reconnect_mode == "real"
                            && seed.len() == 64
                            && seed.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()))
                );
                view.eval(format!(
                    "window.__coraxReconnect = Object.freeze({{real:{},seed:'{}'}});",
                    reconnect_mode == "real",
                    seed
                )).unwrap();
                include_str!("../../scripts/desktop-reconnect-window.js")
            } else if scenario == "runner-tool-reconnect" {
                assert_eq!(
                    std::env::var("CORAX_RECONNECT_MODE").as_deref(),
                    Ok("tool")
                );
                view.eval("window.__coraxReconnect = Object.freeze({tool:true});").unwrap();
                include_str!("../../scripts/desktop-tool-reconnect-window.js")
            } else if scenario == "local-history" {
                if settings_only {
                    view.eval("window.__coraxSettingsOnly = true;").unwrap();
                } else if std::env::var("CORAX_LOCAL_HISTORY_ONLY").as_deref() == Ok("1") {
                    view.eval("window.__coraxLocalHistoryOnly = true;").unwrap();
                }
                include_str!("../../scripts/local-history-window.js")
            } else if scenario == "history" {
                include_str!("../../scripts/native-history-window.js")
            } else if scenario == "payment-replay" {
                include_str!("../../scripts/payment-replay-window.js")
            } else if scenario == "payment" {
                view.eval(format!("window.__coraxPaymentLeg = '{payment_leg}'")).unwrap();
                include_str!("../../scripts/payment-window.js")
            } else if scenario == "diagram" {
                include_str!("../../scripts/diagram-window.js")
            } else {
                concat!(
                    include_str!("../../scripts/desktop-history-smoke.js"),
                    "\n",
                    include_str!("../../scripts/desktop-window.js")
                )
            };
            view.eval(script).unwrap();
            if paired || delegation || matches!(scenario.as_str(), "projects" | "intervention" | "local-history" | "history" | "diagram" | "payment" | "payment-replay") {
                view.eval("setTimeout(() => { if (!location.hash) location.hash = 'failed:script_not_started'; }, 3000)").unwrap();
            }
            let mut passed = false;
            // The cold path includes multiple real model turns and an approval round trip.
            let limit = match scenario.as_str() {
                "unassociated" | "unassociated-reopen" => 38,
                "native-followup" => 800,
                "native-delegation" => 395,
                "f1-window" => 330,
                "expiry" | "native-expiry" => 450,
                "cold" => 205,
                _ => 150,
            };
            let mut loading_seen = false;
            while start.elapsed() < Duration::from_secs(limit) {
                thread::sleep(Duration::from_millis(50));
                let Ok(url) = view.url() else {
                    println!("CORAX_WINDOW_REASON url_unavailable");
                    break;
                };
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
                if matches!(scenario.as_str(), "local-history" | "projects") && index == 0 {
                    if stage == "ack-loading" && !loading_seen {
                        loading_seen = true;
                        println!("CORAX_WINDOW_START waiting_for_app");
                    } else if loading_seen && stage.is_empty() {
                        println!("CORAX_WINDOW_REASON startup_marker_lost");
                        break;
                    }
                }
                if stage.starts_with("ack-") || stage.is_empty() {
                    continue;
                }
                if scenario == "payment" || scenario == "paired-revise" {
                    let pair = scenario == "paired-revise";
                    let total = if pair || payment_leg == "live" { 8 } else { 4 };
                    if let Some(name) = stage.strip_prefix("export:") {
                        let expected_phase = if pair { 5 } else if payment_leg == "after" { 3 } else if receipts >= 4 { 2 } else { 1 };
                        if receipts >= total || index != expected_phase || !payment_report(name) {
                            println!("CORAX_WINDOW_REASON invalid_export_receipt");
                            break;
                        }
                        receipts += 1;
                        println!("CORAX_PAYMENT_EXPORT {name}");
                        if view.eval(format!("location.hash = 'ack-export-{receipts}'")).is_err() {
                            break;
                        }
                        continue;
                    }
                    let first = if payment_leg == "after" { 0 } else { 4 };
                    if (stage == "passed" && receipts != total) || (!pair && ((stage == "first" && receipts != first) || (stage == "second" && receipts != total))) {
                        println!("CORAX_WINDOW_REASON missing_export_receipt");
                        break;
                    }
                }
                if let Some(reason) = stage.strip_prefix("failed:") {
                    if reason.len() <= 150
                        && reason
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
                    {
                        println!("CORAX_WINDOW_REASON {reason}");
                    }
                    break;
                }
                if index > 0 && expected[index - 1] == stage {
                    continue;
                }
                if expected.get(index) != Some(&stage) {
                    println!(
                        "CORAX_WINDOW_REASON unexpected_stage_before_{}",
                        expected[index]
                    );
                    break;
                }
                if scenario=="runner-reconnect" && matches!(stage,"restart"|"handoff") {
                    let state=view.state::<super::RunnerProcess>();
                    let generation=if stage=="restart" {1} else {2};
                    let Ok(_transition)=state.transition.try_lock() else {break;};
                    if state.project_leg.load(Ordering::Acquire)!=generation || state.closing.load(Ordering::Acquire) {break;}
                    let mut child=state.child.lock().unwrap();
                    let Some(process)=child.as_mut() else {break;};
                    if !matches!(process.try_wait(),Ok(None)) || process.kill().is_err() || !matches!(process.wait(),Ok(status) if !status.success()) {break;}
                }
                index += 1;
                match stage {
                    "minimum" => {
                        let main = window.config().app.windows.iter().find(|w| w.label == "main");
                        if !main.is_some_and(|w| w.min_width == Some(1024.0) && w.min_height == Some(640.0))
                            || window.set_size(LogicalSize::new(1024, 640)).is_err()
                        {
                            println!("CORAX_WINDOW_REASON invalid_window_minimum");
                            break;
                        }
                    }
                    "width320" | "width768" | "width1440" => {
                        let width: u32 = stage[5..].parse().unwrap();
                        // Only this debug smoke window exercises sub-minimum viewports.
                        if width == 320 && window.set_min_size(Some(LogicalSize::new(320, 640))).is_err() {
                            println!("CORAX_WINDOW_REASON narrow_fixture_failed");
                            break;
                        }
                        if window.set_size(LogicalSize::new(width, 760)).is_err() {
                            println!("CORAX_WINDOW_REASON resize_failed_{width}");
                            break;
                        }
                    }
                    "ready" | "monitor" | "first" | "second" | "stopping" | "approval" | "command_approval" | "expired"
                    | "followup_decline" | "followup_cancel" | "followup_expire"
                    | "restart" | "handoff" | "panels" | "sources" | "preferences" => (),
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
                    println!("CORAX_WINDOW_REASON ack_failed");
                    break;
                }
            }
            if !passed && start.elapsed() >= Duration::from_secs(limit) {
                println!("CORAX_WINDOW_REASON timeout_before_{}", expected[index]);
            }
            println!("CORAX_WINDOW {}", if passed { "passed" } else { "failed" });
            if passed && matches!(scenario.as_str(), "f1-window" | "f1-reopen") {
                let state = view.app_handle().state::<super::RunnerProcess>();
                if !super::stop_runner(&state) {
                    eprintln!("Corax Runner exited without confirming clean F1 shutdown");
                }
            }
            if window.close().is_err() {
                eprintln!("CORAX_WINDOW close_failed");
            }
        });
    })
}

fn payment_report(name: &str) -> bool {
    let Some((id, ext)) = name.strip_prefix("report-").and_then(|n| n.split_once('.')) else {
        return false;
    };
    matches!(ext, "svg" | "mmd")
        && id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit() && !b.is_ascii_uppercase()
            }
        })
}

fn measure(view: &tauri::Webview<Wry>, start: Instant) -> bool {
    let mut next = 0;
    let mut requested_focus = false;
    let mut foreground_since = None;
    let mut acknowledged = false;
    while start.elapsed() < Duration::from_secs(130) {
        thread::sleep(Duration::from_millis(8));
        let Ok(url) = view.url() else { return false };
        if url.origin().ascii_serialization() != "http://127.0.0.1:4173"
            || url.path() != "/"
            || url.query().is_some()
        {
            return false;
        }
        let stage = url.fragment().unwrap_or_default();
        if stage.is_empty() {
            continue;
        }
        if next == 0 && stage == "foreground" {
            // Initial activation, after the WebView is ready and before the fixture starts.
            if !requested_focus {
                requested_focus = true;
                if view.window().set_focus().is_err() || view.set_focus().is_err() {
                    println!("CORAX_WINDOW_REASON focus_request_failed");
                    return false;
                }
            }
            // set_focus queues a request; it is not proof that the OS granted it.
            if !view.window().is_focused().unwrap_or(false) {
                foreground_since = None;
            } else if !acknowledged
                && foreground_since.get_or_insert_with(Instant::now).elapsed()
                    >= Duration::from_millis(500)
            {
                if view.eval("location.hash = 'focused'").is_err() {
                    return false;
                }
                acknowledged = true;
            }
            continue;
        }
        if let Some(reason) = stage.strip_prefix("failed:") {
            if reason.len() < 100
                && reason
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_')
            {
                println!("CORAX_WINDOW_REASON {reason}");
            }
            return false;
        }
        if stage == "passed" {
            return next == 400;
        }
        if next == 0 && acknowledged && stage == "focused" {
            continue;
        }
        match view.window().is_focused() {
            Ok(true) => {}
            Ok(false) => {
                println!("CORAX_WINDOW_REASON lost_focus_native_{next}");
                return false;
            }
            Err(_) => {
                println!("CORAX_WINDOW_REASON focus_query_failed_{next}");
                return false;
            }
        }
        if next > 0 && stage == format!("sample-{}", next - 1) {
            continue;
        }
        if !acknowledged || next >= 400 || stage != format!("sample-{next}") {
            println!("CORAX_WINDOW_REASON missing_sample_{next}");
            return false;
        }
        println!("CORAX_VISIBLE {next}");
        next += 1;
    }
    println!("CORAX_WINDOW_REASON timeout_sample_{next}");
    false
}
