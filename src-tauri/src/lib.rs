mod pdf;
mod stroke_data;

use std::sync::Mutex;
use stroke_data::StrokeStore;

#[tauri::command]
fn get_stroke_data(
    app: tauri::AppHandle,
    store: tauri::State<StrokeStore>,
    ch: String,
) -> Result<Option<stroke_data::StrokeDataDto>, String> {
    stroke_data::get_stroke_data(app, store, ch)
}

#[tauri::command]
async fn export_pdf(app: tauri::AppHandle, payload: pdf::Payload) -> Result<Option<String>, String> {
    pdf::export_pdf(app, payload).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(StrokeStore(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![get_stroke_data, export_pdf])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
