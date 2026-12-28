use super::{Catalog, LIMIT};
use core_foundation::{
    array::{CFArray, CFArrayRef},
    base::{CFType, CFTypeRef, TCFType},
    string::{CFString, CFStringRef},
};
use std::ptr;

// Core Text uses CGFloat = double on both supported macOS architectures.
#[link(name = "CoreText", kind = "framework")]
extern "C" {
    fn CTFontManagerCopyAvailableFontFamilyNames() -> CFArrayRef;
    fn CTFontCreateWithName(
        name: CFStringRef,
        size: f64,
        matrix: *const std::ffi::c_void,
    ) -> CFTypeRef;
    fn CTFontCopyFamilyName(font: CFTypeRef) -> CFStringRef;
    fn CTFontCopyLocalizedName(
        font: CFTypeRef,
        key: CFStringRef,
        language: *mut CFStringRef,
    ) -> CFStringRef;
    fn CTFontGetSymbolicTraits(font: CFTypeRef) -> u32;
    static kCTFontFamilyNameKey: CFStringRef;
}

pub(super) fn collect() -> Option<Catalog> {
    // SAFETY: the manager returns a retained array of CFStrings. Each non-null
    // Copy/Create result is owned by exactly one CF wrapper for its lifetime.
    unsafe {
        let raw = CTFontManagerCopyAvailableFontFamilyNames();
        if raw.is_null() {
            return None;
        }
        let names = CFArray::<CFString>::wrap_under_create_rule(raw);
        if names.len() as usize > LIMIT {
            return None;
        }
        let mut result = Catalog::default();
        for name in names.iter() {
            let raw = CTFontCreateWithName(name.as_concrete_TypeRef(), 0.0, ptr::null());
            if raw.is_null() {
                continue;
            }
            let font = CFType::wrap_under_create_rule(raw);
            let raw = CTFontCopyFamilyName(font.as_CFTypeRef());
            if raw.is_null() {
                continue;
            }
            let family = CFString::wrap_under_create_rule(raw).to_string();
            let mut aliases = vec![name.to_string()];
            let localized =
                CTFontCopyLocalizedName(font.as_CFTypeRef(), kCTFontFamilyNameKey, ptr::null_mut());
            if !localized.is_null() {
                aliases.push(CFString::wrap_under_create_rule(localized).to_string());
            }
            const MONOSPACE: u32 = 1 << 10; // kCTFontMonoSpaceTrait
            result.add(
                family,
                aliases,
                CTFontGetSymbolicTraits(font.as_CFTypeRef()) & MONOSPACE != 0,
            );
        }
        Some(result)
    }
}
