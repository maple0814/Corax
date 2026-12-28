use super::{Catalog, LIMIT};
use ::windows::{core::Interface, Win32::Graphics::DirectWrite::*};

fn localized(names: &IDWriteLocalizedStrings, index: u32) -> Option<(String, String)> {
    // SAFETY: the index comes from this collection and both buffers include a terminator.
    unsafe {
        let len = names.GetStringLength(index).ok()? as usize;
        if !(1..=128).contains(&len) {
            return None;
        }
        let mut value = vec![0; len + 1];
        names.GetString(index, &mut value).ok()?;
        let mut locale = [0; 86];
        names.GetLocaleName(index, &mut locale).ok()?;
        let end = locale.iter().position(|c| *c == 0)?;
        Some((
            String::from_utf16(&locale[..end])
                .ok()?
                .to_ascii_lowercase(),
            String::from_utf16(&value[..len]).ok()?,
        ))
    }
}

pub(super) fn collect() -> Option<Catalog> {
    // SAFETY: the shared factory only enumerates installed fonts. COM objects
    // remain on the calling worker and are released by their Rust wrappers.
    unsafe {
        let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED).ok()?;
        let mut collection = None;
        factory
            .GetSystemFontCollection(&mut collection, true)
            .ok()?;
        let collection = collection?;
        let count = collection.GetFontFamilyCount();
        if count as usize > LIMIT {
            return None;
        }
        let mut result = Catalog::default();
        for i in 0..count {
            let Ok(family) = collection.GetFontFamily(i) else {
                continue;
            };
            let Ok(names) = family.GetFamilyNames() else {
                continue;
            };
            let mut values: Vec<_> = (0..names.GetCount().min(256))
                .filter_map(|i| localized(&names, i))
                .collect();
            values.sort_by_key(|(locale, _)| match locale.as_str() {
                "en-us" => 0,
                "zh-cn" => 1,
                s if s.starts_with("zh-") => 2,
                _ => 3,
            });
            let mut names = values
                .into_iter()
                .map(|(_, name)| name)
                .filter(|s| super::valid(s));
            let Some(name) = names.next() else { continue };
            let mono = family
                .GetFirstMatchingFont(
                    DWRITE_FONT_WEIGHT_NORMAL,
                    DWRITE_FONT_STRETCH_NORMAL,
                    DWRITE_FONT_STYLE_NORMAL,
                )
                .and_then(|f| f.cast::<IDWriteFont1>())
                .is_ok_and(|font| font.IsMonospacedFont().as_bool());
            result.add(name, names, mono);
        }
        Some(result)
    }
}
