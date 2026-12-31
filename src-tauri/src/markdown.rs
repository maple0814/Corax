use rfd::FileDialog;
use std::{
    fs::OpenOptions,
    io::{ErrorKind, Write},
    path::Path,
};

fn valid(text: &str) -> bool {
    text.len() <= 2 * 1024 * 1024 && !text.trim().is_empty() && !text.contains('\0')
}
// The selected file belongs to the user; never accept an IPC path or overwrite a file.
fn save(path: &Path, text: &str) -> Result<(), String> {
    if !valid(text)
        || !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
    {
        return Err("answer_invalid".into());
    }
    let parent = path
        .parent()
        .ok_or("answer_invalid")?
        .canonicalize()
        .map_err(|_| "answer_write")?;
    if parent
        .components()
        .any(|p| p.as_os_str().eq_ignore_ascii_case(".corax"))
    {
        return Err("answer_invalid".into());
    }
    let name = path.file_name().ok_or("answer_invalid")?;
    #[cfg(windows)]
    if name.to_string_lossy().contains(':') {
        return Err("answer_invalid".into());
    }
    let target = parent.join(name);
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
        .map_err(|e| {
            if e.kind() == ErrorKind::AlreadyExists {
                "answer_exists"
            } else {
                "answer_write"
            }
        })?;
    if file
        .write_all(text.as_bytes())
        .and_then(|_| file.sync_all())
        .is_err()
    {
        if let (Ok(created), Ok(current)) = (
            same_file::Handle::from_file(file),
            same_file::Handle::from_path(&target),
        ) {
            if created == current {
                let _ = std::fs::remove_file(target);
            }
        }
        return Err("answer_write".into());
    }
    Ok(())
}
#[tauri::command]
pub async fn save_answer_markdown(
    window: tauri::WebviewWindow,
    text: String,
) -> Result<bool, String> {
    super::trusted(&window)?;
    if !valid(&text) {
        return Err("answer_invalid".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = FileDialog::new()
            .add_filter("Markdown", &["md"])
            .set_file_name("Corax.md")
            .save_file()
        else {
            return Ok(false);
        };
        save(&path, &text)?;
        Ok(true)
    })
    .await
    .map_err(|_| "answer_write".to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn markdown_is_external_and_never_overwrites() {
        let dir = std::env::temp_dir().join(format!(
            "corax-answer-{}-{}",
            std::process::id(),
            getrandom::u64().unwrap()
        ));
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("answer.md");
        let text = "# 中文\n\n```ts\nconst a = 1;\n```";
        save(&path, text).unwrap();
        assert_eq!(save(&path, "other").unwrap_err(), "answer_exists");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        assert!(save(&dir.join("other.txt"), text).is_err());
        assert!(save(&dir.join("big.md"), &"x".repeat(2 * 1024 * 1024 + 1)).is_err());
        let root = dir.join(".corax");
        std::fs::create_dir(&root).unwrap();
        assert!(save(&root.join("data.md"), text).is_err());
        std::fs::remove_dir(root).unwrap();
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }
}
