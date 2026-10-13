//! 汉字笔顺数据加载（内置 hanzi-writer-data / Make Me a Hanzi 数据源，离线可用）

use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

pub struct StrokeStore(pub Mutex<Option<Value>>);

const RESOURCE_FILE: &str = "resources/hanzi-data.json";

#[derive(Serialize)]
pub struct StrokeDataDto {
    pub strokes: Vec<String>,
    pub medians: Vec<Vec<(f64, f64)>>,
    /// 逐笔名称（内置数据源标注）
    pub names: Vec<String>,
}

/// 解析资源文件候选路径：
/// 1. Tauri 资源目录（打包后）
/// 2. src-tauri/resources（`tauri dev` 开发环境）
/// 3. 可执行文件同级 resources
fn resolve_resource(app: &tauri::AppHandle) -> Option<PathBuf> {
    if let Ok(p) = app.path().resolve(RESOURCE_FILE, tauri::path::BaseDirectory::Resource) {
        if p.exists() {
            return Some(p);
        }
    }
    if let Ok(manifest) = std::env::var("CARGO_MANIFEST_DIR") {
        let p = PathBuf::from(manifest).join(RESOURCE_FILE);
        if p.exists() {
            return Some(p);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let p = dir.join(RESOURCE_FILE);
            if p.exists() {
                return Some(p);
            }
        }
    }
    None
}

fn ensure_loaded(app: &tauri::AppHandle, store: &StrokeStore) -> Result<(), String> {
    let mut slot = store.0.lock().map_err(|e| e.to_string())?;
    if slot.is_some() {
        return Ok(());
    }
    let path = resolve_resource(app)
        .ok_or_else(|| "未找到内置笔顺数据 resources/hanzi-data.json".to_string())?;
    let text = std::fs::read_to_string(&path)
        .map_err(|e| format!("读取笔顺数据失败（{}）：{e}", path.display()))?;
    let value: Value =
        serde_json::from_str(&text).map_err(|e| format!("解析笔顺数据失败：{e}"))?;
    *slot = Some(value);
    Ok(())
}

/// 查询单个汉字的笔顺数据；无数据返回 Ok(None)
pub fn get_stroke_data(
    app: tauri::AppHandle,
    store: tauri::State<StrokeStore>,
    ch: String,
) -> Result<Option<StrokeDataDto>, String> {
    ensure_loaded(&app, &store)?;
    let slot = store.0.lock().map_err(|e| e.to_string())?;
    let data = slot.as_ref().expect("stroke data loaded");
    let Some(entry) = data.get(&ch) else {
        return Ok(None);
    };
    let strokes: Vec<String> = entry
        .get("s")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).map(String::from).collect())
        .unwrap_or_default();
    let medians: Vec<Vec<(f64, f64)>> = entry
        .get("m")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .map(|stroke| {
                    stroke
                        .as_array()
                        .map(|pts| {
                            pts.iter()
                                .filter_map(|p| {
                                    let arr = p.as_array()?;
                                    Some((arr.first()?.as_f64()?, arr.get(1)?.as_f64()?))
                                })
                                .collect()
                        })
                        .unwrap_or_default()
                })
                .collect()
        })
        .unwrap_or_default();
    if strokes.is_empty() {
        return Ok(None);
    }
    let names: Vec<String> = entry
        .get("n")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).map(String::from).collect())
        .unwrap_or_default();
    Ok(Some(StrokeDataDto { strokes, medians, names }))
}
