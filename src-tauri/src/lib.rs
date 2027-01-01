pub mod emulator;
mod files;
mod webview;

use std::sync::{Mutex, MutexGuard};
use tauri::State;

use emulator::machine::{Machine, Snapshot, TraceBatch};

#[derive(Default)]
struct EmulatorState {
    machine: Mutex<Machine>,
}

fn lock_machine(state: &EmulatorState) -> Result<MutexGuard<'_, Machine>, String> {
    state
        .machine
        .lock()
        .map_err(|error| format!("emulator state lock failed: {error}"))
}

#[tauri::command]
fn emu_assemble(source: String, state: State<'_, EmulatorState>) -> Result<Snapshot, String> {
    Ok(lock_machine(&state)?.assemble(&source))
}

/// Where the program being assembled is saved, which is where its includes are.
#[tauri::command]
fn emu_set_program(
    path: Option<String>,
    bundled: Option<files::Bundled>,
    granted: State<'_, files::GrantedPaths>,
    state: State<'_, EmulatorState>,
) -> Result<(), String> {
    let disk = path.and_then(|path| files::include_loader(path, &granted));
    let loader = match bundled {
        Some(bundled) => Some(files::with_bundled(disk, bundled)),
        None => disk,
    };
    lock_machine(&state)?.set_includes(loader);
    Ok(())
}

#[tauri::command]
fn emu_snapshot(state: State<'_, EmulatorState>) -> Result<Snapshot, String> {
    Ok(lock_machine(&state)?.snapshot())
}

#[tauri::command]
fn emu_trace_since(
    session: u64,
    revision: u64,
    cursor: usize,
    state: State<'_, EmulatorState>,
) -> Result<TraceBatch, String> {
    Ok(lock_machine(&state)?.trace_since(session, revision, cursor))
}

#[tauri::command]
fn emu_run(state: State<'_, EmulatorState>) -> Result<Snapshot, String> {
    Ok(lock_machine(&state)?.run())
}

#[tauri::command]
fn emu_pause(state: State<'_, EmulatorState>) -> Result<Snapshot, String> {
    Ok(lock_machine(&state)?.pause())
}

#[tauri::command]
fn emu_step(state: State<'_, EmulatorState>) -> Result<Snapshot, String> {
    Ok(lock_machine(&state)?.step())
}

#[tauri::command]
fn emu_step_back(state: State<'_, EmulatorState>) -> Result<Snapshot, String> {
    Ok(lock_machine(&state)?.step_back())
}

#[tauri::command]
fn emu_tick(quota: usize, state: State<'_, EmulatorState>) -> Result<Snapshot, String> {
    Ok(lock_machine(&state)?.tick(quota))
}

#[tauri::command]
fn emu_key(code: u8, state: State<'_, EmulatorState>) -> Result<Snapshot, String> {
    Ok(lock_machine(&state)?.key(code))
}

#[tauri::command]
fn emu_clear_screen(state: State<'_, EmulatorState>) -> Result<Snapshot, String> {
    Ok(lock_machine(&state)?.clear_screen())
}

#[tauri::command]
fn emu_set_speed(speed: u32, state: State<'_, EmulatorState>) -> Result<(), String> {
    lock_machine(&state)?.set_speed(speed);
    Ok(())
}

#[tauri::command]
fn emu_memory_read(
    address: usize,
    length: usize,
    state: State<'_, EmulatorState>,
) -> Result<Vec<u8>, String> {
    Ok(lock_machine(&state)?.memory_read(address, length))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(webview::native());

    // Window state reopens every window where, and at the size, the user last
    // left it. It has to be registered here: `setup` runs after the main window
    // already exists.
    #[cfg(desktop)]
    let builder = {
        use tauri_plugin_window_state::StateFlags;
        builder
            .plugin(
                tauri_plugin_window_state::Builder::default()
                    .with_state_flags(StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED)
                    .build(),
            )
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init())
    };

    builder
        // Windows start hidden and their pages show them. Should a page fail to,
        // the window still appears.
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Finished {
                let window = webview.window();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    if !window.is_visible().unwrap_or(true) {
                        let _ = window.show();
                    }
                });
            }
        })
        .manage(EmulatorState::default())
        .manage(files::GrantedPaths::default())
        .invoke_handler(tauri::generate_handler![
            emu_assemble,
            emu_set_program,
            emu_snapshot,
            emu_trace_since,
            emu_run,
            emu_pause,
            emu_step,
            emu_step_back,
            emu_tick,
            emu_key,
            emu_clear_screen,
            emu_set_speed,
            emu_memory_read,
            files::file_open,
            files::recent_files,
            files::folder_open,
            files::folder_scan,
            files::file_read,
            files::file_save,
            files::file_save_as
        ])
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
