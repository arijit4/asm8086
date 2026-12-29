//! Local file access for the editor.
//!
//! The webview never chooses a path on its own: every path comes from a native
//! dialog, and `file_save` only writes to paths the user picked this session.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};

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
}

#[derive(Serialize)]
pub struct OpenedFile {
    path: String,
    name: String,
    content: String,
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

fn write(path: &Path, content: &str) -> Result<(), String> {
    fs::write(path, content).map_err(|error| format!("Couldn't write {}: {error}", path.display()))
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
    let content = fs::read_to_string(&path)
        .map_err(|error| format!("Couldn't read {}: {error}", path.display()))?;
    granted.grant(&path)?;
    Ok(Some(OpenedFile {
        name: file_name(&path),
        path: path.to_string_lossy().into_owned(),
        content,
    }))
}

#[tauri::command]
pub async fn file_save(
    path: String,
    content: String,
    granted: State<'_, GrantedPaths>,
) -> Result<(), String> {
    let path = PathBuf::from(path);
    if !granted.contains(&path)? {
        return Err("This file wasn't opened through a file dialog.".into());
    }
    write(&path, &content)
}

#[tauri::command]
pub async fn file_save_as(
    suggested_name: String,
    content: String,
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
    write(&path, &content)?;
    granted.grant(&path)?;
    Ok(Some(SavedFile {
        name: file_name(&path),
        path: path.to_string_lossy().into_owned(),
    }))
}
