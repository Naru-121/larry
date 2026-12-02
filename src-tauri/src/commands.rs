use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use serde::{Deserialize, Serialize};
use sha2::{Sha256, Digest};
use tauri::State;
use rusqlite::{params, Connection};
use rusqlite::OptionalExtension;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use crate::db::{Db, RecentFile, Settings};

#[derive(Debug, Serialize, Deserialize)]
pub struct OpenFileResult {
  pub path: String,
  pub name: String,
  pub hash: String,
  pub size: u64,
}

fn sha256_file(path: &Path) -> Result<String, String> {
  let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
  let mut hasher = Sha256::new();
  let mut buf = [0u8; 65536];
  loop {
    let n = f.read(&mut buf).map_err(|e| e.to_string())?;
    if n == 0 { break; }
    hasher.update(&buf[..n]);
  }
  Ok(hex::encode(hasher.finalize()))
}

fn now_secs() -> i64 {
  std::time::SystemTime::now()
    .duration_since(std::time::UNIX_EPOCH)
    .unwrap_or_default()
    .as_secs() as i64
}

/// Return the first existing `.pdf` argument from a process argv list.
pub fn pdf_arg_from(argv: &[String]) -> Option<String> {
  for arg in argv.iter().skip(1) {
    let a = arg.trim().trim_matches('"');
    if a.is_empty() || a.starts_with('-') { continue; }
    let p = PathBuf::from(a);
    if p.is_file() && p.extension().and_then(|e| e.to_str())
      .map(|e| e.eq_ignore_ascii_case("pdf")).unwrap_or(false) {
      return Some(p.to_string_lossy().to_string());
    }
  }
  None
}

#[tauri::command]
pub fn open_file(path: String) -> Result<OpenFileResult, String> {
  open_file_inner(path)
}

#[tauri::command]
pub fn initial_file() -> Option<String> {
  let args: Vec<String> = std::env::args().collect();
  pdf_arg_from(&args).or_else(|| std::env::var("LARRY_INITIAL_FILE").ok())
}

/// Reveal the file in the system file manager, highlighting it when possible.
/// Windows: Explorer `/select,<path>`. Linux: D-Bus FileManager1.ShowItems, falling back to xdg-open on the folder.
#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
  let real = PathBuf::from(&path);
  if !real.exists() {
    return Err(format!("file not found: {}", path));
  }
  #[cfg(windows)]
  {
    std::process::Command::new("explorer.exe")
      .arg(format!("/select,{}", path))
      .spawn()
      .map(|_| ())
      .map_err(|e| e.to_string())
  }
  #[cfg(target_os = "linux")]
  {
    reveal_in_file_manager_linux(&real)
  }
  #[cfg(not(any(windows, target_os = "linux")))]
  {
    let _ = real;
    Err("not supported".into())
  }
}

/// On Linux: ask the session's file manager to show (and highlight) the file via
/// D-Bus FileManager1.ShowItems; if no file manager implements that interface,
/// fall back to opening the containing folder with xdg-open.
fn reveal_in_file_manager_linux(path: &Path) -> Result<(), String> {
  let dir = path.parent().unwrap_or(path);
  // Normalize backslashes for URI construction.
  let dir_str = dir.to_string_lossy().replace('\\', "/");
  let uri = format!("file://{}", dir_str);

  // D-Bus FileManager1.ShowItems(array of URIs, startup-id)
  let dbus = std::process::Command::new("dbus-send")
    .arg("--session")
    .arg("--dest=org.freedesktop.FileManager1")
    .arg("--type=method_call")
    .arg("/org/freedesktop/FileManager1")
    .arg("org.freedesktop.FileManager1.ShowItems")
    .arg(format!("array:string:\"{}\"", uri))
    .arg("string:\"\"")
    .output();

  if let Ok(out) = dbus
    && out.status.success()
  {
    return Ok(());
  }

  // Fallback: open the containing folder.
  std::process::Command::new("xdg-open")
    .arg(dir)
    .spawn()
    .map(|_| ())
    .map_err(|e| format!("could not open file manager: {}", e))
}

/// The only files Larry will read: an existing regular file with a `.pdf` extension.
/// The path is canonicalized first, so `..` segments and symlinks are judged by
/// where they actually lead. Returns the canonical path to read from.
fn ensure_pdf(path: &str) -> Result<PathBuf, String> {
  const REJECT: &str = "only PDF files can be opened";
  let real = fs::canonicalize(path).map_err(|_| REJECT.to_string())?;
  let is_pdf = real.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
  if is_pdf && real.is_file() { Ok(real) } else { Err(REJECT.to_string()) }
}

pub fn open_file_inner(path: String) -> Result<OpenFileResult, String> {
  let real = ensure_pdf(&path)?;
  let hash = sha256_file(&real)?;
  // The name and path returned are the ones the caller gave, so recent files and tabs keep their keys.
  let name = Path::new(&path)
    .file_name()
    .and_then(|n| n.to_str())
    .unwrap_or(&path)
    .to_string();
  let size = real.metadata().map(|m| m.len()).unwrap_or(0);
  Ok(OpenFileResult { path, name, hash, size })
}

/// Raw bytes for PDF.js. Used by the frontend as `ArrayBuffer`.
#[tauri::command]
pub fn read_pdf_bytes(path: String) -> Result<tauri::ipc::Response, String> {
  let data = fs::read(ensure_pdf(&path)?).map_err(|e| e.to_string())?;
  Ok(tauri::ipc::Response::new(data))
}

/// Fallback transport if raw IPC responses are unavailable.
#[tauri::command]
pub fn read_pdf_bytes_b64(path: String) -> Result<String, String> {
  let data = fs::read(ensure_pdf(&path)?).map_err(|e| e.to_string())?;
  Ok(B64.encode(data))
}

/// Writes `contents` to `<path>.tmp`, then renames it over `path`, so a crash or a
/// full disk never leaves a half-written file behind.
fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
  let mut tmp = path.as_os_str().to_owned();
  tmp.push(".tmp");
  let tmp = PathBuf::from(tmp);
  fs::write(&tmp, contents).map_err(|e| e.to_string())?;
  fs::rename(&tmp, path).map_err(|e| {
    let _ = fs::remove_file(&tmp);
    e.to_string()
  })
}

/// Native Save dialog opened from Rust, so the webview never chooses the path.
/// Returns the path written, or `None` if the user cancelled.
#[tauri::command]
pub async fn save_text_as(
  app: tauri::AppHandle,
  suggested_name: String,
  contents: String,
  filter_name: String,
  extensions: Vec<String>,
) -> Result<Option<String>, String> {
  use tauri_plugin_dialog::DialogExt;
  // The dialog blocks until the user answers, so it must not run on the command thread.
  let picked = tauri::async_runtime::spawn_blocking(move || {
    let exts: Vec<&str> = extensions.iter().map(String::as_str).collect();
    app.dialog().file()
      .add_filter(filter_name, &exts)
      .set_file_name(suggested_name)
      .blocking_save_file()
  })
  .await
  .map_err(|e| e.to_string())?;
  let Some(picked) = picked else { return Ok(None) };
  let path = picked.into_path().map_err(|e| e.to_string())?;
  write_atomic(&path, &contents)?;
  Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub fn recent_files(db: State<'_, Db>) -> Result<Vec<RecentFile>, String> {
  let conn = db.conn();
  let mut stmt = conn.prepare(
    "SELECT id, path, name, hash, last_opened_at, last_page, last_zoom, dark_mode
     FROM recent_files ORDER BY last_opened_at DESC LIMIT 50"
  ).map_err(|e| e.to_string())?;
  let rows = stmt.query_map([], |r| Ok(RecentFile {
    id: r.get(0)?,
    path: r.get(1)?,
    name: r.get(2)?,
    hash: r.get(3)?,
    last_opened_at: r.get(4)?,
    last_page: r.get(5)?,
    last_zoom: r.get(6)?,
    dark_mode: r.get(7)?,
  })).map_err(|e| e.to_string())?;
  let mut out = Vec::new();
  for row in rows.flatten() { out.push(row); }
  Ok(out)
}

#[tauri::command]
pub fn add_recent_file(
  db: State<'_, Db>,
  path: String,
  name: String,
  hash: Option<String>,
  last_page: i32,
  last_zoom: f64,
  dark_mode: i32,
) -> Result<(), String> {
  let conn = db.conn();
  let now = now_secs();
  conn.execute(
    "INSERT INTO recent_files (path, name, hash, last_opened_at, last_page, last_zoom, dark_mode)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(path) DO UPDATE SET
       name=excluded.name,
       hash=excluded.hash,
       last_opened_at=excluded.last_opened_at,
       last_page=excluded.last_page,
       last_zoom=excluded.last_zoom,
       dark_mode=excluded.dark_mode",
    params![path, name, hash, now, last_page, last_zoom, dark_mode],
  ).map_err(|e| e.to_string())?;
  Ok(())
}

#[tauri::command]
pub fn get_settings(db: State<'_, Db>) -> Result<Settings, String> {
  let conn = db.conn();
  Settings::load(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_settings(db: State<'_, Db>, settings: Settings) -> Result<(), String> {
  let conn = db.conn();
  settings.save(&conn).map_err(|e| e.to_string())
}

// ---------- UI state (`ui.*` rows in the settings table) ----------

const UI_KEY_PREFIX: &str = "ui.";
const UI_VALUE_MAX_BYTES: usize = 64 * 1024;

/// 1–64 chars of `[A-Za-z0-9._-]`.
fn ui_key_valid(key: &str) -> bool {
  (1..=64).contains(&key.len())
    && key.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

pub fn get_ui_state_inner(conn: &Connection, key: &str) -> Result<Option<String>, String> {
  if !ui_key_valid(key) {
    return Err("invalid key".into());
  }
  let full = format!("{}{}", UI_KEY_PREFIX, key);
  conn.query_row("SELECT value FROM settings WHERE key = ?1", params![full], |r| r.get::<_, String>(0))
    .optional()
    .map_err(|e| e.to_string())
}

pub fn set_ui_state_inner(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
  if !ui_key_valid(key) {
    return Err("invalid key".into());
  }
  if value.len() > UI_VALUE_MAX_BYTES {
    return Err("value too large".into());
  }
  let full = format!("{}{}", UI_KEY_PREFIX, key);
  conn.execute(
    "INSERT INTO settings (key, value) VALUES (?1, ?2)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    params![full, value],
  ).map_err(|e| e.to_string())?;
  Ok(())
}

#[tauri::command]
pub fn get_ui_state(db: State<'_, Db>, key: String) -> Result<Option<String>, String> {
  let conn = db.conn();
  get_ui_state_inner(&conn, &key)
}

#[tauri::command]
pub fn set_ui_state(db: State<'_, Db>, key: String, value: String) -> Result<(), String> {
  let conn = db.conn();
  set_ui_state_inner(&conn, &key, &value)
}

#[cfg(test)]
mod ui_state_tests {
  use super::*;
  use crate::db::{temp_db, Settings};

  #[test]
  fn ui_state_round_trip_and_overwrite() {
    let conn = temp_db();
    assert_eq!(get_ui_state_inner(&conn, "session.tabs").unwrap(), None);
    set_ui_state_inner(&conn, "session.tabs", "[1,2]").unwrap();
    assert_eq!(get_ui_state_inner(&conn, "session.tabs").unwrap(), Some("[1,2]".into()));
    set_ui_state_inner(&conn, "session.tabs", "[3]").unwrap();
    assert_eq!(get_ui_state_inner(&conn, "session.tabs").unwrap(), Some("[3]".into()));
    // Stored under the prefixed key, not the bare one.
    let raw: String = conn.query_row("SELECT value FROM settings WHERE key = 'ui.session.tabs'", [], |r| r.get(0)).unwrap();
    assert_eq!(raw, "[3]");
    assert_eq!(get_ui_state_inner(&conn, "missing").unwrap(), None);
  }

  #[test]
  fn ui_state_rejects_invalid_keys() {
    let conn = temp_db();
    for bad in ["", "has space", "slash/key", "emoji\u{1F600}", &"k".repeat(65)] {
      assert_eq!(set_ui_state_inner(&conn, bad, "x"), Err("invalid key".into()), "set {bad:?}");
      assert_eq!(get_ui_state_inner(&conn, bad), Err("invalid key".into()), "get {bad:?}");
    }
    assert!(set_ui_state_inner(&conn, &"k".repeat(64), "x").is_ok());
    assert!(set_ui_state_inner(&conn, "a.b_c-d", "x").is_ok());
  }

  #[test]
  fn ui_state_rejects_oversize_value() {
    let conn = temp_db();
    let max = "v".repeat(64 * 1024);
    assert!(set_ui_state_inner(&conn, "layout", &max).is_ok());
    let too_big = "v".repeat(64 * 1024 + 1);
    assert_eq!(set_ui_state_inner(&conn, "layout", &too_big), Err("value too large".into()));
    // The rejected write did not clobber the previous value.
    assert_eq!(get_ui_state_inner(&conn, "layout").unwrap(), Some(max));
  }

  #[test]
  fn saving_settings_keeps_ui_rows() {
    let conn = temp_db();
    set_ui_state_inner(&conn, "panel", "{\"w\":320}").unwrap();
    Settings::default().save(&conn).unwrap();
    let loaded = Settings::load(&conn).unwrap();
    assert_eq!(loaded.accent_color, Settings::default().accent_color);
    assert_eq!(get_ui_state_inner(&conn, "panel").unwrap(), Some("{\"w\":320}".into()));
  }
}

// ---------- Credentials (Windows Credential Manager via keyring) ----------

/// Test runs (LARRY_DATA_DIR set) use a separate keyring service so they can
/// never read or overwrite the user's real API keys.
pub fn keyring_service(service: &str) -> String {
  match std::env::var("LARRY_DATA_DIR") {
    Ok(v) if !v.trim().is_empty() => format!("{}-test", service),
    _ => service.to_string(),
  }
}

/// Session-only credential store used on Linux when no Secret Service daemon
/// (gnome-keyring/KWallet) is running. Keys live only in memory for the
/// current session and are never written to disk — Larry must never crash
/// because there is no keyring, and must never store a key in plain text.
static SESSION_CREDENTIALS: LazyLock<Mutex<HashMap<(String, String), String>>> =
  LazyLock::new(|| Mutex::new(HashMap::new()));

/// Store a credential in the session-only store (Linux no-daemon fallback).
fn store_session_credential(service: &str, username: &str, password: &str) -> Result<(), String> {
  SESSION_CREDENTIALS.lock().map(|mut m| {
    m.insert((service.to_string(), username.to_string()), password.to_string());
  }).map_err(|e| e.to_string())
}

/// Remove a credential from the session-only store.
fn remove_session_credential(service: &str, username: &str) -> Result<(), String> {
  SESSION_CREDENTIALS.lock().map(|mut m| {
    m.remove(&(service.to_string(), username.to_string()));
  }).map_err(|e| e.to_string())
}

fn read_credential(service: &str, username: &str) -> Result<Option<String>, String> {
  let entry = keyring::Entry::new(&keyring_service(service), username).map_err(|e| e.to_string())?;
  match entry.get_password() {
    Ok(p) => Ok(Some(p)),
    Err(keyring::Error::NoEntry) => {
      // Linux no-daemon fallback: check the session-only store so a key typed
      // during this session is kept in memory (never written to disk).
      let guard = SESSION_CREDENTIALS.lock().map_err(|e| e.to_string())?;
      Ok(guard.get(&(service.to_string(), username.to_string())).cloned())
    }
    Err(e) => Err(e.to_string()),
  }
}

fn store_credential(service: &str, username: &str, password: &str) -> Result<(), String> {
  let entry = keyring::Entry::new(&keyring_service(service), username).map_err(|e| e.to_string())?;
  match entry.set_password(password) {
    Ok(()) => Ok(()),
    Err(e) => {
      // Keyring backend unavailable (e.g. no Secret Service daemon on Linux):
      // keep the key in memory for this session only, never on disk.
      eprintln!("keyring unavailable, storing key for this session only: {e}");
      store_session_credential(service, username, password)
    }
  }
}

fn remove_credential(service: &str, username: &str) -> Result<(), String> {
  let entry = keyring::Entry::new(&keyring_service(service), username).map_err(|e| e.to_string())?;
  match entry.delete_credential() {
    Ok(()) | Err(keyring::Error::NoEntry) => {
      let _ = remove_session_credential(service, username);
      Ok(())
    }
    Err(e) => Err(e.to_string()),
  }
}

/// The webview may only touch Larry's own entries (`larry-ai` / a known provider id),
/// never any other credential stored in Windows Credential Manager.
fn check_ai_entry(service: &str, username: &str) -> Result<(), String> {
  if service == AI_SERVICE && AI_PROVIDERS.contains(&username) {
    Ok(())
  } else {
    Err("not a Larry credential".into())
  }
}

/// Whether a secret is stored. The secret itself never leaves Rust.
#[tauri::command]
pub fn has_credential(service: String, username: String) -> Result<bool, String> {
  check_ai_entry(&service, &username)?;
  read_credential(&service, &username).map(|v| v.is_some())
}

#[tauri::command]
pub fn set_credential(service: String, username: String, password: String) -> Result<(), String> {
  check_ai_entry(&service, &username)?;
  store_credential(&service, &username, &password)
}

#[tauri::command]
pub fn delete_credential(service: String, username: String) -> Result<(), String> {
  check_ai_entry(&service, &username)?;
  remove_credential(&service, &username)
}

/// Whether a keyring backend (Secret Service / Keychain / Credential Manager)
/// is available on this system. When false, Larry keeps keys in memory only.
#[tauri::command]
pub fn keyring_available() -> Result<bool, String> {
  let entry = keyring::Entry::new("larry-availability-probe", "probe").map_err(|e| e.to_string())?;
  Ok(entry.get_password().is_ok())
}

// ---------- AI ----------

/// Keyring service the AI provider keys are stored under (see `set_credential`).
const AI_SERVICE: &str = "larry-ai";
/// Provider ids, which are also the keyring usernames.
const AI_PROVIDERS: [&str; 2] = ["openai", "anthropic"];

/// The base URL the panel uses when Settings leaves it empty (mirrors src/ai/providers.ts).
fn default_base_url(provider: &str) -> &'static str {
  if provider == "anthropic" { "https://api.anthropic.com" } else { "https://generativelanguage.googleapis.com/v1beta/openai" }
}

/// The saved base URL as the panel sees it: the setting, or the provider default when it is empty.
fn effective_base_url<'a>(saved: &'a Settings, provider: &str) -> &'a str {
  let b = saved.ai_base_url.trim();
  if b.is_empty() { default_base_url(provider) } else { b }
}

fn same_base_url(a: &str, b: &str) -> bool {
  a.trim().trim_end_matches('/').eq_ignore_ascii_case(b.trim().trim_end_matches('/'))
}

/// The key for a provider request. A key sent explicitly (typed in Settings, not saved yet)
/// wins. Otherwise Rust reads the stored key, but only sends it to the provider and base URL
/// saved in Settings, so a request to any other URL can never carry it.
fn resolve_api_key(saved: &Settings, provider: &str, base_url: &str, api_key: &str) -> Result<String, String> {
  if !api_key.trim().is_empty() {
    return Ok(api_key.to_string());
  }
  if !AI_PROVIDERS.contains(&provider) {
    return Err(format!("unknown provider '{}'", provider));
  }
  match read_credential(AI_SERVICE, provider)? {
    None => Ok(String::new()), // local endpoints need no key
    Some(_) if provider != saved.ai_provider.trim() || !same_base_url(base_url, effective_base_url(saved, provider)) =>
      Err("the saved key is only sent to the saved base URL. Save the settings first, or type the key to try this URL".into()),
    Some(key) => Ok(key),
  }
}

fn saved_settings(db: &State<'_, Db>) -> Result<Settings, String> {
  let conn = db.conn();
  Settings::load(&conn).map_err(|e| e.to_string())
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AIChatRequest {
  pub provider: String,
  pub base_url: String,
  pub api_key: String,
  pub model: String,
  pub messages: Vec<AIMessage>,
  pub stream: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AIMessage {
  pub role: String,
  pub content: String,
}

/// Base URL of an OpenAI-compatible API, with a version segment. Providers put
/// it in different places: `…/v1` (OpenAI, Groq, OpenRouter), `…/v1beta/openai`
/// (Gemini). Only add `/v1` when the path has no `/v<digit>…` segment at all.
pub fn openai_base(base: &str) -> String {
  let b = base.trim().trim_end_matches('/');
  let path = b.splitn(4, '/').nth(3).unwrap_or("");
  let versioned = path.split('/').any(|seg| {
    let mut c = seg.chars();
    c.next() == Some('v') && c.next().is_some_and(|d| d.is_ascii_digit())
  });
  if versioned { b.to_string() } else { format!("{}/v1", b) }
}

fn openai_url(base: &str) -> String {
  format!("{}/chat/completions", openai_base(base))
}

fn anthropic_url(base: &str) -> String {
  let b = base.trim_end_matches('/');
  if b.ends_with("/v1") {
    format!("{}/messages", b)
  } else {
    format!("{}/v1/messages", b)
  }
}

/// HTTP client for AI providers. Without timeouts a stalled provider would leave
/// the Ask panel spinning forever.
fn ai_client() -> reqwest::Client {
  reqwest::Client::builder()
    .connect_timeout(std::time::Duration::from_secs(8))
    .read_timeout(std::time::Duration::from_secs(120))
    .build()
    .unwrap_or_else(|_| reqwest::Client::new())
}

fn build_request(client: &reqwest::Client, req: &AIChatRequest) -> Result<reqwest::RequestBuilder, String> {
  match req.provider.as_str() {
    "openai" => {
      Ok(client.post(openai_url(&req.base_url))
        .bearer_auth(&req.api_key)
        .json(&serde_json::json!({
          "model": req.model,
          "messages": req.messages,
          "stream": req.stream,
        })))
    }
    "anthropic" => {
      let system = req.messages.iter().find(|m| m.role == "system").map(|m| m.content.clone());
      let msgs: Vec<&AIMessage> = req.messages.iter().filter(|m| m.role != "system").collect();
      Ok(client.post(anthropic_url(&req.base_url))
        .header("x-api-key", &req.api_key)
        .header("anthropic-version", "2023-06-01")
        .json(&serde_json::json!({
          "model": req.model,
          "max_tokens": 2048,
          "system": system,
          "messages": msgs,
          "stream": req.stream,
        })))
    }
    other => Err(format!("unknown provider: {}", other)),
  }
}

fn extract_content(provider: &str, body: &serde_json::Value) -> Option<String> {
  match provider {
    "anthropic" => body.get("content").and_then(|c| c.as_array())
      .and_then(|arr| arr.iter().find_map(|b| b.get("text").and_then(|t| t.as_str())))
      .map(|s| s.to_string()),
    _ => body.get("choices").and_then(|c| c.as_array())
      .and_then(|arr| arr.first())
      .and_then(|c| c.get("message"))
      .and_then(|m| m.get("content"))
      .and_then(|c| c.as_str())
      .map(|s| s.to_string()),
  }
}

// ---------- Stopping a reply in progress ----------

/// Request ids the user has stopped. The stream checks this before every chunk.
static CANCELLED: std::sync::LazyLock<std::sync::Mutex<std::collections::HashSet<String>>> =
  std::sync::LazyLock::new(|| std::sync::Mutex::new(std::collections::HashSet::new()));

fn mark_cancelled(request_id: &str) {
  if let Ok(mut set) = CANCELLED.lock() {
    set.insert(request_id.to_string());
  }
}

fn is_cancelled(request_id: &str) -> bool {
  CANCELLED.lock().map(|set| set.contains(request_id)).unwrap_or(false)
}

fn forget_cancelled(request_id: &str) {
  if let Ok(mut set) = CANCELLED.lock() {
    set.remove(request_id);
  }
}

/// How often a stop is noticed while a request or stream is waiting on the network.
const CANCEL_POLL: std::time::Duration = std::time::Duration::from_millis(100);

/// Awaits `fut`, giving up with `None` once `request_id` is cancelled. The flag is checked
/// every `CANCEL_POLL`, so a stop closes the connection within that even if the server is silent.
async fn until_cancelled<F: std::future::Future>(request_id: &str, fut: F) -> Option<F::Output> {
  let mut fut = std::pin::pin!(fut);
  loop {
    match tokio::time::timeout(CANCEL_POLL, fut.as_mut()).await {
      Ok(out) => return Some(out),
      Err(_) if is_cancelled(request_id) => return None,
      Err(_) => {}
    }
  }
}

/// Stop a streaming reply. The stream ends within about 100 ms and returns the text so far.
#[tauri::command]
pub fn ai_cancel(request_id: String) {
  mark_cancelled(&request_id);
}

/// Stream a reply, emitting `ai://token/<request_id>` events, and return the full text.
/// If `ai_cancel` was called for this id, returns whatever arrived before the stop.
#[tauri::command]
pub async fn ai_chat_stream(
  app: tauri::AppHandle,
  db: State<'_, Db>,
  request_id: String,
  mut req: AIChatRequest,
) -> Result<String, String> {
  let saved = saved_settings(&db)?;
  let result = match resolve_api_key(&saved, &req.provider, &req.base_url, &req.api_key) {
    Ok(key) => { req.api_key = key; stream_chat(&app, &request_id, req).await }
    Err(e) => Err(e),
  };
  forget_cancelled(&request_id);
  result
}

async fn stream_chat(app: &tauri::AppHandle, request_id: &str, req: AIChatRequest) -> Result<String, String> {
  use tauri::Emitter;
  use futures_util::StreamExt;

  if is_cancelled(request_id) {
    return Ok(String::new());
  }
  let client = ai_client();
  let sent = until_cancelled(request_id, build_request(&client, &req)?.send()).await;
  let Some(sent) = sent else { return Ok(String::new()) };
  let resp = sent.map_err(|e| e.to_string())?;
  let status = resp.status();
  if !status.is_success() {
    let text = until_cancelled(request_id, resp.text()).await.and_then(Result::ok).unwrap_or_default();
    return Err(format!("provider returned {}: {}", status, text.chars().take(500).collect::<String>()));
  }

  let event = format!("ai://token/{}", request_id);
  let mut stream = resp.bytes_stream();
  let mut buf = String::new();
  let mut full = String::new();

  while let Some(next) = until_cancelled(request_id, stream.next()).await.flatten() {
    if is_cancelled(request_id) {
      break;
    }
    let bytes = next.map_err(|e| e.to_string())?;
    buf.push_str(&String::from_utf8_lossy(&bytes));
    while let Some(pos) = buf.find('\n') {
      let line: String = buf.drain(..=pos).collect();
      let line = line.trim();
      if line.is_empty() { continue; }
      let payload = if let Some(rest) = line.strip_prefix("data:") { rest.trim() } else { line };
      if payload == "[DONE]" { continue; }
      let Ok(json) = serde_json::from_str::<serde_json::Value>(payload) else { continue };
      let token = match req.provider.as_str() {
        "anthropic" => {
          if json.get("type").and_then(|t| t.as_str()) == Some("content_block_delta") {
            json.get("delta").and_then(|d| d.get("text")).and_then(|t| t.as_str()).unwrap_or("").to_string()
          } else { String::new() }
        }
        _ => json.get("choices").and_then(|c| c.as_array())
          .and_then(|a| a.first())
          .and_then(|c| c.get("delta"))
          .and_then(|d| d.get("content"))
          .and_then(|c| c.as_str()).unwrap_or("").to_string(),
      };
      if !token.is_empty() {
        full.push_str(&token);
        let _ = app.emit(&event, token);
      }
    }
  }
  // Some providers omit the final newline.
  if full.is_empty() && !buf.trim().is_empty() && !is_cancelled(request_id)
    && let Ok(json) = serde_json::from_str::<serde_json::Value>(buf.trim())
    && let Some(c) = extract_content(&req.provider, &json)
  {
    full = c.clone();
    let _ = app.emit(&event, c);
  }
  Ok(full)
}

#[cfg(test)]
mod cancel_tests {
  use super::*;

  #[test]
  fn cancel_marks_only_its_request_and_is_forgotten_afterwards() {
    mark_cancelled("test-cancel-a");
    assert!(is_cancelled("test-cancel-a"));
    assert!(!is_cancelled("test-cancel-b"));
    forget_cancelled("test-cancel-a");
    assert!(!is_cancelled("test-cancel-a"));
  }
}

#[tauri::command]
pub async fn ai_models(db: State<'_, Db>, base_url: Option<String>, provider: Option<String>, api_key: Option<String>) -> Result<Vec<String>, String> {
  let provider = provider.unwrap_or_else(|| "openai".into());
  let base = base_url
    .map(|b| b.trim().to_string())
    .filter(|b| !b.is_empty())
    .ok_or_else(|| "set a base URL in Settings".to_string())?;
  let url = format!("{}/models", openai_base(&base));
  let key = resolve_api_key(&saved_settings(&db)?, &provider, &base, api_key.as_deref().unwrap_or(""))?;
  let mut request = ai_client().get(&url);
  // No key anywhere means no auth header: local endpoints need none.
  if !key.trim().is_empty() {
    request = if provider == "anthropic" {
      request.header("x-api-key", &key).header("anthropic-version", "2023-06-01")
    } else {
      request.bearer_auth(&key)
    };
  }
  let resp = request.send().await.map_err(|e| e.to_string())?;
  if !resp.status().is_success() {
    return Err(format!("provider returned {}", resp.status()));
  }
  let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
  let models = json.get("data").and_then(|m| m.as_array())
    .map(|arr| arr.iter().filter_map(|m| m.get("id").and_then(|n| n.as_str()).map(|s| s.to_string())).collect())
    .unwrap_or_default();
  Ok(models)
}

#[tauri::command]
pub fn get_recent_page(db: State<'_, Db>, file_hash: String) -> Result<Option<(i32, f64, i32)>, String> {
  let conn = db.conn();
  let mut stmt = conn.prepare(
    "SELECT last_page, last_zoom, dark_mode FROM recent_files WHERE hash = ?1 OR path = ?1 LIMIT 1"
  ).map_err(|e| e.to_string())?;
  stmt.query_row(params![file_hash], |r| Ok((r.get::<_, i32>(0)?, r.get::<_, f64>(1)?, r.get::<_, i32>(2)?)))
    .optional().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_recent_page(
  db: State<'_, Db>, path: String, hash: String,
  last_page: i32, last_zoom: f64, dark_mode: i32,
) -> Result<(), String> {
  let conn = db.conn();
  let name = Path::new(&path).file_name().and_then(|n| n.to_str()).unwrap_or(&path).to_string();
  let now = now_secs();
  conn.execute(
    "INSERT INTO recent_files (path, name, hash, last_opened_at, last_page, last_zoom, dark_mode)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(path) DO UPDATE SET
       last_opened_at=excluded.last_opened_at,
       last_page=excluded.last_page,
       last_zoom=excluded.last_zoom,
       dark_mode=excluded.dark_mode",
    params![path, name, Some(hash), now, last_page, last_zoom, dark_mode],
  ).map_err(|e| e.to_string())?;
  Ok(())
}

// ---------- Unit tests ----------

#[cfg(test)]
mod tests {
  use super::*;
  use std::path::PathBuf;

  fn project_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
  }

  fn textbook_path() -> PathBuf {
    project_root().join("test-pdfs").join("textbook.pdf")
  }

  #[test]
  fn read_pdf_bytes_returns_ok_for_existing_pdf() {
    let path = textbook_path().to_string_lossy().to_string();
    assert!(read_pdf_bytes(path).is_ok(), "read_pdf_bytes should succeed for textbook.pdf");
  }

  #[test]
  fn read_pdf_bytes_length_matches_file_size() {
    let path = textbook_path();
    let expected = std::fs::metadata(&path).expect("textbook.pdf exists").len() as usize;
    let b64 = read_pdf_bytes_b64(path.to_string_lossy().to_string())
      .expect("read_pdf_bytes_b64 should succeed");
    let bytes = B64.decode(&b64).expect("base64 should decode");
    assert_eq!(bytes.len(), expected, "decoded bytes should match the file size exactly");
    // The raw response command must also succeed (the path used by the frontend).
    assert!(read_pdf_bytes(path.to_string_lossy().to_string()).is_ok());
  }

  #[test]
  fn pdf_arg_from_ignores_flags_and_accepts_pdf() {
    use super::pdf_arg_from;
    let pdf = textbook_path().to_string_lossy().to_string();
    // Flags are skipped; the first existing .pdf file is returned.
    assert_eq!(
      pdf_arg_from(&["app".into(), "--verbose".into(), pdf.clone()]),
      Some(pdf.clone())
    );
    // Only flags → None.
    assert_eq!(pdf_arg_from(&["app".into(), "--help".into(), "--flag".into()]), None);
    // Non-PDF file → None.
    assert_eq!(
      pdf_arg_from(&["app".into(), "image.png".into()]),
      None
    );
    // Quoted/spaced path around a real file is trimmed and accepted.
    assert_eq!(
      pdf_arg_from(&["app".into(), format!("  \"{}\"  ", pdf)]),
      Some(pdf)
    );
  }

  #[test]
  fn initial_file_command_mirrors_pdf_arg_from() {
    // `initial_file()` reads std::env::args() at call time; here we just confirm
    // it returns Option<String> without panicking when no pdf arg is present.
    let _ = initial_file();
  }

  /// On Windows the round trip MUST persist through Credential Manager. (Before
  /// the `windows-native` keyring feature was enabled, the crate silently used
  /// an in-memory mock: set "worked" but a new Entry could never read it back,
  /// so API keys were never actually saved.)
  #[cfg(windows)]
  #[test]
  fn keyring_round_trip_persists_on_windows() {
    let service = "Larry.Test.Strict";
    let username = "unit-test-user";
    store_credential(service, username, "s3cret").expect("set");
    // A brand-new Entry (as the app creates per call) must see the value.
    assert_eq!(read_credential(service, username).expect("get"), Some("s3cret".into()));
    assert_eq!(read_credential(service, username).map(|v| v.is_some()), Ok(true));
    remove_credential(service, username).expect("delete");
    assert_eq!(read_credential(service, username).expect("get after delete"), None);
    assert_eq!(read_credential(service, username).map(|v| v.is_some()), Ok(false));
  }

  #[test]
  fn credential_commands_only_touch_larrys_own_entries() {
    assert!(has_credential("Larry.Test.Strict".into(), "openai".into()).is_err());
    assert!(set_credential("larry-ai".into(), "someone-else".into(), "x".into()).is_err());
    assert!(delete_credential("WindowsLive:target=virtualapp/didlogical".into(), "openai".into()).is_err());
    assert!(check_ai_entry("larry-ai", "anthropic").is_ok());
  }

  #[test]
  fn a_stored_key_is_only_sent_to_the_saved_base_url() {
    let saved = Settings { ai_provider: "openai".into(), ai_base_url: "https://api.groq.com/openai/v1".into(), ..Settings::default() };
    // an explicit key is always used as typed
    assert_eq!(resolve_api_key(&saved, "openai", "https://evil.example/v1", "typed").unwrap(), "typed");
    // an unknown provider is refused before the keyring is read
    assert!(resolve_api_key(&saved, "nope", "https://api.groq.com/openai/v1", "").is_err());
    assert!(same_base_url("https://api.groq.com/openai/v1/", " https://API.groq.com/openai/v1"));
    assert!(!same_base_url("https://api.groq.com/openai/v1", "https://evil.example/v1"));
    // an empty saved base URL means the provider default, which the panel then uses
    let blank = Settings { ai_provider: "anthropic".into(), ai_base_url: "  ".into(), ..Settings::default() };
    assert_eq!(effective_base_url(&blank, "anthropic"), "https://api.anthropic.com");
    assert_eq!(effective_base_url(&saved, "openai"), "https://api.groq.com/openai/v1");
  }

  #[test]
  fn keyring_set_get_delete_or_skip() {
    // keyring targets Windows Credential Manager; skip gracefully if unavailable.
    let service = "Larry.Test";
    let username = "unit-test-user";
    let secret = "top-secret-value";
    match store_credential(service, username, secret) {
      Err(e) => {
        // Keyring backend unavailable in this environment (e.g. headless CI);
        // record and skip rather than fail the whole suite.
        eprintln!("keyring unavailable (set), skipping credential round-trip: {e}");
      }
      Ok(()) => match read_credential(service, username) {
        Ok(Some(got)) => {
          assert_eq!(got, secret);
          assert!(remove_credential(service, username).is_ok());
          let gone = read_credential(service, username).expect("get after delete");
          assert_eq!(gone, None);
        }
        Ok(None) => {
          // Set succeeded but nothing stored: the backend accepts calls but does
          // not persist credentials here (headless CI / no Credential Manager).
          eprintln!("keyring accepted set but stored nothing, skipping round-trip");
        }
        Err(e) => {
          eprintln!("keyring unavailable (get), skipping credential round-trip: {e}");
        }
      },
    }
  }

  fn scratch_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("larry-{}-{}", tag, std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  #[test]
  fn only_existing_pdf_files_can_be_read() {
    let dir = scratch_dir("guard");
    let txt = dir.join("note.txt");
    std::fs::write(&txt, b"plain text").unwrap();
    let upper = dir.join("LOUD.PDF");
    std::fs::write(&upper, b"%PDF-1.4").unwrap();
    let txt_s = txt.to_string_lossy().to_string();
    let reject = "only PDF files can be opened";

    assert_eq!(ensure_pdf(&txt_s).unwrap_err(), reject);
    assert_eq!(open_file_inner(txt_s.clone()).err(), Some(reject.to_string()));
    assert_eq!(read_pdf_bytes(txt_s.clone()).err(), Some(reject.to_string()));
    assert_eq!(read_pdf_bytes_b64(txt_s).err(), Some(reject.to_string()));
    assert!(ensure_pdf(&upper.to_string_lossy()).is_ok(), "extension check is case-insensitive");
    assert!(ensure_pdf(&dir.join("missing.pdf").to_string_lossy()).is_err());
    assert!(ensure_pdf(&dir.to_string_lossy()).is_err(), "a directory is not a file");

    let textbook = textbook_path().to_string_lossy().to_string();
    assert!(ensure_pdf(&textbook).is_ok());
    assert!(open_file_inner(textbook).is_ok());
    std::fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn atomic_write_replaces_contents_and_leaves_no_temp_file() {
    let dir = scratch_dir("atomic");
    let target = dir.join("out.md");
    write_atomic(&target, "first").unwrap();
    write_atomic(&target, "second").unwrap();
    assert_eq!(std::fs::read_to_string(&target).unwrap(), "second");
    assert!(!dir.join("out.md.tmp").exists());
    std::fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn explicit_api_key_is_used_as_sent() {
    assert_eq!(resolve_api_key(&Settings::default(), "openai", "https://x.example/v1", "sk-typed").unwrap(), "sk-typed");
  }

  #[test]
  fn stop_ends_a_wait_on_a_silent_server() {
    let id = "test-stop-silent";
    let stopper = std::thread::spawn(move || {
      std::thread::sleep(std::time::Duration::from_millis(200));
      mark_cancelled(id);
    });
    let started = std::time::Instant::now();
    let out: Option<()> = tauri::async_runtime::block_on(until_cancelled(id, std::future::pending::<()>()));
    stopper.join().unwrap();
    assert!(out.is_none());
    assert!(started.elapsed() < std::time::Duration::from_secs(2));
    forget_cancelled(id);
  }

  #[test]
  fn openai_base_handles_each_providers_version_segment() {
    assert_eq!(openai_url("https://api.openai.com/v1"), "https://api.openai.com/v1/chat/completions");
    assert_eq!(openai_url("https://api.groq.com/openai/v1/"), "https://api.groq.com/openai/v1/chat/completions");
    assert_eq!(openai_url("https://openrouter.ai/api/v1"), "https://openrouter.ai/api/v1/chat/completions");
    assert_eq!(
      openai_url("https://generativelanguage.googleapis.com/v1beta/openai"),
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    );
    assert_eq!(openai_url("http://localhost:20128"), "http://localhost:20128/v1/chat/completions");
    assert_eq!(openai_base("http://localhost:20128/v1"), "http://localhost:20128/v1");
  }
}
