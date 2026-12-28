use serde::Serialize;
use std::collections::BTreeMap;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(windows)]
mod windows;

const LIMIT: usize = 8192;
const ERROR: &str = "fonts_unavailable";

#[derive(Serialize)]
pub(crate) struct Family {
    family: String,
    aliases: Vec<String>,
    monospace: bool,
}

fn valid(name: &str) -> bool {
    !name.is_empty()
        && name == name.trim()
        && !name.starts_with(['.', '@'])
        && name.encode_utf16().count() <= 128
        && !name.chars().any(|c| {
            c.is_control()
                || "\"\\/:;{}<>".contains(c)
                || matches!(c, '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

#[derive(Default)]
struct Catalog(BTreeMap<String, Family>);

impl Catalog {
    fn add(&mut self, family: String, aliases: impl IntoIterator<Item = String>, monospace: bool) {
        if !valid(&family) {
            return;
        }
        let row = self
            .0
            .entry(family.to_lowercase())
            .or_insert_with(|| Family {
                family,
                aliases: Vec::new(),
                monospace,
            });
        for name in aliases {
            if row.aliases.len() < 8
                && valid(&name)
                && name != row.family
                && !row.aliases.contains(&name)
            {
                row.aliases.push(name);
            }
        }
    }
}

fn read() -> Result<Vec<Family>, &'static str> {
    #[cfg(target_os = "macos")]
    let catalog = macos::collect();
    #[cfg(windows)]
    let catalog = windows::collect();
    #[cfg(not(any(target_os = "macos", windows)))]
    let catalog: Option<Catalog> = None;
    catalog
        .filter(|c| !c.0.is_empty() && c.0.len() <= LIMIT)
        .map(|c| c.0.into_values().collect())
        .ok_or(ERROR)
}

#[tauri::command]
pub(crate) async fn list_system_fonts(
    window: tauri::WebviewWindow,
) -> Result<Vec<Family>, &'static str> {
    super::trusted(&window).map_err(|_| ERROR)?;
    tauri::async_runtime::spawn_blocking(read)
        .await
        .map_err(|_| ERROR)?
}

#[cfg(all(test, any(target_os = "macos", windows)))]
mod tests {
    #[test]
    fn native_catalog_has_real_fixed_and_proportional_families() {
        let rows = super::read().expect("system catalog");
        let mono = rows.iter().filter(|f| f.monospace).count();
        println!(
            "families={} fixed={} localized={}",
            rows.len(),
            mono,
            rows.iter().filter(|f| !f.aliases.is_empty()).count()
        );
        assert!(mono > 0 && mono < rows.len());
        assert!(rows
            .iter()
            .all(|f| super::valid(&f.family) && f.aliases.iter().all(|a| super::valid(a))));
        assert!(rows
            .windows(2)
            .all(|p| p[0].family.to_lowercase() < p[1].family.to_lowercase()));
    }
}
