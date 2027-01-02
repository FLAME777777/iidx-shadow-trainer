//! 別のプログラムを、裏で1つ動かす
use std::io;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT_PROCESS_MEMORY,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation, SetInformationJobObject,
};
use windows::Win32::System::Threading::{BELOW_NORMAL_PRIORITY_CLASS, CREATE_NO_WINDOW};
use windows::core::HSTRING;

const LOOK: Duration = Duration::from_millis(30);

#[derive(Debug, PartialEq)]
pub enum Ended {
    Done,
    /// 失敗したか、時間がかかりすぎた
    Failed,
    /// 頼まれて、途中でやめた
    Stopped,
}

/// 閉じると、中のプログラムも終わる入れ物。このアプリが落ちたときは、Windows が閉じる
struct Job(HANDLE);

impl Job {
    fn new(memory: usize) -> io::Result<Self> {
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION { ProcessMemoryLimit: memory, ..Default::default() };
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_PROCESS_MEMORY;
        // SAFETY: 渡す大きさは、渡す領域の大きさと同じ
        unsafe {
            let job = Self(CreateJobObjectW(None, None)?);
            SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, (&raw const limits).cast(), size_of_val(&limits) as u32)?;
            Ok(job)
        }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        // SAFETY: 自分で開いたものを、1度だけ閉じる
        let _ = unsafe { CloseHandle(self.0) };
    }
}

/// 終わるか、やめるか、時間が過ぎるまで待つ。優先度は下げる
pub fn run(command: &mut Command, limit: Duration, memory: usize, stop: impl Fn() -> bool) -> io::Result<Ended> {
    let job = Job::new(memory)?;
    let quiet = command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    let mut child = quiet.creation_flags(CREATE_NO_WINDOW.0 | BELOW_NORMAL_PRIORITY_CLASS.0).spawn()?;
    // SAFETY: child は、ここを抜けるまで生きている
    if let Err(e) = unsafe { AssignProcessToJobObject(job.0, HANDLE(child.as_raw_handle())) } {
        let _ = child.kill();
        let _ = child.wait();
        return Err(e.into());
    }
    let started = Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(if status.success() { Ended::Done } else { Ended::Failed });
        }
        let stopped = stop();
        if stopped || started.elapsed() > limit {
            let _ = child.kill();
            child.wait()?;
            return Ok(if stopped { Ended::Stopped } else { Ended::Failed });
        }
        std::thread::sleep(LOOK);
    }
}

/// その場所のある機器の、空き。分からなければ None
pub fn free_bytes(folder: &Path) -> Option<u64> {
    let mut free = 0;
    // SAFETY: 書き込み先は、呼び出しの間ずっと生きている
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(folder), Some(&raw mut free), None, None) }.ok()?;
    Some(free)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MEMORY: usize = 512 * 1024 * 1024;
    fn cmd(line: &str) -> Command {
        let mut command = Command::new("cmd");
        command.args(["/c", line]);
        command
    }

    #[test]
    fn helpers_end_by_themselves_or_when_told() {
        let long = "ping -n 30 127.0.0.1";
        let hour = Duration::from_secs(3600);
        assert_eq!(run(&mut cmd("exit 0"), hour, MEMORY, || false).unwrap(), Ended::Done);
        assert_eq!(run(&mut cmd("exit 3"), hour, MEMORY, || false).unwrap(), Ended::Failed);
        let started = Instant::now();
        assert_eq!(run(&mut cmd(long), hour, MEMORY, || true).unwrap(), Ended::Stopped);
        assert_eq!(run(&mut cmd(long), Duration::from_millis(100), MEMORY, || false).unwrap(), Ended::Failed);
        assert!(started.elapsed() < Duration::from_secs(5));
        assert!(run(&mut Command::new("ない.exe"), hour, MEMORY, || false).is_err());
    }

    #[test]
    fn free_space_is_known() {
        assert!(free_bytes(&std::env::temp_dir()).is_some_and(|n| n > 0));
        assert!(free_bytes(Path::new("Z:\\ない\\場所")).is_none());
    }
}
