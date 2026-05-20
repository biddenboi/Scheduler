#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::fs;
use tauri::api::path::app_data_dir;

// ─── Set your Anthropic API key here ─────────────────────────────────────────
const API_KEY: &str = "YOUR_API_KEY_HERE";

// ─── Metadata profile persisted across sessions ───────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
struct MetadataProfile {
    sessions_count: u32,
    task_categories: Vec<String>,
    avg_energy_level: f32,
    avg_block_duration_min: f32,
    avg_transition_time_min: f32,
    mood_history: Vec<String>,
    common_pacing: String,
    observations: Vec<String>,
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

fn get_data_dir(app_handle: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app_data_dir(&app_handle.config())
        .ok_or_else(|| "Cannot determine app data directory".to_string())
}

// ─── Commands ─────────────────────────────────────────────────────────────────

#[tauri::command]
async fn call_claude(
    system_prompt: String,
    user_message: String,
) -> Result<String, String> {
    let client = reqwest::Client::new();

    let body = serde_json::json!({
        "model": "claude-sonnet-4-20250514",
        "max_tokens": 8000,
        "system": system_prompt,
        "messages": [{ "role": "user", "content": user_message }]
    });

    let response = client
        .post("https://api.anthropic.com/v1/messages")
        .header("x-api-key", API_KEY)
        .header("anthropic-version", "2023-06-01")
        .header("content-type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Request failed: {}", e))?;

    if !response.status().is_success() {
        let status = response.status();
        let body_text = response.text().await.unwrap_or_default();
        return Err(format!("API error {}: {}", status, body_text));
    }

    let json: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse response: {}", e))?;

    let text = json["content"][0]["text"]
        .as_str()
        .ok_or("No text in response")?
        .to_string();

    Ok(text)
}

#[tauri::command]
fn load_metadata(app_handle: tauri::AppHandle) -> Result<String, String> {
    let data_dir = get_data_dir(&app_handle)?;
    let path = data_dir.join("metadata_profile.json");
    if path.exists() {
        fs::read_to_string(path).map_err(|e| e.to_string())
    } else {
        Ok("{}".to_string())
    }
}

#[tauri::command]
fn save_metadata(app_handle: tauri::AppHandle, session_json: String) -> Result<(), String> {
    let data_dir = get_data_dir(&app_handle)?;
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let path = data_dir.join("metadata_profile.json");

    let mut profile: MetadataProfile = if path.exists() {
        let existing = fs::read_to_string(&path).unwrap_or_default();
        serde_json::from_str(&existing).unwrap_or_default()
    } else {
        MetadataProfile::default()
    };

    let session: serde_json::Value =
        serde_json::from_str(&session_json).map_err(|e| format!("Bad session JSON: {}", e))?;

    profile.sessions_count += 1;
    let n = profile.sessions_count as f32;

    if let Some(e) = session["energy_level"].as_f64() {
        profile.avg_energy_level = (profile.avg_energy_level * (n - 1.0) + e as f32) / n;
    }
    if let Some(d) = session["avg_block_duration_min"].as_f64() {
        profile.avg_block_duration_min =
            (profile.avg_block_duration_min * (n - 1.0) + d as f32) / n;
    }
    if let Some(t) = session["avg_transition_time_min"].as_f64() {
        profile.avg_transition_time_min =
            (profile.avg_transition_time_min * (n - 1.0) + t as f32) / n;
    }

    if let Some(mood) = session["mood"].as_str() {
        if !mood.is_empty() {
            profile.mood_history.push(mood.to_string());
            if profile.mood_history.len() > 10 {
                profile.mood_history.drain(0..1);
            }
        }
    }

    if let Some(pacing) = session["pacing"].as_str() {
        if !pacing.is_empty() {
            profile.common_pacing = pacing.to_string();
        }
    }

    if let Some(cats) = session["task_categories"].as_array() {
        for cat in cats {
            if let Some(c) = cat.as_str() {
                let s = c.to_string();
                if !profile.task_categories.contains(&s) {
                    profile.task_categories.push(s);
                }
            }
        }
    }

    if let Some(note) = session["notes"].as_str() {
        if !note.is_empty() {
            profile.observations.push(note.to_string());
            if profile.observations.len() > 5 {
                profile.observations.drain(0..1);
            }
        }
    }

    let out = serde_json::to_string_pretty(&profile).map_err(|e| e.to_string())?;
    fs::write(path, out).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_output(content: String, path: String) -> Result<(), String> {
    fs::write(path, content).map_err(|e| e.to_string())
}

// ─── Entry point ──────────────────────────────────────────────────────────────

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            call_claude,
            load_metadata,
            save_metadata,
            write_output,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
