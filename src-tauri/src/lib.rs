mod db;
mod commands;

use db::Db;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let db = match Db::open() {
    Ok(d) => d,
    Err(e) => {
      eprintln!("failed to open database: {}", e);
      std::process::exit(1);
    }
  };

  let mut builder = tauri::Builder::default();

  // Single-instance must be the first plugin registered on Windows.
  #[cfg(desktop)]
  {
    builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
      if let Some(path) = commands::pdf_arg_from(&argv) {
        use tauri::Emitter;
        let _ = app.emit("open-file", path);
      }
      if let Some(win) = tauri::Manager::get_webview_window(app, "main") {
        let _ = win.set_focus();
      }
    }));
  }

  builder
    .plugin(tauri_plugin_log::Builder::default().build())
    .plugin(tauri_plugin_dialog::init())
    .manage(db)
    .invoke_handler(tauri::generate_handler![
      commands::open_file,
      commands::save_file,
      commands::read_text_file,
      commands::hash_file,
      commands::read_pdf_bytes,
      commands::read_pdf_bytes_b64,
      commands::recent_files,
      commands::add_recent_file,
      commands::get_settings,
      commands::set_settings,
      commands::get_ui_state,
      commands::set_ui_state,
      commands::get_credential,
      commands::set_credential,
      commands::delete_credential,
      commands::ai_chat,
      commands::ai_chat_stream,
      commands::ai_models,
      commands::get_recent_page,
      commands::set_recent_page,
      commands::initial_file,
      commands::reveal_in_explorer,
    ])
    .setup(|app| {
      let _ = app;
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
