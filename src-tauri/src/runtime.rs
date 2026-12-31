use serde_json::{json, Value};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;
use tauri::{AppHandle, Manager};

use crate::corax_root;
use crate::runtime_validation::{validate_manifest, validate_port_ready, verify, INVALID, VERSION};
const FAILED: &str = "runner_start_failed";

fn random(size: usize) -> Result<String, String> {
    let mut bytes = vec![0; size];
    getrandom::fill(&mut bytes).map_err(|_| FAILED)?;
    Ok(bytes.iter().map(|x| format!("{x:02x}")).collect())
}

pub fn command(
    app: &AppHandle,
    workspace: &Path,
    provider_only: bool,
    unassociated: bool,
) -> Result<(Command, Value), String> {
    let root = app
        .path()
        .resource_dir()
        .map_err(|_| INVALID)?
        .join("runtime");
    let expected = include_bytes!("../target/runtime/runtime.json");
    let manifest_file = root.join("runtime.json");
    if !root.symlink_metadata().is_ok_and(|i| i.is_dir())
        || !manifest_file
            .symlink_metadata()
            .is_ok_and(|i| i.is_file() && i.len() == expected.len() as u64)
    {
        return Err(INVALID.into());
    }
    let manifest = validate_manifest(&fs::read(&manifest_file).map_err(|_| INVALID)?, expected)?;
    let node = root.join(if cfg!(windows) { "node.exe" } else { "node" });
    let runner = root.join("runner.mjs");
    verify(&node, &manifest["node"])?;
    verify(&runner, &manifest["runner"])?;
    verify(&root.join("keyring.node"), &manifest["keyring"])?;
    #[cfg(windows)]
    let runner = crate::runtime_validation::node_entry_path(&runner)?;
    let data = corax_root::ensure(app, VERSION)?;
    let mut cmd = Command::new(&node);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
    }
    cmd.arg("--disable-warning=ExperimentalWarning")
        .arg(&runner)
        .args(if provider_only {
            vec!["--provider-only"]
        } else {
            vec!["--native-history"]
        })
        .current_dir(&data)
        .env_clear()
        .stdout(Stdio::piped());
    for key in [
        "PATH",
        "USER",
        "HOME",
        "USERPROFILE",
        "LOCALAPPDATA",
        "APPDATA",
        "TMP",
        "TEMP",
        "TMPDIR",
        "SystemRoot",
        "LANG",
        "LC_ALL",
        "CODEX_HOME",
        "DEEPSEEK_API_KEY",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_CACHE_HOME",
    ] {
        if let Some(value) = std::env::var_os(key) {
            cmd.env(key, value);
        }
    }
    let id = format!("app-{}", random(16)?);
    Ok((
        cmd,
        json!({"version": VERSION, "protocolVersion":1, "instanceId":id, "projectRoot":data,"workspace":workspace.to_str().ok_or("workspace_invalid")?, "token":random(24)?, "providerOnly": provider_only, "unassociated": unassociated}),
    ))
}

pub fn handshake(child: &mut Child, frame: Value, port: u16) -> Result<Value, String> {
    let stdout = child.stdout.take().ok_or(FAILED)?;
    let stderr = child.stderr.take().ok_or(FAILED)?;
    let (tx, rx) = mpsc::channel();
    let diagnostics = tx.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr.take(8192))
            .lines()
            .map_while(Result::ok)
        {
            if let Some(code) = line.strip_prefix("Corax dev-isolated runner error: ") {
                if matches!(
                    code,
                    "codex_not_found"
                        | "codex_spawn_failed"
                        | "codex_auth_required"
                        | "codex_timeout"
                        | "codex_protocol_error"
                        | "cleanup_incomplete"
                        | "runner_start_failed"
                ) {
                    let _ = diagnostics.send(Err(code.to_string()));
                }
            }
        }
    });
    std::thread::spawn(move || {
        let mut line = String::new();
        if BufReader::new(stdout.take(2048))
            .read_line(&mut line)
            .is_ok()
            && line.ends_with('\n')
        {
            let _ = tx.send(serde_json::from_str::<Value>(&line).map_err(|_| FAILED.to_string()));
        }
    });
    writeln!(child.stdin.as_mut().ok_or(FAILED)?, "{frame}").map_err(|_| FAILED)?;
    let ready = rx
        .recv_timeout(Duration::from_secs(15))
        .map_err(|_| FAILED)??;
    validate_port_ready(
        &ready,
        child.id(),
        frame["instanceId"].as_str().ok_or(FAILED)?,
        port,
    )?;
    Ok(
        json!({"protocolVersion":1,"version":VERSION,"instanceId":frame["instanceId"],"workspace":frame["workspace"],"token":frame["token"],"secretBearing":true,"port":port,"codexVersion":ready["codexVersion"],"retained":ready["retained"],"scope": if frame["providerOnly"].as_bool().unwrap_or(false) { "corax" } else if frame["unassociated"].as_bool().unwrap_or(false) { "unassociated" } else { "workspace" }}),
    )
}

// The intent covers only the gap before the child creates its own durable receipt.
pub struct LaunchIntent {
    path: std::path::PathBuf,
    bytes: Vec<u8>,
}
impl LaunchIntent {
    pub fn register(frame: &Value) -> Result<Self, String> {
        let id = frame["instanceId"].as_str().ok_or(FAILED)?;
        let path = Path::new(frame["projectRoot"].as_str().ok_or(FAILED)?)
            .join(format!("{id}.launch.json"));
        let bytes=json!({"schemaVersion":1,"owner":"corax_owned","assetType":"runner_process","instanceId":id,"version":VERSION,"parentPid":std::process::id(),"status":"planned","cleanupPolicy":"remove_on_handoff"}).to_string().into_bytes();
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&path).map_err(|_| FAILED)?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|_| FAILED)?;
        Ok(Self { path, bytes })
    }
    pub fn finish(&self) -> Result<(), String> {
        if !self
            .path
            .symlink_metadata()
            .is_ok_and(|i| i.is_file() && i.len() == self.bytes.len() as u64)
            || fs::read(&self.path).map_err(|_| FAILED)? != self.bytes
        {
            return Err(FAILED.into());
        }
        fs::remove_file(&self.path).map_err(|_| FAILED.into())
    }
}
