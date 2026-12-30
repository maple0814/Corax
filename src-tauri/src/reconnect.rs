//! One in-memory selection, never a path supplied by a reconnect request.
use super::RunnerProcess;
use same_file::Handle;
use std::path::PathBuf;
use std::sync::atomic::Ordering;

const NOT_READY: &str = "runner_not_ready";
const INVALID: &str = "workspace_invalid";

pub(super) struct Selection {
    path: PathBuf,
    identity: Handle,
    instance: String,
}

impl Selection {
    pub fn capture(path: PathBuf) -> Result<Self, String> {
        if !path.is_absolute() || !path.is_dir() || path.to_str().is_none() {
            return Err(INVALID.into());
        }
        let identity = Handle::from_path(&path).map_err(|_| INVALID)?;
        let selected = Self {
            path,
            identity,
            instance: String::new(),
        };
        selected.verify()?;
        Ok(selected)
    }

    pub(super) fn matches(&self, other: &Selection) -> Result<bool, String> {
        if self.path != other.path && self.identity != other.identity {
            return Ok(false);
        }
        self.verify()?;
        Ok(true)
    }
    pub(super) fn path(&self) -> &std::path::Path {
        &self.path
    }
    pub(super) fn verify(&self) -> Result<(), String> {
        if self.path.canonicalize().map_err(|_| INVALID)? != self.path
            || Handle::from_path(&self.path).map_err(|_| INVALID)? != self.identity
        {
            return Err(INVALID.into());
        }
        Ok(())
    }

    pub fn activate(mut self, state: &RunnerProcess, instance: String) -> Result<(), String> {
        self.verify()?;
        self.instance = instance;
        *state.selection.lock().map_err(|_| NOT_READY)? = Some(self);
        Ok(())
    }
}

// The persisted owner check in claimRunnerProcess must succeed before a new
// adapter is spawned. Never signal the prior runner or infer exit from a socket.
pub(super) fn reconnect(
    state: &RunnerProcess,
    expected: &str,
    launch: impl FnOnce(PathBuf) -> Result<String, String>,
) -> Result<String, String> {
    let _transition = state.transition.try_lock().map_err(|_| NOT_READY)?;
    if state.closing.load(Ordering::Acquire) || expected.is_empty() || expected.len() > 128 {
        return Err(NOT_READY.into());
    }
    let mut selection = state.selection.lock().map_err(|_| NOT_READY)?;
    let selected = selection.as_mut().ok_or(NOT_READY)?;
    if selected.instance != expected {
        return Err(NOT_READY.into());
    }
    selected.verify()?;
    {
        let mut child = state.child.lock().map_err(|_| NOT_READY)?;
        if let Some(process) = child.as_mut() {
            if process.try_wait().map_err(|_| NOT_READY)?.is_none() {
                return Ok(selected.instance.clone());
            }
            #[cfg(windows)]
            {
                let mut job = state.job.lock().map_err(|_| NOT_READY)?;
                if !job.as_ref().is_some_and(|job| job.empty()) {
                    return Err("runner_shutdown_incomplete".into());
                }
                job.take();
            }
            child.take();
            state.bootstrap.lock().map_err(|_| NOT_READY)?.take();
        }
    }
    // Empty child + retained selection means a previous restart failed before
    // becoming ready. Only a new explicit request may try the launch again.
    if state.closing.load(Ordering::Acquire) {
        return Err(NOT_READY.into());
    }
    let next = launch(selected.path.clone())?;
    if let Err(error) = selected.verify() {
        super::stop_runner(state);
        return Err(error);
    }
    selected.instance = next.clone();
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::process::{Command, Stdio};

    fn selected() -> RunnerProcess {
        let state = RunnerProcess::new();
        Selection::capture(std::env::current_dir().unwrap().canonicalize().unwrap())
            .unwrap()
            .activate(&state, "previous".into())
            .unwrap();
        state
    }

    #[test]
    fn rejects_stale_overlapping_and_closing_requests_before_launch() {
        let state = selected();
        let forbidden = |_| panic!("unexpected launch");
        assert!(reconnect(&RunnerProcess::new(), "previous", forbidden).is_err());
        assert!(reconnect(&state, "unrelated", forbidden).is_err());
        let transition = state.transition.lock().unwrap();
        assert!(reconnect(&state, "previous", forbidden).is_err());
        drop(transition);
        state.closing.store(true, Ordering::Release);
        assert!(reconnect(&state, "previous", forbidden).is_err());
    }

    #[test]
    fn same_path_cannot_rebind_to_a_different_directory() {
        let root = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("corax-reconnect-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let original = root.join("workspace");
        let moved = root.join("moved");
        fs::create_dir(&original).unwrap();
        let state = RunnerProcess::new();
        Selection::capture(original.clone())
            .unwrap()
            .activate(&state, "previous".into())
            .unwrap();
        fs::rename(&original, &moved).unwrap();
        fs::create_dir(&original).unwrap();
        assert_eq!(
            reconnect(&state, "previous", |_| panic!()).unwrap_err(),
            INVALID
        );
        drop(state);
        for path in [original, moved, root] {
            fs::remove_dir(path).unwrap();
        }
    }

    #[test]
    fn live_child_is_reused_and_only_a_confirmed_exit_permits_replacement() {
        let state = selected();
        // Re-enter this test executable, with only the pipe reader test selected.
        let child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "reconnect::tests::pipe_reader"])
            .env("CORAX_TEST_PIPE_READER", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        #[cfg(windows)]
        {
            *state.job.lock().unwrap() = Some(crate::job::Job::attach(&child).unwrap());
        }
        *state.child.lock().unwrap() = Some(child);
        *state.bootstrap.lock().unwrap() = Some(serde_json::json!({"instanceId":"previous"}));
        assert_eq!(
            reconnect(&state, "previous", |_| panic!()).unwrap(),
            "previous"
        );
        {
            let mut guard = state.child.lock().unwrap();
            let process = guard.as_mut().unwrap();
            process.stdin.take();
            assert_eq!(process.wait().unwrap().code(), Some(17));
        }
        assert_eq!(
            reconnect(&state, "previous", |_| Err("runner_start_failed".into())).unwrap_err(),
            "runner_start_failed"
        );
        assert!(state.bootstrap.lock().unwrap().is_none());
        assert!(state.child.lock().unwrap().is_none());
        assert_eq!(
            reconnect(&state, "previous", |path| {
                assert_eq!(
                    path,
                    std::env::current_dir().unwrap().canonicalize().unwrap()
                );
                Ok("next".into())
            })
            .unwrap(),
            "next"
        );
        assert!(reconnect(&state, "previous", |_| panic!()).is_err());
    }

    #[test]
    fn pipe_reader() {
        if std::env::var("CORAX_TEST_PIPE_READER").as_deref() != Ok("1") {
            return;
        }
        let mut input = String::new();
        std::io::stdin().read_line(&mut input).unwrap();
        std::process::exit(17);
    }
}
