use semver::Version;
use serde::Serialize;
use serde_json::Value;
use std::{
    env, fs,
    io::Read,
    path::{Path, PathBuf},
    time::Duration,
};

const LIMIT: u64 = 256 * 1024;
const CORAX: &str = "https://api.github.com/repos/maple0814/Corax/releases/latest";

#[derive(Serialize)]
pub(crate) struct Release {
    installed: bool,
    current: Option<String>,
    latest: Option<String>,
    failed: bool,
}

fn stable(value: &str) -> Option<String> {
    let version = Version::parse(value).ok()?;
    (version.pre.is_empty() && version.build.is_empty() && value.len() <= 32)
        .then(|| value.to_owned())
}

fn installed_version(path: &Path, package: &str) -> Option<String> {
    let manifest = path.join(package).join("package.json");
    if !manifest.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    fs::File::open(manifest)
        .ok()?
        .take(LIMIT)
        .read_to_end(&mut bytes)
        .ok()?;
    let json: Value = serde_json::from_slice(&bytes).ok()?;
    if json["name"].as_str()? != package {
        return None;
    }
    stable(json["version"].as_str()?)
}

// Read package metadata beside the command selected on PATH. Never run a discovered executable.
fn inventory(command: &str, package: Option<&str>) -> (bool, Option<String>) {
    let path = env::var_os("PATH").unwrap_or_default();
    let mut dirs: Vec<_> = env::split_paths(&path)
        .filter(|p| {
            p.is_absolute()
                && !p
                    .components()
                    .any(|component| component.as_os_str() == "node_modules")
        })
        .collect();
    if cfg!(target_os = "macos") {
        dirs.extend([
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/local/bin"),
        ]);
    }
    for dir in dirs {
        let file = dir.join(command);
        let Some(executable) = [file.with_extension("exe"), file.with_extension("cmd"), file]
            .into_iter()
            .find(|p| p.is_file())
        else {
            continue;
        };
        let Some(name) = package else {
            return (true, None);
        };
        let mut roots = vec![dir.join("node_modules"), dir.join("../lib/node_modules")];
        if let Ok(real) = executable.canonicalize() {
            for ancestor in real.ancestors().take(8) {
                if ancestor.ends_with("node_modules") {
                    roots.push(ancestor.to_path_buf());
                    break;
                }
            }
        }
        if dir.ends_with(".nvmd/bin") {
            if let Some(manager) = dir.parent() {
                if let Some(default) = fs::read_to_string(manager.join("default"))
                    .ok()
                    .and_then(|s| stable(s.trim()))
                {
                    roots.push(manager.join("versions").join(default).join("node_modules"));
                }
            }
        }
        let version = roots.iter().find_map(|root| installed_version(root, name));
        return (true, version);
    }
    (false, None)
}

// npm packages may restrict the supported Node platform or architecture.
fn supports(value: Option<&Value>, target: &str) -> Result<bool, ()> {
    let Some(value) = value else {
        return Ok(true);
    };
    let entries = value.as_array().ok_or(())?;
    let mut positive = false;
    let mut found = false;
    for entry in entries {
        let name = entry.as_str().ok_or(())?;
        if let Some(excluded) = name.strip_prefix('!') {
            if excluded == target {
                return Ok(false);
            }
        } else {
            positive = true;
            found |= name == target || name == "any";
        }
    }
    Ok(!positive || found)
}

fn decode(package: Option<&str>, json: &Value) -> Result<Option<String>, ()> {
    if let Some(name) = package {
        if json["name"].as_str() != Some(name) {
            return Err(());
        }
        let os = if cfg!(windows) { "win32" } else { "darwin" };
        let arch = match env::consts::ARCH {
            "x86_64" => "x64",
            "aarch64" => "arm64",
            _ => return Ok(None),
        };
        if !supports(json.get("os"), os)? || !supports(json.get("cpu"), arch)? {
            return Ok(None);
        }
        return stable(json["version"].as_str().ok_or(())?)
            .map(Some)
            .ok_or(());
    }
    if json["draft"] != false || json["prerelease"] != false {
        return Ok(None);
    }
    let tag = json["tag_name"].as_str().ok_or(())?;
    let version = stable(tag.strip_prefix('v').unwrap_or(tag)).ok_or(())?;
    let applies = json["assets"].as_array().ok_or(())?.iter().any(|asset| {
        let Some(name) = asset["name"].as_str() else {
            return false;
        };
        let name = name.to_ascii_lowercase();
        let arch = match env::consts::ARCH {
            "x86_64" => name.contains("x64") || name.contains("x86_64"),
            "aarch64" => name.contains("arm64") || name.contains("aarch64"),
            _ => false,
        };
        name.starts_with("corax")
            && if cfg!(windows) {
                arch && (name.ends_with(".exe")
                    || name.ends_with(".msi")
                    || name.ends_with(".zip") && name.contains("win"))
            } else {
                (arch || name.contains("universal"))
                    && (name.ends_with(".dmg") || name.ends_with(".app.tar.gz"))
            }
    });
    Ok(applies.then_some(version))
}

async fn latest(package: Option<&str>) -> Result<Option<String>, ()> {
    let url = package.map_or_else(
        || CORAX.to_owned(),
        |name| format!("https://registry.npmjs.org/{name}/latest"),
    );
    let client = reqwest::Client::builder()
        .user_agent("Corax-Desktop")
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| ())?;
    let mut response = client.get(url).send().await.map_err(|_| ())?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(());
    }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| ())? {
        if data.len() + chunk.len() > LIMIT as usize {
            return Err(());
        }
        data.extend_from_slice(&chunk);
    }
    decode(package, &serde_json::from_slice(&data).map_err(|_| ())?)
}

#[tauri::command]
pub(crate) async fn desktop_release(
    window: tauri::WebviewWindow,
    product: String,
) -> Result<Release, &'static str> {
    super::trusted(&window).map_err(|_| "untrusted_window")?;
    let (command, package) = match product.as_str() {
        "codex" => ("codex", Some("@openai/codex")),
        "claude-code" => ("claude", Some("@anthropic-ai/claude-code")),
        "gemini" => ("gemini", Some("@google/gemini-cli")),
        "antigravity" => ("agy", None),
        "grok-build" => ("grok", Some("@xai-official/grok")),
        "corax" => ("corax", None),
        _ => return Err("unsupported_product"),
    };
    let (installed, current) = if command == "corax" {
        (true, stable(env!("CARGO_PKG_VERSION")))
    } else {
        tauri::async_runtime::spawn_blocking(move || inventory(command, package))
            .await
            .map_err(|_| "inventory_failed")?
    };
    let target = if current.is_some() && (package.is_some() || command == "corax") {
        latest(package).await
    } else {
        Ok(None)
    };
    Ok(Release {
        installed,
        current,
        failed: target.is_err(),
        latest: target.ok().flatten(),
    })
}

#[tauri::command]
pub(crate) async fn open_release_page(
    window: tauri::WebviewWindow,
    product: String,
) -> Result<(), &'static str> {
    super::trusted(&window).map_err(|_| "untrusted_window")?;
    let url = match product.as_str() {
        "corax" => "https://github.com/maple0814/Corax/releases",
        "codex" => "https://github.com/openai/codex/releases",
        "claude-code" => "https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md",
        "gemini" => "https://github.com/google-gemini/gemini-cli/releases",
        "grok-build" => "https://www.npmjs.com/package/@xai-official/grok",
        _ => return Err("unsupported_product"),
    };
    #[cfg(windows)]
    {
        use std::ptr::null;
        let wide: Vec<_> = url.encode_utf16().chain([0]).collect();
        // SAFETY: wide is a fixed, null-terminated HTTPS URL and lives through the call.
        let result = unsafe {
            windows_sys::Win32::UI::Shell::ShellExecuteW(
                std::ptr::null_mut(),
                null(),
                wide.as_ptr(),
                null(),
                null(),
                1,
            )
        };
        if result as isize > 32 {
            return Ok(());
        }
    }
    #[cfg(target_os = "macos")]
    if std::process::Command::new("/usr/bin/open")
        .arg(url)
        .status()
        .is_ok_and(|s| s.success())
    {
        return Ok(());
    }
    Err("open_failed")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn honors_package_platform_constraints() {
        assert_eq!(supports(None, "arm64"), Ok(true));
        assert_eq!(supports(Some(&json!(["arm64", "x64"])), "arm64"), Ok(true));
        assert_eq!(supports(Some(&json!(["!win32"])), "win32"), Ok(false));
        assert_eq!(supports(Some(&json!(["linux"])), "darwin"), Ok(false));
        assert_eq!(supports(Some(&json!([42])), "x64"), Err(()));
    }
    #[test]
    fn only_accepts_matching_stable_release_metadata() {
        let package = Some("@openai/codex");
        for v in ["1.2.3-beta.1", "1.0", "../foo", "1.2.3+local"] {
            assert!(stable(v).is_none());
        }
        assert!(decode(package, &json!({"name":"other","version":"2.0.1"})).is_err());
        assert_eq!(
            decode(package, &json!({"name":"@openai/codex","version":"2.0.1"})),
            Ok(Some(String::from("2.0.1")))
        );
        assert_eq!(
            decode(
                None,
                &json!({"draft":false,"prerelease":false,"tag_name":"v2.1.1","assets":[]})
            ),
            Ok(None)
        );
    }
}
