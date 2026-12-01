// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::env;

fn main() {
  let args: Vec<String> = env::args().collect();
  // If a PDF path is passed on the command line, set it as the initial file via env var
  // read by the frontend through a setup command.
  if args.len() > 1 {
    unsafe { std::env::set_var("LARRY_INITIAL_FILE", &args[1]) };
  }
  larry_lib::run();
}
