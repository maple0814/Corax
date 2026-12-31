use super::Click;
use windows::{
    core::{IInspectable, HSTRING},
    Data::Xml::Dom::XmlDocument,
    Foundation::TypedEventHandler,
    UI::Notifications::{
        NotificationSetting, ToastNotification, ToastNotificationManager as Manager, ToastNotifier,
    },
};
const APP: &str = "ai.corax.desktop";
fn notifier() -> windows::core::Result<ToastNotifier> {
    Manager::CreateToastNotifierWithId(&HSTRING::from(APP))
}
pub(super) fn permission(_: bool) -> &'static str {
    match notifier().and_then(|n| n.Setting()) {
        Ok(NotificationSetting::Enabled) => "granted",
        Ok(_) => "denied",
        Err(_) => "unavailable",
    }
}
pub(super) struct Ticket {
    notifier: ToastNotifier,
    toast: ToastNotification,
    token: i64,
    tag: HSTRING,
}
impl Drop for Ticket {
    fn drop(&mut self) {
        let _ = self.toast.RemoveActivated(self.token);
        let _ = self.notifier.Hide(&self.toast);
        if let Ok(history) = Manager::History() {
            let _ = history.RemoveGroupedTagWithId(
                &self.tag,
                &HSTRING::from("Corax"),
                &HSTRING::from(APP),
            );
        }
    }
}
pub(super) fn show(id: &str, text: &str, click: Click) -> Result<Ticket, String> {
    send(id, text, click).map_err(|_| "notice_unavailable".into())
}
fn send(id: &str, text: &str, click: Click) -> windows::core::Result<Ticket> {
    let notifier = notifier()?;
    let xml = XmlDocument::new()?;
    // text comes exclusively from the fixed localized message table.
    xml.LoadXml(&HSTRING::from(format!(r#"<toast><visual><binding template="ToastGeneric"><text>Corax</text><text>{text}</text></binding></visual><audio silent="true"/></toast>"#)))?;
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    let tag = HSTRING::from(&id.replace('-', "")[..16]);
    toast.SetTag(&tag)?;
    toast.SetGroup(&HSTRING::from("Corax"))?;
    let handler = TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, _| {
        click.activate();
        Ok(())
    });
    let token = toast.Activated(&handler)?;
    let ticket = Ticket {
        notifier,
        toast,
        tag,
        token,
    };
    ticket.notifier.Show(&ticket.toast)?;
    Ok(ticket)
}
