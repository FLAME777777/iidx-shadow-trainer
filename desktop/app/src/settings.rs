//! 設定などの小さな値。1つのファイルにまとめ、変わるたびに丸ごと書き直す
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use shadow_core::files::write_whole;
use tauri::State;

use crate::{Done, text};

type Values = BTreeMap<String, String>;

pub struct Settings {
    file: PathBuf,
    values: Mutex<Values>,
}

impl Settings {
    pub fn open(data: &Path) -> Self {
        let file = data.join("settings.json");
        let values = fs::read(&file).ok().and_then(|bytes| {
            serde_json::from_slice(&bytes)
                // 手で書き換えて壊したときなど。上書きして失わないように、よけておく
                .inspect_err(|_| drop(fs::rename(&file, file.with_extension("broken.json"))))
                .ok()
        });
        Self { file, values: Mutex::new(values.unwrap_or_default()) }
    }

    /// 値がないものは消す
    fn save(&self, changes: HashMap<String, Option<String>>) -> Done {
        let mut values = self.values.lock().map_err(text)?;
        for (key, value) in changes {
            match value {
                Some(value) => values.insert(key, value),
                None => values.remove(&key),
            };
        }
        write_whole(&self.file, &serde_json::to_vec_pretty(&*values).map_err(text)?).map_err(text)
    }
}

#[tauri::command]
pub fn settings_load(settings: State<Settings>) -> Done<Values> {
    Ok(settings.values.lock().map_err(text)?.clone())
}

#[tauri::command(async)]
pub fn settings_save(settings: State<Settings>, changes: HashMap<String, Option<String>>) -> Done {
    settings.save(changes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_come_back_and_a_broken_file_is_kept_aside() {
        let data = std::env::temp_dir().join(format!("shadow-settings-{}", std::process::id()));
        let save = |changes: &[(&str, Option<&str>)]| {
            let settings = Settings::open(&data);
            settings.save(changes.iter().map(|(k, v)| (k.to_string(), v.map(String::from))).collect()).unwrap();
        };
        let load = || Settings::open(&data).values.into_inner().unwrap();
        save(&[("緑数字", Some("300")), ("b", Some("1"))]);
        save(&[("b", None)]);
        assert_eq!(load().into_iter().collect::<Vec<_>>(), [("緑数字".to_string(), "300".to_string())]);
        // 書いている途中で落ちても、名前を入れ替える前なので影響しない
        fs::write(data.join("settings.json.new"), "{\"緑数").unwrap();
        assert_eq!(load().len(), 1);
        fs::write(data.join("settings.json"), "{\"緑数").unwrap();
        assert!(load().is_empty());
        assert!(data.join("settings.broken.json").exists());
        fs::remove_dir_all(data).unwrap();
    }
}
