# Outside watcher

GitHub can delay scheduled workflows or switch them off. `watch.mjs` looks from another machine. It needs
Node 22 and no packages.

```bash
node tools/watch/watch.mjs          # reads only, needs no login
node tools/watch/watch.mjs --act    # also opens or closes its own "stop" issue, through gh
```

It prints one line for each check, and exits 0 when all pass and 1 when any fails.

| Check | Fails when |
|---|---|
| `live site` | `simulation/version.json` does not answer, or does not name the version and commit of the latest release |
| `last ci.yml run on main` | The newest finished run is not a success. Cancelled and skipped runs are passed over |
| `last release.yml run on main` | The same |
| `release schedule` | `release.yml` is not active, or has no scheduled run for 6 hours |
| `no unfinished release` | The newest version tag has no published release with `ai-ant.html` and `ai-ant.html.sha256` |

While a release run younger than 2 hours is going, the site and file checks are not judged. An answer that cannot
be read is a failure. Without a login GitHub limits how many requests one address may make; if other programs on
the machine use that up, set `GITHUB_TOKEN` to a token that can only read public repositories.

It does not open the site in a browser: the `live` job of a release does that, once.

## The `stop` issue, with `--act`

The release workflow may not write issues, so the watcher does, with the login that `gh` already holds
(`gh auth status`; it needs the right to write issues in this repository). The API is then read through `gh` too.
It makes one write a run at most.

- **Opens** an issue labelled `stop` when the newest release run that reached its live check failed it, or put an
  older site back, and no `stop` issue is open. The title and text are fixed, plus the address of the run. Each run
  gets one issue: close it by hand and it is not opened again. A check that could not run counts as failed.
- **Closes** only an issue that holds its hidden marker and was written by the same login, and only when the newest
  CI run on `main` is green, the newest release run that deployed passed its live check, and the live site passes the check above.
- It never touches an issue a person opened. While one is open it opens none of its own.

The last good site can still go out while the issue is open. If the release was wrong, merge a pure revert. If the
check was wrong, run its `live` job again: a pass closes the issue.

## Run it every hour

The owner of the server installs this. Nothing here does it. Put a clone at `~/ai-ant`, or change the paths.
Whatever is in that clone runs with the login of `gh`, so update it only to a commit of `main`. That login needs no
more than the right to write issues in this repository.

First check that `node --version` prints v22 or later, and that `gh auth status` succeeds in a plain SSH session,
because a service cannot ask a desktop for a password. A service also sees a shorter `PATH` than your shell. If
`node` or `gh` comes from a version manager or your home folder, add its folder in the service below, as in
`Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin`.

`~/.config/systemd/user/ai-ant-watch.service`:

```ini
[Unit]
Description=Look at the AI_ANT site and releases

[Service]
Type=oneshot
ExecStart=/usr/bin/env node %h/ai-ant/tools/watch/watch.mjs --act
Nice=19
CPUQuota=50%
IOSchedulingClass=idle
TimeoutStartSec=300
```

`~/.config/systemd/user/ai-ant-watch.timer`:

```ini
[Unit]
Description=Every hour

[Timer]
OnCalendar=*:45
Persistent=true
RandomizedDelaySec=120

[Install]
WantedBy=timers.target
```

Without the first line below, your timers stop when your last session ends:

```bash
loginctl enable-linger "$USER"
loginctl show-user "$USER" -p Linger    # must print Linger=yes
systemctl --user daemon-reload
systemctl --user enable --now ai-ant-watch.timer
```

Then run it once now, and read what it printed:

```bash
systemctl --user start ai-ant-watch.service
journalctl --user -u ai-ant-watch -n 20 --no-pager
systemctl --user list-timers ai-ant-watch.timer
```

The installation works when the log has five lines that start with `OK` or `FAIL`, and one line about the stop
switch. `No such file or directory` or exit code 127 means that `node` is not on the `PATH` of the service. An error
that names `gh` means that `gh` is missing there or not logged in.

A failed check leaves the unit in the failed state (`systemctl --user --failed`). Telling a person is up to the
server: add an `OnFailure=` unit of your own. To remove it:
`systemctl --user disable --now ai-ant-watch.timer`, then delete the two files. An issue it opened stays open.
