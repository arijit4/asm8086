//! Local file access for the editor.
//!
//! The webview never chooses a path on its own: every path comes from a native
//! dialog, and `file_save` only writes to paths the user picked this session.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};

use crate::emulator::charset;

/// UTF-8, or the code page DOS-era sources were written in.
#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Encoding {
    #[default]
    #[serde(rename = "utf-8")]
    Utf8,
    Cp437,
}

fn decode(bytes: Vec<u8>) -> (String, Encoding) {
    match String::from_utf8(bytes) {
        Ok(text) => (text, Encoding::Utf8),
        Err(error) => (charset::decode_text(error.as_bytes()), Encoding::Cp437),
    }
}

#[derive(Default)]
pub struct GrantedPaths(Mutex<HashSet<PathBuf>>);

impl GrantedPaths {
    fn grant(&self, path: &Path) -> Result<(), String> {
        self.0
            .lock()
            .map_err(|error| error.to_string())?
            .insert(path.to_path_buf());
        Ok(())
    }

    fn contains(&self, path: &Path) -> Result<bool, String> {
        Ok(self
            .0
            .lock()
            .map_err(|error| error.to_string())?
            .contains(path))
    }
}

#[derive(Serialize)]
pub struct SavedFile {
    path: String,
    name: String,
    encoding: Encoding,
}

#[derive(Serialize)]
pub struct OpenedFile {
    path: String,
    name: String,
    content: String,
    encoding: Encoding,
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "untitled.asm".into())
}

fn into_path(file: FilePath) -> Result<PathBuf, String> {
    file.into_path().map_err(|error| error.to_string())
}

fn dialog(app: &AppHandle) -> FileDialogBuilder<tauri::Wry> {
    app.dialog()
        .file()
        .add_filter("Assembly", &["asm", "inc"])
        .add_filter("Text", &["txt"])
        .add_filter("All files", &["*"])
}

/// Keeps the file's encoding unless the text now needs UTF-8. Returns the one used.
fn write(path: &Path, content: &str, encoding: Encoding) -> Result<Encoding, String> {
    let legacy = match encoding {
        Encoding::Cp437 => charset::encode_text(content),
        Encoding::Utf8 => None,
    };
    let used = if legacy.is_some() { Encoding::Cp437 } else { Encoding::Utf8 };
    let bytes = legacy.unwrap_or_else(|| content.as_bytes().to_vec());
    fs::write(path, bytes)
        .map_err(|error| format!("Couldn't write {}: {error}", path.display()))?;
    Ok(used)
}

// These commands are `async` so the blocking dialogs stay off the main thread.

#[tauri::command]
pub async fn file_open(
    app: AppHandle,
    granted: State<'_, GrantedPaths>,
) -> Result<Option<OpenedFile>, String> {
    let Some(picked) = dialog(&app).blocking_pick_file() else {
        return Ok(None);
    };
    let path = into_path(picked)?;
    let bytes = fs::read(&path)
        .map_err(|error| format!("Couldn't read {}: {error}", path.display()))?;
    let (content, encoding) = decode(bytes);
    granted.grant(&path)?;
    Ok(Some(OpenedFile {
        name: file_name(&path),
        path: path.to_string_lossy().into_owned(),
        content,
        encoding,
    }))
}

#[tauri::command]
pub async fn file_save(
    path: String,
    content: String,
    encoding: Encoding,
    granted: State<'_, GrantedPaths>,
) -> Result<Encoding, String> {
    let path = PathBuf::from(path);
    if !granted.contains(&path)? {
        return Err("This file wasn't opened through a file dialog.".into());
    }
    write(&path, &content, encoding)
}

#[tauri::command]
pub async fn file_save_as(
    suggested_name: String,
    content: String,
    encoding: Encoding,
    app: AppHandle,
    granted: State<'_, GrantedPaths>,
) -> Result<Option<SavedFile>, String> {
    let Some(picked) = dialog(&app)
        .set_file_name(&suggested_name)
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = into_path(picked)?;
    let encoding = write(&path, &content, encoding)?;
    granted.grant(&path)?;
    Ok(Some(SavedFile {
        name: file_name(&path),
        path: path.to_string_lossy().into_owned(),
        encoding,
    }))
}
