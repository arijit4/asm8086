//! Local file access for the editor.
//!
//! The webview never chooses a path on its own: every path comes from a native
//! dialog, and `file_save` only writes to paths the user picked this session.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};

use crate::emulator::charset;
use crate::emulator::macros::Loader;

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

#[derive(Clone, Default)]
pub struct GrantedPaths(Arc<Mutex<HashSet<PathBuf>>>);

impl GrantedPaths {
    fn grant(&self, path: &Path) -> Result<(), String> {
        self.0
            .lock()
            .map_err(|error| error.to_string())?
            .insert(path.to_path_buf());
        Ok(())
    }

    /// Whether `file`, already canonical, is one the user gave access to.
    fn holds(&self, file: &Path) -> bool {
        self.0
            .lock()
            .is_ok_and(|paths| paths.iter().any(|path| fs::canonicalize(path).is_ok_and(|other| other == file)))
    }

    pub(crate) fn contains(&self, path: &Path) -> Result<bool, String> {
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

#[derive(Clone, Serialize)]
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

#[derive(Serialize)]
pub struct OpenedFolder {
    name: String,
    path: String,
    tree: Vec<TreeNode>,
}

#[derive(Serialize)]
pub struct TreeNode {
    name: String,
    path: String,
    /// present on folders only
    #[serde(skip_serializing_if = "Option::is_none")]
    children: Option<Vec<TreeNode>>,
}

const TREE_DEPTH: usize = 8;
const TREE_ENTRIES: usize = 2000;

/// Folders and source files under `folder`, folders first. Folders with no
/// source inside are left out, as are hidden and dependency folders.
fn scan(folder: &Path, depth: usize, budget: &mut usize, granted: &GrantedPaths) -> Result<Vec<TreeNode>, String> {
    let entries = fs::read_dir(folder)
        .map_err(|error| format!("Couldn't read {}: {error}", folder.display()))?;
    let mut nodes = Vec::new();
    for entry in entries.filter_map(Result::ok) {
        if *budget == 0 {
            break;
        }
        let path = entry.path();
        let name = file_name(&path);
        // `file_type` doesn't follow links, so a link can't lead outside the folder.
        let Ok(kind) = entry.file_type() else { continue };
        let children = if kind.is_dir() {
            if depth >= TREE_DEPTH || name.starts_with('.') || name == "node_modules" || name == "target" {
                continue;
            }
            match scan(&path, depth + 1, budget, granted) {
                Ok(children) if !children.is_empty() => Some(children),
                _ => continue,
            }
        } else if kind.is_file() && has_extension(&path, &["asm", "inc"]) {
            granted.grant(&path)?;
            None
        } else {
            continue;
        };
        *budget -= 1;
        nodes.push(TreeNode { name, path: path.to_string_lossy().into_owned(), children });
    }
    nodes.sort_by_key(|node| (node.children.is_none(), node.name.to_lowercase()));
    Ok(nodes)
}

fn has_extension(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .is_some_and(|found| extensions.iter().any(|wanted| found.eq_ignore_ascii_case(wanted)))
}

fn read(path: &Path, granted: &GrantedPaths) -> Result<OpenedFile, String> {
    let bytes = fs::read(path)
        .map_err(|error| format!("Couldn't read {}: {error}", path.display()))?;
    let (content, encoding) = decode(bytes);
    granted.grant(path)?;
    Ok(OpenedFile {
        name: file_name(path),
        path: path.to_string_lossy().into_owned(),
        content,
        encoding,
    })
}

const RECENT_FILES: usize = 20;

#[derive(Serialize)]
pub struct RecentFile {
    path: String,
    name: String,
}

/// Puts `path` at the front of the list kept in `list`. Only paths that came
/// through a dialog get here, so what is in the list may be opened again.
fn remember(list: &Path, path: &str) {
    let mut paths = recent_paths(list);
    paths.retain(|other| other != path);
    paths.insert(0, path.to_owned());
    paths.truncate(RECENT_FILES);
    // Losing the list costs nothing worth reporting.
    if let Some(folder) = list.parent() {
        let _ = fs::create_dir_all(folder);
    }
    if let Ok(json) = serde_json::to_string(&paths) {
        let _ = fs::write(list, json);
    }
}

fn recent_paths(list: &Path) -> Vec<String> {
    fs::read(list)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn recent_list<R: tauri::Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|folder| folder.join("recent-files.json"))
}

fn note<R: tauri::Runtime>(app: &AppHandle<R>, path: &str) {
    if let Some(list) = recent_list(app) {
        remember(&list, path);
    }
}

/// Reads what `program` includes as `name`, written in the file `from`. Only
/// source files in the program's own folder, or ones the user has opened, so
/// that a downloaded program can't read anything else.
fn included(
    program: &Path,
    granted: &GrantedPaths,
    name: &str,
    from: Option<&str>,
) -> Result<(String, String), String> {
    let beside = from.map(Path::new).unwrap_or(program).parent().unwrap_or(Path::new("."));
    let path = beside.join(name.replace('\\', "/"));
    if !has_extension(&path, &["inc", "asm"]) {
        return Err(format!("can't include '{name}': only .inc and .asm files can be included"));
    }
    let file = fs::canonicalize(&path)
        .map_err(|_| format!("can't include '{name}': no such file beside this program"))?;
    let folder = program.parent().and_then(|folder| fs::canonicalize(folder).ok());
    if !folder.is_some_and(|folder| file.starts_with(folder)) && !granted.holds(&file) {
        return Err(format!(
            "can't include '{name}': it is outside this program's folder (open the folder that holds it)"
        ));
    }
    let bytes = fs::read(&file).map_err(|error| format!("can't include '{name}': {error}"))?;
    Ok((file.to_string_lossy().into_owned(), decode(bytes).0))
}

/// The include reader for the program saved at `path`.
pub fn include_loader(path: String, granted: &GrantedPaths) -> Option<Box<Loader>> {
    let program = PathBuf::from(path);
    if !granted.contains(&program).unwrap_or(false) {
        return None;
    }
    let granted = granted.clone();
    Some(Box::new(move |name: &str, from: Option<&str>| included(&program, &granted, name, from)))
}

/// Larger than any source file; keeps a stray drop from freezing the app.
const DROPPED_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Clone, Serialize)]
struct Dropped {
    /// which drop this answers
    id: u64,
    files: Vec<OpenedFile>,
    skipped: Vec<String>,
}

/// Reads the source files among those dropped at `paths` and tells the window.
#[cfg(windows)]
pub fn open_dropped<R: tauri::Runtime>(webview: &tauri::Webview<R>, id: u64, paths: Vec<PathBuf>) {
    let granted = webview.state::<GrantedPaths>();
    let mut dropped = Dropped { id, files: Vec::new(), skipped: Vec::new() };
    for path in paths {
        let source = has_extension(&path, &["asm", "inc", "txt"])
            && fs::metadata(&path).is_ok_and(|found| found.is_file() && found.len() <= DROPPED_BYTES);
        match source.then(|| read(&path, &granted)) {
            Some(Ok(file)) => {
                note(webview.app_handle(), &file.path);
                dropped.files.push(file);
            }
            _ => dropped.skipped.push(file_name(&path)),
        }
    }
    if let Err(error) = webview.emit_to(webview.label(), "files-dropped", dropped) {
        log::error!("Unable to hand over the dropped files: {error}");
    }
}

/// An example's own include file, handed over by the editor so that the example
/// runs before anything is saved. A file on disk comes first.
pub fn with_bundled(disk: Option<Box<Loader>>, bundled: Bundled) -> Box<Loader> {
    Box::new(move |name, from| {
        let found = disk.as_ref().map(|load| load(name, from));
        match found {
            Some(Ok(file)) => Ok(file),
            _ if name.eq_ignore_ascii_case(&bundled.name) => {
                Ok((bundled.name.clone(), bundled.code.clone()))
            }
            Some(refused) => refused,
            None => Err("save this program first, so the file can be found beside it".into()),
        }
    })
}

#[derive(Deserialize)]
pub struct Bundled {
    name: String,
    code: String,
}

// These commands are `async` so the blocking dialogs stay off the main thread.

/// The files opened or saved lately that still exist, newest first.
#[tauri::command]
pub async fn recent_files(app: AppHandle, granted: State<'_, GrantedPaths>) -> Result<Vec<RecentFile>, String> {
    let Some(list) = recent_list(&app) else {
        return Ok(Vec::new());
    };
    let mut files = Vec::new();
    for path in recent_paths(&list) {
        let file = PathBuf::from(&path);
        if file.is_file() {
            granted.grant(&file)?;
            files.push(RecentFile { name: file_name(&file), path });
        }
    }
    Ok(files)
}

#[tauri::command]
pub async fn file_open(
    app: AppHandle,
    granted: State<'_, GrantedPaths>,
) -> Result<Vec<OpenedFile>, String> {
    let mut opened = Vec::new();
    for picked in dialog(&app).blocking_pick_files().unwrap_or_default() {
        let file = read(&into_path(picked)?, &granted)?;
        note(&app, &file.path);
        opened.push(file);
    }
    Ok(opened)
}

#[tauri::command]
pub async fn folder_open(
    app: AppHandle,
    granted: State<'_, GrantedPaths>,
) -> Result<Option<OpenedFolder>, String> {
    #[cfg(desktop)]
    let picked = app.dialog().file().blocking_pick_folder();
    #[cfg(mobile)]
    let picked: Option<FilePath> = {
        let _ = &app;
        return Err("Opening a folder isn't supported on this device.".into());
    };

    let Some(picked) = picked else {
        return Ok(None);
    };
    let folder = into_path(picked)?;
    granted.grant(&folder)?;
    Ok(Some(OpenedFolder {
        name: file_name(&folder),
        path: folder.to_string_lossy().into_owned(),
        tree: scan(&folder, 0, &mut TREE_ENTRIES.clone(), &granted)?,
    }))
}

/// Lists an opened folder again.
#[tauri::command]
pub async fn folder_scan(path: String, granted: State<'_, GrantedPaths>) -> Result<Vec<TreeNode>, String> {
    let folder = PathBuf::from(path);
    if !granted.contains(&folder)? {
        return Err("This folder wasn't opened through a dialog.".into());
    }
    scan(&folder, 0, &mut TREE_ENTRIES.clone(), &granted)
}

/// Opens a file listed in the tree.
#[tauri::command]
pub async fn file_read(path: String, app: AppHandle, granted: State<'_, GrantedPaths>) -> Result<OpenedFile, String> {
    let path = PathBuf::from(path);
    if !granted.contains(&path)? {
        return Err("This file isn't part of an opened folder.".into());
    }
    let file = read(&path, &granted)?;
    note(&app, &file.path);
    Ok(file)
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
    let saved = SavedFile {
        name: file_name(&path),
        path: path.to_string_lossy().into_owned(),
        encoding,
    };
    note(&app, &saved.path);
    Ok(Some(saved))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_includes_its_own_files_and_nothing_else() {
        let root = std::env::temp_dir().join(format!("asm8086-include-{}", std::process::id()));
        let project = root.join("project");
        fs::create_dir_all(project.join("lib")).unwrap();
        fs::write(project.join("lib/show.inc"), "include 'more.inc'\nSHOW MACRO c\n PUTC c\nENDM\nEND\n").unwrap();
        fs::write(project.join("lib/more.inc"), "include 'asm8086.inc'\nLETTER EQU 'A'\n").unwrap();
        fs::write(project.join("bad.inc"), "\n MOV AX, nowhere+\n").unwrap();
        fs::write(root.join("secret.inc"), "x EQU 1\n").unwrap();
        let main = project.join("main.asm");
        fs::write(&main, "").unwrap();
        let granted = GrantedPaths::default();
        let path = main.to_string_lossy().into_owned();
        assert!(include_loader(path.clone(), &granted).is_none());
        granted.grant(&main).unwrap();
        let loader = include_loader(path, &granted).unwrap();

        let build = |source: &str| crate::emulator::assembler::assemble_with(source, Some(&*loader));
        let good = build("include 'lib\\show.inc'\nORG 100h\nSHOW LETTER\nRET");
        assert!(good.ok, "{:?}", good.errors);
        // What an include says is wrong is reported where it was included.
        let bad = build("ORG 100h\ninclude 'bad.inc'\nRET");
        assert_eq!(bad.errors[0].line, 2);
        assert!(bad.errors[0].message.starts_with("bad.inc line 2: "), "{:?}", bad.errors);
        for (name, why) in [("../secret.inc", "outside"), ("none.inc", "no such file"), ("main.txt", "only .inc")] {
            let refused = build(&format!("ORG 100h\ninclude '{name}'\nRET"));
            assert!(refused.errors[0].message.contains(why), "{:?}", refused.errors);
        }
        // Opening the file by hand allows it.
        granted.grant(&root.join("secret.inc")).unwrap();
        assert!(build("ORG 100h\ninclude '../secret.inc'\nRET").ok);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recent_files_are_newest_first_without_repeats() {
        let list = std::env::temp_dir().join(format!("asm8086-recent-{}.json", std::process::id()));
        for path in ["a.asm", "b.asm", "a.asm"] {
            remember(&list, path);
        }
        assert_eq!(recent_paths(&list), ["a.asm", "b.asm"]);
        for n in 0..30 {
            remember(&list, &format!("{n}.asm"));
        }
        assert_eq!(recent_paths(&list).len(), RECENT_FILES);
        fs::remove_file(list).unwrap();
    }

    #[test]
    fn the_tree_lists_sources_folders_first_and_grants_them() {
        let root = std::env::temp_dir().join(format!("asm8086-tree-{}", std::process::id()));
        for dir in ["lib", "empty", ".git"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        for file in ["b.asm", "A.ASM", "notes.txt", "lib/io.inc", ".git/x.asm"] {
            fs::write(root.join(file), "").unwrap();
        }
        let granted = GrantedPaths::default();
        let tree = scan(&root, 0, &mut TREE_ENTRIES.clone(), &granted).unwrap();
        let names: Vec<_> = tree.iter().map(|node| node.name.as_str()).collect();
        assert_eq!(names, ["lib", "A.ASM", "b.asm"]);
        assert!(granted.contains(&root.join("lib").join("io.inc")).unwrap());
        assert!(!granted.contains(&root.join("notes.txt")).unwrap());
        fs::remove_dir_all(root).unwrap();
    }

}
