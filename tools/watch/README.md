# Outside watcher

GitHub can delay scheduled workflows or switch them off. `watch.mjs` looks from another machine. It needs
Node 22 and no packages or login. It changes nothing and posts nothing.

```bash
node tools/watch/watch.mjs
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

## Run it every 30 minutes

The owner of the server installs this. Nothing here does it. Put a clone at `~/ai-ant`, or change the paths.

`~/.config/systemd/user/ai-ant-watch.service`:

```ini
[Unit]
Description=Look at the AI_ANT site and releases

[Service]
Type=oneshot
ExecStart=/usr/bin/env node %h/ai-ant/tools/watch/watch.mjs
Nice=19
CPUSchedulingPolicy=idle
IOSchedulingClass=idle
TimeoutStartSec=300
```

`~/.config/systemd/user/ai-ant-watch.timer`:

```ini
[Unit]
Description=Every 30 minutes

[Timer]
OnCalendar=*:0/30
Persistent=true
RandomizedDelaySec=120

[Install]
WantedBy=timers.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now ai-ant-watch.timer
journalctl --user -u ai-ant-watch -n 20 --no-pager
```

A failed check leaves the unit in the failed state (`systemctl --user --failed`). Telling a person is up to the
server: add an `OnFailure=` unit of your own. To remove it:
`systemctl --user disable --now ai-ant-watch.timer`, then delete the two files.
