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

/// A browser drop hides where a file is, and without that it can't be saved
/// back or have its includes found. The page hands the dropped `File` objects
/// back to us, and WebView2 says where each one lives. Only real files the user
/// gave the page can arrive this way, never a path it made up.
#[cfg(windows)]
fn dropped_files<R: Runtime>(webview: tauri::Webview<R>, platform: &tauri::webview::PlatformWebview) -> windows_core::Result<()> {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, WebMessageReceivedEventHandler, take_pwstr};
    use windows_core::{Interface, PWSTR};

    // SAFETY: called by Tauri on the thread that owns the web view; the strings
    // WebView2 allocates are freed by `take_pwstr`.
    unsafe {
        let view = platform.controller().CoreWebView2()?;
        let handler = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut json = PWSTR::null();
            args.WebMessageAsJson(&mut json)?;
            // Everything else posted by the page is Tauri's own.
            let message: String = serde_json::from_str(&take_pwstr(json)).unwrap_or_default();
            let Some(id) = message.strip_prefix("asm8086Drop:").and_then(|id| id.parse().ok()) else {
                return Ok(());
            };
            let objects = args.cast::<ICoreWebView2WebMessageReceivedEventArgs2>()?.AdditionalObjects()?;
            let mut count = 0;
            objects.Count(&mut count)?;
            let mut paths = Vec::new();
            for index in 0..count {
                let mut path = PWSTR::null();
                objects.GetValueAtIndex(index)?.cast::<ICoreWebView2File>()?.Path(&mut path)?;
                paths.push(std::path::PathBuf::from(take_pwstr(path)));
            }
            crate::files::open_dropped(&webview, id, paths);
            Ok(())
        }));
        let mut token = 0;
        view.add_WebMessageReceived(&handler, &mut token)?;
    }
    Ok(())
}

/// Applies to every window, including the tool windows opened from JavaScript.
pub fn native<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("native-webview")
        .on_webview_ready(|webview| {
            #[cfg(windows)]
            let view = webview.clone();
            #[cfg(windows)]
            if let Err(error) = webview.with_webview(move |platform| {
                // Files are only dropped on the editor's window.
                if view.label() == "main"
                    && let Err(error) = dropped_files(view, &platform)
                {
                    log::error!("Unable to learn where dropped files are: {error}");
                }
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
