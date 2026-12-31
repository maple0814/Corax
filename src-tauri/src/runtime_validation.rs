//! Checks shared by the packaged launcher and offline tests. No Tauri context
//! or generated runtime assets are needed to exercise rejection paths.
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::path::Path;

pub(super) const VERSION: &str = env!("CARGO_PKG_VERSION");
pub(super) const INVALID: &str = "runtime_invalid";
const UNSUPPORTED: &str = "unsupported_protocol_version";
const ARCH: &str = if cfg!(target_arch = "aarch64") {
    "arm64"
} else {
    "x64"
};
const PLATFORM: &str = if cfg!(windows) { "win32" } else { "darwin" };

pub(super) fn validate_manifest(actual: &[u8], expected: &[u8]) -> Result<Value, String> {
    if actual != expected {
        return Err(INVALID.into());
    }
    let manifest: Value = serde_json::from_slice(expected).map_err(|_| INVALID)?;
    if manifest["version"] != VERSION
        || manifest["protocolVersion"] != 1
        || manifest["arch"] != ARCH
        || manifest["platform"] != PLATFORM
    {
        return Err(UNSUPPORTED.into());
    }
    Ok(manifest)
}

pub(super) fn verify(path: &Path, digest: &Value) -> Result<(), String> {
    if !path.symlink_metadata().is_ok_and(|info| info.is_file()) {
        return Err(INVALID.into());
    }
    let mut reader = File::open(path).map_err(|_| INVALID)?;
    let mut hash = Sha256::new();
    std::io::copy(&mut reader, &mut hash).map_err(|_| INVALID)?;
    if digest != &format!("{:x}", hash.finalize()) {
        return Err(INVALID.into());
    }
    Ok(())
}

#[cfg(windows)]
pub(super) fn node_entry_path(verified: &Path) -> Result<std::path::PathBuf, String> {
    // Node's ESM loader misreads the verbatim drive prefix returned by Tauri.
    let entry = std::path::PathBuf::from(tauri::utils::display_path(verified));
    if !same_file::is_same_file(verified, &entry).map_err(|_| INVALID)? {
        return Err(INVALID.into());
    }
    Ok(entry)
}

// Match isBootstrap in packages/protocol before handing the frame to the UI.
fn valid_codex_version(value: &str) -> bool {
    if value == "unknown" {
        return true;
    }
    let mut parts = value.split('.');
    (0..3).all(|_| {
        parts
            .next()
            .is_some_and(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
    }) && parts.next().is_none()
}

#[cfg(test)]
pub(super) fn validate_ready(ready: &Value, pid: u32, instance: &str) -> Result<(), String> {
    validate_port_ready(ready, pid, instance, 4310)
}
pub(super) fn validate_port_ready(
    ready: &Value,
    pid: u32,
    instance: &str,
    port: u16,
) -> Result<(), String> {
    if ready["status"] != "runner_ready"
        || ready["mode"] != "desktop"
        || ready["pid"] != pid
        || ready["instanceId"] != instance
        || ready["coraxVersion"] != VERSION
        || ready["protocolVersion"] != 1
        || !(4310..=4317).contains(&port)
        || ready["port"] != port
        || !ready["codexVersion"]
            .as_str()
            .is_some_and(valid_codex_version)
        || !ready["retained"]
            .as_u64()
            .is_some_and(|n| n <= 9_007_199_254_740_991)
    {
        return Err(UNSUPPORTED.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn requires_the_exact_embedded_manifest_before_decoding() {
        let value =
            json!({"version": VERSION, "protocolVersion": 1, "platform": PLATFORM, "arch": ARCH});
        let expected = serde_json::to_vec(&value).unwrap();
        assert_eq!(validate_manifest(&expected, &expected).unwrap(), value);
        let other = serde_json::to_vec_pretty(&value).unwrap();
        assert_eq!(validate_manifest(&other, &expected).unwrap_err(), INVALID);
        assert_eq!(validate_manifest(b"{", b"{").unwrap_err(), INVALID);
        for key in ["version", "protocolVersion", "platform", "arch"] {
            let mut changed = value.clone();
            changed[key] = json!("mismatch");
            let bytes = serde_json::to_vec(&changed).unwrap();
            assert_eq!(
                validate_manifest(&bytes, &bytes).unwrap_err(),
                UNSUPPORTED,
                "{key}"
            );
            assert_eq!(
                validate_manifest(&bytes, &expected).unwrap_err(),
                INVALID,
                "{key}"
            );
        }
    }

    #[test]
    fn runtime_asset_must_be_a_regular_file_with_the_expected_digest() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let digest = json!(format!(
            "{:x}",
            Sha256::digest(include_bytes!("../Cargo.toml"))
        ));
        verify(&root.join("Cargo.toml"), &digest).unwrap();
        for path in [root.to_owned(), root.join("build.rs")] {
            assert_eq!(verify(&path, &digest).unwrap_err(), INVALID);
        }
        assert_eq!(
            verify(&root.join("Cargo.toml"), &Value::Null).unwrap_err(),
            INVALID
        );
    }

    #[cfg(windows)]
    #[test]
    fn node_entry_uses_the_same_file_without_a_verbatim_drive_prefix() {
        let original = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        let verified = original.canonicalize().unwrap();
        let entry = node_entry_path(&verified).unwrap();
        assert_eq!(entry, original);
        assert_eq!(entry.canonicalize().unwrap(), verified);
        assert_eq!(
            node_entry_path(&verified.join("missing")).unwrap_err(),
            INVALID
        );
    }

    fn ready() -> Value {
        json!({"status":"runner_ready", "mode":"desktop", "pid":42, "instanceId":"expected",
            "coraxVersion":VERSION, "protocolVersion":1, "port":4310, "codexVersion":"0.177.4", "retained":0})
    }

    #[test]
    fn ready_must_match_the_launched_runner_and_protocol() {
        validate_ready(&ready(), 42, "expected").unwrap();
        for (key, value) in [
            ("status", json!("starting")),
            ("mode", json!("dev-isolated")),
            ("pid", json!(43)),
            ("instanceId", json!("another")),
            ("coraxVersion", json!("0.0.0")),
            ("protocolVersion", json!(2)),
            ("port", json!(4311)),
        ] {
            let mut frame = ready();
            frame[key] = value;
            assert_eq!(
                validate_ready(&frame, 42, "expected").unwrap_err(),
                UNSUPPORTED,
                "{key}"
            );
        }
    }

    #[test]
    fn rejects_versions_and_counts_the_webview_cannot_accept() {
        let mut frame = ready();
        frame["codexVersion"] = json!("unknown");
        frame["retained"] = json!(9_007_199_254_740_991_u64);
        validate_ready(&frame, 42, "expected").unwrap();
        for n in [
            json!(-1),
            json!(1.5),
            json!("1"),
            Value::Null,
            json!(9_007_199_254_740_992_u64),
        ] {
            frame["retained"] = n;
            assert_eq!(
                validate_ready(&frame, 42, "expected").unwrap_err(),
                UNSUPPORTED
            );
        }
        frame["retained"] = json!(0);
        for version in [
            "",
            "0.177",
            "0.177.",
            "1..2",
            "1.2.3.4",
            "0.177.4-rc",
            "０.1.2",
            "1.2.3\n",
        ] {
            frame["codexVersion"] = json!(version);
            assert_eq!(
                validate_ready(&frame, 42, "expected").unwrap_err(),
                UNSUPPORTED,
                "{version}"
            );
        }
    }
}
