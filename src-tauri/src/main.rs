#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod dto;
mod error;
mod events;
mod state;
mod watcher;

use state::{AppConfig, AppState, VaultHandle};
use tauri::Manager;
use tauri_specta::{collect_commands, collect_events, Builder};

fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let builder = specta_builder();

    #[cfg(debug_assertions)]
    builder
        .export(
            specta_typescript::Typescript::default()
                .bigint(specta_typescript::BigIntExportBehavior::Number),
            "../src/bindings.ts",
        )
        .expect("Failed to export typescript bindings");

    // ── resolve vault: env var > config file > none (show picker) ────────────
    let cfg_path = state::config_path();
    let cfg = AppConfig::load(&cfg_path);

    let vault_root = std::env::var("CHRONOS_VAULT")
        .map(std::path::PathBuf::from)
        .ok()
        .or_else(|| cfg.last_vault.clone());

    let initial_handle = vault_root.and_then(|root| {
        tracing::info!(path = %root.display(), "bootstrapping vault from config");
        match VaultHandle::bootstrap(root) {
            Ok(h) => { tracing::info!("vault ready"); Some(h) }
            Err(e) => { tracing::warn!("vault bootstrap failed: {e}"); None }
        }
    });

    if initial_handle.is_none() {
        tracing::info!("no vault configured — waiting for user to open one");
    }

    let app_state = AppState::new(cfg_path, initial_handle);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .invoke_handler(builder.invoke_handler())
        .setup(move |app| {
            builder.mount_events(app);
            // Set the window icon at runtime — Linux dev runs have no installed
            // .desktop file, so the WM shows a generic icon otherwise. Embedded
            // via include_bytes! so it works in dev without path/cwd assumptions.
            if let Some(win) = app.get_webview_window("main")
                && let Ok(icon) =
                    tauri::image::Image::from_bytes(include_bytes!("../icons/128x128.png"))
            {
                let _ = win.set_icon(icon);
            }
            app.state::<AppState>().arm_watcher(app.handle());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error running tauri");
}

pub fn specta_builder() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new()
        .commands(collect_commands![
            commands::get_vault_info,
            commands::open_vault,
            commands::list_nodes,
            commands::get_node,
            commands::list_problems,
            commands::reindex,
            commands::query_timeline,
            commands::local_graph,
            commands::top_connected,
            commands::full_graph,
            commands::upsert_node,
            commands::delete_node,
            commands::rename_node,
            commands::attach_file,
            commands::search,
            commands::relations_for_pair,
            commands::add_link,
            commands::lens_list,
            commands::lens_save,
            commands::lens_delete,
        ])
        .events(collect_events![
            events::VaultChanged,
            events::ProblemsUpdated,
        ])
}

#[test]
fn export_bindings() {
    specta_builder()
        .export(
            specta_typescript::Typescript::default()
                .bigint(specta_typescript::BigIntExportBehavior::Number),
            "../src/bindings.ts",
        )
        .expect("failed to export bindings.ts");
}
