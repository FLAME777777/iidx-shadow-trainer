//! 途中で落ちても、前の中身が残るように書く
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;

/// 隣に全部書き終えて、機器まで届いてから、名前を入れ替える
pub fn write_whole(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let mut name = path.file_name().unwrap_or_default().to_owned();
    name.push(".new");
    let next = path.with_file_name(name);
    let mut file = File::create(&next)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&next, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unfinished_write_leaves_the_old_file() {
        let folder = std::env::temp_dir().join(format!("shadow-files-{}", std::process::id()));
        let path = folder.join("a.json");
        write_whole(&path, b"one").unwrap();
        // 書いている途中で落ちた残り
        fs::write(folder.join("a.json.new"), b"tw").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"one");
        write_whole(&path, b"three").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"three");
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
        fs::remove_dir_all(folder).unwrap();
    }
}
