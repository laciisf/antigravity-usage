# Antigravity Usage Monitor

A standalone, zero-dependency AI quota monitor and analytics dashboard for the **Google Antigravity** desktop app — no external plugin frameworks (BetterGravity, VS Code API, etc.) required.

It injects a native blue **More** button at the bottom of the `View Usage` popup that opens a Settings-style dark liquid-glass analytics modal.

## Features

- **Weekly Pacing ("Will it last until reset?"):** `Q_left - T_left` pacing delta badge (`safe` / `watch` / `burn`), daily burn rate, projected depletion time, and safe daily budget (`% / day`).
- **Mid-Generation Reset Handling:** Automatically detects Weekly and 5h resets (even while a generation is in progress), isolates the new cycle cleanly without corrupting burn rates or deltas, and logs every reset.
- **Budget & Goals + What-If Calculator:** Custom daily quota cap, low-quota toast alerts, and an interactive prompt calculator estimating how many prompts remain for any model, thinking mode, and Turbo setting.
- **Sessions & Resets:** Live ticking reset countdowns, coding session metrics (active days, sessions, avg requests/session, High/Turbo share), and full reset history.
- **Inline SVG Burn-down Chart:** Ideal linear pace, actual recorded curve, and projection line with zero external chart libraries.
- **Models, Thinking Modes (`Low`/`Medium`/`High`) & `Turbo` Breakdown:** Request counts, estimated `%` consumed, and cost multipliers.
- **Project × Model Inspector:** Pick any workspace/project to see exactly which models ran in it, thinking mode & Turbo share, and top conversations.
- **Activity Rhythm & Live Request Log:** 7-day request volume, 24-hour hourly heatmap with peak hour detection, and a project-filterable recent request log.
- **Time Range Filters & Global Shortcut:** Switch analytics across `24h`, `7d`, `30d`, or `All`, and toggle the dashboard anytime with **`Ctrl+Shift+U`** (`Cmd+Shift+U`).
- **Disk-Backed Persistence:** Data is stored atomically in `%APPDATA%\Antigravity\antigravity-usage-data.json` (survives Antigravity restarts, random local port changes, and PC reboots) with a 90-day rolling window, JSON/CSV export, and 2-click reset.

## Installation (Windows, 1-Click)

1. Download the latest `antigravity-usage-v*-win.zip` from the **[Releases](https://github.com/laciisf/antigravity-usage/releases)** page.
2. **Extract the entire ZIP archive to a folder** (do **not** double-click `Install.cmd` directly inside the ZIP viewer).
3. Double-click **`Install.cmd`**.
   - Automatically detects your Google Antigravity installation directory (no Node.js required).
   - Creates a one-time backup of the original `app.asar` (`app.asar.bak`) and never overwrites it on subsequent runs.
4. Launch Google Antigravity, open **View Usage**, and click the blue **More** button at the bottom.

> Custom path? Run `.\patcher.ps1 -Action Install -InstallDir "C:\path\to\antigravity"` from PowerShell.

## After an Antigravity Update

When Google Antigravity updates itself, its `app.asar` is replaced. Just run **`Install.cmd`** again — the patcher is idempotent and cleanly re-applies the monitor.

## Uninstall

Double-click **`Uninstall.cmd`** from the extracted folder. It restores the original `app.asar.bak` and removes `antigravity-usage.bundle.js`.

## Development / Build

```bash
npm run build
```

Builds `dist/antigravity-usage.bundle.js` and packages `release/antigravity-usage-v<version>-win.zip`.
