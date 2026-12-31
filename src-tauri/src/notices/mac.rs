use super::Click;
use std::ffi::{c_char, c_void, CString};
extern "C" {
    fn corax_permission(request: bool) -> i32;
    fn corax_post(
        id: *const c_char,
        body: *const c_char,
        context: *mut c_void,
        activate: extern "C" fn(*mut c_void),
        release: extern "C" fn(*mut c_void),
    ) -> bool;
    fn corax_remove(id: *const c_char);
}
pub(super) fn permission(request: bool) -> &'static str {
    match unsafe { corax_permission(request) } {
        1 => "granted",
        0 => "denied",
        _ => "unavailable",
    }
}
pub(super) struct Ticket(CString);
impl Drop for Ticket {
    fn drop(&mut self) {
        unsafe { corax_remove(self.0.as_ptr()) }
    }
}
extern "C" fn activate(raw: *mut c_void) {
    // The delegate holds a strong reference to the route during this call.
    let click = unsafe { &*raw.cast::<Click>() };
    click.activate();
}
extern "C" fn release(raw: *mut c_void) {
    unsafe {
        drop(Box::from_raw(raw.cast::<Click>()));
    }
}
pub(super) fn show(id: &str, text: &str, click: Click) -> Result<Ticket, String> {
    let key = CString::new(id).map_err(|_| "notice_invalid")?;
    let body = CString::new(text).map_err(|_| "notice_invalid")?;
    // corax_post takes ownership even if the process lacks a bundle identity.
    let raw = Box::into_raw(Box::new(click)).cast();
    if unsafe { corax_post(key.as_ptr(), body.as_ptr(), raw, activate, release) } {
        Ok(Ticket(key))
    } else {
        Err("notice_unavailable".into())
    }
}
