//! Stops the web view from showing browser UI: its own find bar, print and
//! reload shortcuts, permission prompts and autofill bubbles.

use tauri::{Runtime, plugin::TauriPlugin};

#[cfg(windows)]
fn quiet(webview: tauri::webview::PlatformWebview) -> windows_core::Result<()> {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, PermissionRequestedEventHandler};
    use windows_core::Interface;

    // SAFETY: called by Tauri on the thread that owns the web view.
    unsafe {
        let view = webview.controller().CoreWebView2()?;
        let settings = view.Settings()?;
        settings.SetIsStatusBarEnabled(false)?;
        settings.SetAreDefaultScriptDialogsEnabled(false)?;
        // Ctrl+F, Ctrl+P, F5 and the like. Editing keys such as Ctrl+C stay.
        settings.cast::<ICoreWebView2Settings3>()?.SetAreBrowserAcceleratorKeysEnabled(false)?;
        let autofill = settings.cast::<ICoreWebView2Settings4>()?;
        autofill.SetIsGeneralAutofillEnabled(false)?;
        autofill.SetIsPasswordAutosaveEnabled(false)?;

        // Answer instead of asking: the app pastes, and saves files dropped on
        // it. It has no use for anything else.
        let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND_UNKNOWN_PERMISSION;
            args.PermissionKind(&mut kind)?;
            let wanted = kind == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ
                || kind == COREWEBVIEW2_PERMISSION_KIND_FILE_READ_WRITE;
            args.SetState(if wanted {
                COREWEBVIEW2_PERMISSION_STATE_ALLOW
            } else {
                COREWEBVIEW2_PERMISSION_STATE_DENY
            })
        }));
        let mut token = 0;
        view.add_PermissionRequested(&handler, &mut token)?;
    }
    Ok(())
}

/// Applies to every window, including the tool windows opened from JavaScript.
pub fn native<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("native-webview")
        .on_webview_ready(|webview| {
            #[cfg(windows)]
            if let Err(error) = webview.with_webview(|platform| {
                if let Err(error) = quiet(platform) {
                    log::error!("Unable to turn off browser popups: {error}");
                }
            }) {
                log::error!("Unable to reach the web view: {error}");
            }
            #[cfg(not(windows))]
            let _ = webview;
        })
        .build()
}
