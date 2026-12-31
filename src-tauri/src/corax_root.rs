use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const ROOT_NAME: &str = ".corax";
const ROOT_MANIFEST: &str = ".root-manifest.json";
const OWNER: &str = "corax_owned";
const IDENTIFIER: &str = "ai.corax.desktop";
const SCHEMA_VERSION: u32 = 1;
const FAILURE: &str = "corax_root_unavailable";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RootManifest {
    schema_version: u32,
    owner: String,
    identifier: String,
    version: String,
    created_at: String,
    managed_paths: Vec<String>,
    managed_file_pattern: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallResult {
    pub status: String,
    pub data_root: String,
    pub removed: Vec<String>,
    pub retained: Vec<String>,
}

fn now() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis().to_string())
        .unwrap_or_else(|_| "0".to_string())
}

fn is_real_directory(path: &Path) -> bool {
    path.symlink_metadata()
        .is_ok_and(|info| info.is_dir() && !info.file_type().is_symlink())
}

fn root_manifest(version: &str) -> RootManifest {
    RootManifest {
        schema_version: SCHEMA_VERSION,
        owner: OWNER.to_string(),
        identifier: IDENTIFIER.to_string(),
        version: version.to_string(),
        created_at: now(),
        managed_paths: vec!["instances".to_string(), "data".to_string()],
        managed_file_pattern: "*.launch.json".to_string(),
    }
}

/// Return the per-user Corax root used by development and packaged builds.
/// Development intentionally starts with a fresh root contract and does not
/// migrate the old repository-local `.corax` directory.
#[cfg(debug_assertions)]
pub fn ensure_user_root(app: &AppHandle, version: &str) -> Result<PathBuf, String> {
    let home = app.path().home_dir().map_err(|_| FAILURE)?;
    validate_home(&home)?;
    let root = home.join(ROOT_NAME);
    if root.symlink_metadata().is_ok() {
        if !is_real_directory(&root) {
            return Err("corax_root_invalid".into());
        }
        if manifest_path(&root).symlink_metadata().is_ok() {
            read_manifest(&root)?;
        } else if fs::read_dir(&root).map_err(|_| FAILURE)?.next().is_some() {
            return Err("corax_root_manifest_missing".into());
        } else {
            write_manifest(&root, &root_manifest(version))?;
        }
        return Ok(root);
    }
    fs::create_dir(&root).map_err(|_| FAILURE)?;
    if !is_real_directory(&root) {
        return Err("corax_root_invalid".into());
    }
    write_manifest(&root, &root_manifest(version))?;
    Ok(root)
}

fn manifest_path(root: &Path) -> PathBuf {
    root.join(ROOT_MANIFEST)
}

fn validate_manifest(manifest: &RootManifest) -> Result<(), String> {
    if manifest.schema_version != SCHEMA_VERSION
        || manifest.owner != OWNER
        || manifest.identifier != IDENTIFIER
        || manifest.managed_paths != ["instances", "data"]
        || manifest.managed_file_pattern != "*.launch.json"
        || manifest.created_at.is_empty()
        || manifest.version.is_empty()
    {
        return Err("corax_root_manifest_invalid".into());
    }
    Ok(())
}

fn read_manifest(root: &Path) -> Result<RootManifest, String> {
    let path = manifest_path(root);
    let info = path
        .symlink_metadata()
        .map_err(|_| "corax_root_manifest_missing")?;
    if !info.is_file() || info.file_type().is_symlink() {
        return Err("corax_root_manifest_invalid".into());
    }
    let manifest: RootManifest =
        serde_json::from_slice(&fs::read(path).map_err(|_| "corax_root_manifest_invalid")?)
            .map_err(|_| "corax_root_manifest_invalid")?;
    validate_manifest(&manifest)?;
    Ok(manifest)
}

fn write_manifest(root: &Path, manifest: &RootManifest) -> Result<(), String> {
    let path = manifest_path(root);
    let bytes = serde_json::to_vec_pretty(manifest).map_err(|_| FAILURE)?;
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path).map_err(|_| FAILURE)?;
    file.write_all(&bytes).map_err(|_| FAILURE)?;
    file.sync_all().map_err(|_| FAILURE.to_string())
}

fn restore_manifest(root: &Path, manifest: &RootManifest) -> Result<(), String> {
    if !is_real_directory(root) {
        return Err("corax_root_manifest_restore_failed".into());
    }
    write_manifest(root, manifest).map_err(|_| "corax_root_manifest_restore_failed".into())
}

fn validate_home(home: &Path) -> Result<(), String> {
    if !is_real_directory(home) {
        return Err(FAILURE.into());
    }
    Ok(())
}

/// Create the isolated execution directory used by conversations without a
/// selected project. It lives below the already-manifested `instances` tree,
/// while History and Memory remain under `data`.
pub fn ensure_unassociated_workspace(root: &Path) -> Result<PathBuf, String> {
    if !is_real_directory(root) {
        return Err("corax_root_invalid".into());
    }
    let canonical_root = root.canonicalize().map_err(|_| "corax_root_invalid")?;
    let instances = canonical_root.join("instances");
    if !instances.exists() {
        fs::create_dir(&instances).map_err(|_| FAILURE)?;
    }
    if !is_real_directory(&instances) {
        return Err("corax_root_invalid".into());
    }
    let workspace = instances.join("unassociated-workspace");
    if !workspace.exists() {
        fs::create_dir(&workspace).map_err(|_| FAILURE)?;
    }
    if !is_real_directory(&workspace) {
        return Err("corax_root_invalid".into());
    }
    let canonical_workspace = workspace.canonicalize().map_err(|_| "corax_root_invalid")?;
    if canonical_workspace != workspace
        || canonical_workspace.parent() != Some(instances.as_path())
        || canonical_workspace.parent().and_then(Path::parent) != Some(canonical_root.as_path())
    {
        return Err("corax_root_invalid".into());
    }
    Ok(canonical_workspace)
}

pub fn is_unassociated_workspace(root: &Path, workspace: &Path) -> bool {
    let Ok(root) = root.canonicalize() else {
        return false;
    };
    let instances = root.join("instances");
    workspace == instances.join("unassociated-workspace")
        && is_real_directory(&instances)
        && is_real_directory(workspace)
}

#[cfg(not(debug_assertions))]
fn has_legacy_managed_data(old: &Path) -> bool {
    if old.join(ROOT_NAME).symlink_metadata().is_ok() {
        return true;
    }
    fs::read_dir(old)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .any(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .ends_with(".launch.json")
        })
}

#[cfg(any(not(debug_assertions), test))]
fn migrate_legacy(old: &Path, root: &Path) -> Result<(), String> {
    let nested = old.join(ROOT_NAME);
    if nested.symlink_metadata().is_ok() {
        if !is_real_directory(&nested) {
            return Err("corax_root_migration_invalid".into());
        }
        fs::rename(&nested, root).map_err(|_| "corax_root_migration_failed")?;
        for entry in fs::read_dir(old).map_err(|_| "corax_root_migration_failed")? {
            let entry = entry.map_err(|_| "corax_root_migration_failed")?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if !name.ends_with(".launch.json") {
                continue;
            }
            let destination = root.join(&name);
            if destination.symlink_metadata().is_ok() {
                return Err("corax_root_migration_conflict".into());
            }
            fs::rename(entry.path(), destination).map_err(|_| "corax_root_migration_failed")?;
        }
        let _ = fs::remove_dir(old);
        Ok(())
    } else {
        if !is_real_directory(old) {
            return Err("corax_root_migration_invalid".into());
        }
        fs::rename(old, root).map_err(|_| "corax_root_migration_failed".to_string())
    }
}

/// Return the stable per-user Corax data root, migrating the pre-1.0 app-local
/// directory as one owned tree when the new root does not exist yet.
#[cfg(not(debug_assertions))]
pub fn ensure(app: &AppHandle, version: &str) -> Result<PathBuf, String> {
    let home = app.path().home_dir().map_err(|_| FAILURE)?;
    validate_home(&home)?;
    let root = home.join(ROOT_NAME);
    let old = app.path().app_local_data_dir().map_err(|_| FAILURE)?;
    let root_exists = root.symlink_metadata().is_ok();
    let old_exists = old.symlink_metadata().is_ok();

    if root_exists {
        if !is_real_directory(&root) {
            return Err("corax_root_invalid".into());
        }
        if old_exists && old != root && has_legacy_managed_data(&old) {
            return Err("corax_root_migration_conflict".into());
        }
        if manifest_path(&root).symlink_metadata().is_ok() {
            read_manifest(&root)?;
        } else if fs::read_dir(&root).map_err(|_| FAILURE)?.next().is_some() {
            return Err("corax_root_manifest_missing".into());
        } else {
            write_manifest(&root, &root_manifest(version))?;
        }
        return Ok(root);
    }

    if old_exists {
        if !is_real_directory(&old) {
            return Err("corax_root_migration_invalid".into());
        }
        migrate_legacy(&old, &root)?;
        if manifest_path(&root).symlink_metadata().is_ok() {
            read_manifest(&root)?;
        } else {
            write_manifest(&root, &root_manifest(version))?;
        }
        return Ok(root);
    }

    fs::create_dir(&root).map_err(|_| FAILURE)?;
    if !is_real_directory(&root) {
        return Err("corax_root_invalid".into());
    }
    write_manifest(&root, &root_manifest(version))?;
    Ok(root)
}

fn validate_tree(path: &Path) -> Result<(), String> {
    let info = path.symlink_metadata().map_err(|_| "corax_asset_missing")?;
    if info.file_type().is_symlink() {
        return Err("corax_asset_symlink".into());
    }
    if info.is_dir() {
        for entry in fs::read_dir(path).map_err(|_| "corax_asset_unreadable")? {
            validate_tree(&entry.map_err(|_| "corax_asset_unreadable")?.path())?;
        }
    } else if !info.is_file() {
        return Err("corax_asset_type_unknown".into());
    }
    Ok(())
}

fn remove_tree(path: &Path) -> Result<(), String> {
    let info = path.symlink_metadata().map_err(|_| "corax_asset_missing")?;
    if info.file_type().is_symlink() {
        return Err("corax_asset_symlink".into());
    }
    if info.is_dir() {
        for entry in fs::read_dir(path).map_err(|_| "corax_asset_unreadable")? {
            remove_tree(&entry.map_err(|_| "corax_asset_unreadable")?.path())?;
        }
        fs::remove_dir(path).map_err(|_| "corax_asset_remove_failed".to_string())
    } else if info.is_file() {
        fs::remove_file(path).map_err(|_| "corax_asset_remove_failed".to_string())
    } else {
        Err("corax_asset_type_unknown".into())
    }
}

fn valid_launch_intent(path: &Path, name: &str) -> bool {
    if !name.ends_with(".launch.json") || !name.starts_with("app-") {
        return false;
    }
    let expected_id = name.trim_end_matches(".launch.json");
    if !expected_id
        .strip_prefix("app-")
        .is_some_and(|suffix| suffix.len() == 32 && suffix.chars().all(|c| c.is_ascii_hexdigit()))
    {
        return false;
    }
    let Ok(info) = path.symlink_metadata() else {
        return false;
    };
    if !info.is_file() || info.file_type().is_symlink() {
        return false;
    }
    let Ok(value) =
        serde_json::from_slice::<serde_json::Value>(&fs::read(path).unwrap_or_default())
    else {
        return false;
    };
    value.get("schemaVersion").and_then(|v| v.as_u64()) == Some(1)
        && value.get("owner").and_then(|v| v.as_str()) == Some(OWNER)
        && value.get("assetType").and_then(|v| v.as_str()) == Some("runner_process")
        && value.get("instanceId").and_then(|v| v.as_str()) == Some(expected_id)
        && value.get("status").and_then(|v| v.as_str()) == Some("planned")
}

pub fn blocked(app: &AppHandle, reason: &str) -> UninstallResult {
    let root = app
        .path()
        .home_dir()
        .map(|home| home.join(ROOT_NAME))
        .unwrap_or_else(|_| PathBuf::from(ROOT_NAME));
    UninstallResult {
        status: "blocked".into(),
        data_root: root.to_string_lossy().into_owned(),
        removed: Vec::new(),
        retained: vec![reason.into()],
    }
}

pub fn uninstall(app: &AppHandle, remove_data: bool) -> Result<UninstallResult, String> {
    let home = app.path().home_dir().map_err(|_| FAILURE)?;
    validate_home(&home)?;
    uninstall_root(&home.join(ROOT_NAME), remove_data)
}

fn uninstall_root(root: &Path, remove_data: bool) -> Result<UninstallResult, String> {
    let root_string = root.to_string_lossy().into_owned();
    if !root.symlink_metadata().is_ok() {
        return Ok(UninstallResult {
            status: if remove_data { "clean" } else { "retained" }.into(),
            data_root: root_string.clone(),
            removed: Vec::new(),
            retained: Vec::new(),
        });
    }
    if !is_real_directory(&root) {
        return Ok(UninstallResult {
            status: "blocked".into(),
            data_root: root_string,
            removed: Vec::new(),
            retained: vec!["corax_root_invalid".into()],
        });
    }
    if !remove_data {
        return Ok(UninstallResult {
            status: "retained".into(),
            data_root: root_string.clone(),
            removed: Vec::new(),
            retained: vec![root_string],
        });
    }

    let manifest = match read_manifest(&root) {
        Ok(manifest) => manifest,
        Err(reason) => {
            return Ok(UninstallResult {
                status: "blocked".into(),
                data_root: root_string,
                removed: Vec::new(),
                retained: vec![reason],
            });
        }
    };
    // Preserve credential ownership records until the user disconnects all bots.
    let channels = root.join("data/providers/settings.sqlite.channels");
    if !matches!(channels.symlink_metadata(), Err(e) if e.kind() == std::io::ErrorKind::NotFound) {
        return Ok(UninstallResult {
            status: "blocked".into(),
            data_root: root_string,
            removed: Vec::new(),
            retained: vec!["channel_credentials_pending".into()],
        });
    }
    let managed: BTreeSet<&str> = manifest.managed_paths.iter().map(String::as_str).collect();
    let mut removed = Vec::new();
    let mut retained = Vec::new();
    for name in ["instances", "data"] {
        if !managed.contains(name) {
            return Ok(UninstallResult {
                status: "blocked".into(),
                data_root: root_string,
                removed,
                retained: vec!["corax_root_manifest_invalid".into()],
            });
        }
        let child = root.join(name);
        if !child.symlink_metadata().is_ok() {
            continue;
        }
        if let Err(reason) = validate_tree(&child).and_then(|_| remove_tree(&child)) {
            retained.push(format!("{}: {}", child.display(), reason));
        } else {
            removed.push(child.to_string_lossy().into_owned());
        }
    }
    for entry in fs::read_dir(&root).map_err(|_| FAILURE)? {
        let entry = entry.map_err(|_| FAILURE)?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name == ROOT_MANIFEST || managed.contains(name.as_str()) {
            continue;
        }
        if valid_launch_intent(&path, &name) {
            match fs::remove_file(&path) {
                Ok(()) => removed.push(path.to_string_lossy().into_owned()),
                Err(_) => retained.push(path.to_string_lossy().into_owned()),
            }
        } else {
            retained.push(path.to_string_lossy().into_owned());
        }
    }
    if retained.is_empty() {
        let manifest_file = manifest_path(&root);
        if fs::remove_file(&manifest_file).is_err() {
            retained.push(manifest_file.to_string_lossy().into_owned());
        } else {
            removed.push(manifest_file.to_string_lossy().into_owned());
        }
        if retained.is_empty() {
            match fs::remove_dir(&root) {
                Ok(()) => removed.push(root_string.clone()),
                Err(_) => {
                    // Keep a valid ownership receipt when a platform file lock or
                    // a concurrent entry prevents removing the root directory.
                    // Without this restore, a retry would become permanently
                    // blocked by a missing manifest.
                    if restore_manifest(&root, &manifest).is_err() {
                        retained.push("corax_root_manifest_restore_failed".into());
                    } else {
                        removed.retain(|path| path != &manifest_file.to_string_lossy());
                    }
                    retained.push(root_string.clone());
                }
            }
        }
    }
    if retained.is_empty() {
        return Ok(UninstallResult {
            status: "clean".into(),
            data_root: root_string,
            removed,
            retained,
        });
    }
    Ok(UninstallResult {
        status: "partial".into(),
        data_root: root_string,
        removed,
        retained,
    })
}

#[cfg(test)]
mod tests {
    use super::{
        is_real_directory, migrate_legacy, now, read_manifest, restore_manifest, root_manifest,
        uninstall_root, validate_manifest, write_manifest,
    };
    use std::fs::{self, create_dir, write};
    use std::path::PathBuf;

    #[test]
    fn root_manifest_is_strictly_corax_owned() {
        let manifest = root_manifest("1.0.0");
        assert!(validate_manifest(&manifest).is_ok());
        assert!(is_real_directory(fs::canonicalize(".").unwrap().as_path()));
        assert!(!is_real_directory(std::path::Path::new(
            "missing-corax-root"
        )));
        let _ = create_dir("missing-corax-root");
        let _ = fs::remove_dir("missing-corax-root");
    }

    #[test]
    fn unassociated_workspace_is_created_below_instances_and_rejects_links() {
        let root = std::env::temp_dir().join(format!(
            "corax-unassociated-root-{}-{}",
            std::process::id(),
            now()
        ));
        fs::create_dir(&root).unwrap();
        let workspace = super::ensure_unassociated_workspace(&root).unwrap();
        assert_eq!(
            workspace,
            root.canonicalize()
                .unwrap()
                .join("instances/unassociated-workspace")
        );
        assert!(workspace.is_dir());
        assert!(super::is_unassociated_workspace(&root, &workspace));
        assert!(!super::is_unassociated_workspace(&root, &root));
        assert!(!workspace.starts_with(root.join("data")));
        fs::remove_dir_all(&root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn unassociated_workspace_rejects_symlinked_instances_parent() {
        use std::os::unix::fs::symlink;
        let base = std::env::temp_dir().join(format!(
            "corax-unassociated-link-{}-{}",
            std::process::id(),
            now()
        ));
        let root = base.join(".corax");
        let outside = base.join("outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir(&outside).unwrap();
        symlink(&outside, root.join("instances")).unwrap();
        assert_eq!(
            super::ensure_unassociated_workspace(&root),
            Err("corax_root_invalid".into())
        );
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn legacy_nested_corax_root_is_flattened_during_migration() {
        let base = std::env::temp_dir().join(format!(
            "corax-root-migration-{}-{}",
            std::process::id(),
            now()
        ));
        let old = base.join("old");
        let root = base.join(".corax");
        fs::create_dir_all(old.join(".corax").join("instances")).unwrap();
        write(
            old.join("app-0123456789abcdef0123456789abcdef.launch.json"),
            b"{}",
        )
        .unwrap();
        migrate_legacy(&old, &root).unwrap();
        assert!(root.join("instances").is_dir());
        assert!(root
            .join("app-0123456789abcdef0123456789abcdef.launch.json")
            .is_file());
        assert!(!root.join(".corax").exists());
        let _ = fs::remove_dir_all(PathBuf::from(base));
    }

    #[test]
    fn root_manifest_can_be_restored_for_a_retry() {
        let base = std::env::temp_dir().join(format!(
            "corax-root-restore-{}-{}",
            std::process::id(),
            now()
        ));
        let root = base.join(".corax");
        fs::create_dir_all(&root).unwrap();
        let manifest = root_manifest("1.0.0");
        write_manifest(&root, &manifest).unwrap();
        fs::remove_file(root.join(".root-manifest.json")).unwrap();
        restore_manifest(&root, &manifest).unwrap();
        assert_eq!(read_manifest(&root).unwrap(), manifest);
        let _ = fs::remove_dir_all(base);
    }

    fn uninstall_fixture(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "corax-root-uninstall-{}-{}-{}",
            std::process::id(),
            now(),
            label
        ));
        fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn uninstall_root_removes_owned_tree_and_manifest() {
        let root = uninstall_fixture("clean");
        let manifest = root_manifest("1.0.0");
        write_manifest(&root, &manifest).unwrap();
        fs::create_dir(root.join("instances")).unwrap();
        fs::create_dir(root.join("data")).unwrap();

        let result = uninstall_root(&root, true).unwrap();

        assert_eq!(result.status, "clean");
        assert!(!root.exists());
        assert!(result
            .removed
            .iter()
            .any(|path| path.ends_with(".root-manifest.json")));
    }

    #[test]
    fn uninstall_root_retains_data_when_user_declines_cleanup() {
        let root = uninstall_fixture("retained");
        let manifest = root_manifest("1.0.0");
        write_manifest(&root, &manifest).unwrap();
        fs::create_dir(root.join("instances")).unwrap();
        fs::create_dir(root.join("data")).unwrap();
        fs::write(root.join("data").join("sentinel"), b"keep").unwrap();

        let result = uninstall_root(&root, false).unwrap();

        assert_eq!(result.status, "retained");
        assert!(root.is_dir());
        assert!(root.join(".root-manifest.json").is_file());
        assert!(root.join("data").join("sentinel").is_file());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn uninstall_root_reports_partial_and_preserves_unknown_assets() {
        let root = uninstall_fixture("unknown");
        let manifest = root_manifest("1.0.0");
        write_manifest(&root, &manifest).unwrap();
        fs::create_dir(root.join("instances")).unwrap();
        fs::create_dir(root.join("data")).unwrap();
        let unknown = root.join("user-owned.txt");
        fs::write(&unknown, b"keep").unwrap();

        let result = uninstall_root(&root, true).unwrap();

        assert_eq!(result.status, "partial");
        assert!(unknown.is_file());
        assert!(root.join(".root-manifest.json").is_file());
        assert!(!root.join("instances").exists());
        assert!(!root.join("data").exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn uninstall_root_blocks_missing_or_invalid_manifest() {
        let missing = uninstall_fixture("missing-manifest");
        fs::create_dir(missing.join("instances")).unwrap();
        let missing_result = uninstall_root(&missing, true).unwrap();
        assert_eq!(missing_result.status, "blocked");
        assert!(missing_result
            .retained
            .iter()
            .any(|reason| reason == "corax_root_manifest_missing"));
        let _ = fs::remove_dir_all(&missing);

        let invalid = uninstall_fixture("invalid-manifest");
        fs::write(invalid.join(".root-manifest.json"), b"{}").unwrap();
        let invalid_result = uninstall_root(&invalid, true).unwrap();
        assert_eq!(invalid_result.status, "blocked");
        assert!(invalid_result
            .retained
            .iter()
            .any(|reason| reason == "corax_root_manifest_invalid"));
        let _ = fs::remove_dir_all(invalid);
    }
}
