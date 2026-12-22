<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg">
  <img src=".github/assets/logo-light.svg" alt="pangnote" width="236">
</picture>

<h3>Notes and to-dos in one place</h3>

Easy to write. Safe to keep.

[한국어](README.md) &nbsp;|&nbsp; **English**

[![Release](https://img.shields.io/github/v/release/yyuneu/PangNote?style=flat-square&label=release&labelColor=4F4F55&color=9B72D2)](https://github.com/yyuneu/PangNote/releases/latest) [![Platform](https://img.shields.io/badge/platform-Windows-4B7FBD?style=flat-square&labelColor=4F4F55)](#installation) [![License](https://img.shields.io/badge/license-MIT-5F9E78?style=flat-square&labelColor=4F4F55)](LICENSE) [![Storage](https://img.shields.io/badge/storage-Local-9B72D2?style=flat-square&labelColor=4F4F55)](#data-and-privacy)

<a href="https://github.com/yyuneu/PangNote/releases/latest">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/en/download-dark.svg">
    <img src=".github/assets/en/download-light.svg" alt="Download for Windows" width="702">
  </picture>
</a>

Windows 10 / 11 x64 · Free · Open source

[Features](#features) &nbsp;·&nbsp; [Installation](#installation) &nbsp;·&nbsp; [Tech stack](#tech-stack) &nbsp;·&nbsp; [Development](#development) &nbsp;·&nbsp; [License](#license)

</div>

---

pangnote is a Windows desktop app for notes, to-dos, and events. Turn a line in a note into a to-do, set a due date, and it appears on your calendar. Notes and calendars you check often can stay on your desktop in their own windows.

It works offline with no account, and everything you write is stored on your PC.

## Features

### Notes and to-dos

<img src=".github/assets/en/poster-02-main-app.webp" alt="Main app with a sidebar, note list, and editor. An open note contains to-dos, due dates, file links, and click-to-copy text" width="100%">

- Format text with headings, lists, quotes, and code blocks, or type Markdown shortcuts
- Turn any line into a to-do, set a due date, and see how many days are left
- Organize notes with folders, favorites, sorting, and color filters

### Desktop notes

<img src=".github/assets/en/poster-03-memo-widget.webp" alt="Desktop notes. Several notes in different colors, each open in its own window" width="100%">

- Open each note in its own window and keep only the ones you need on top
- Notes you leave open return to the same place the next time you start the app
- Open a new note window from the **pangnote New Note** shortcut in the Start menu

### Calendar

<img src=".github/assets/en/poster-04-calendar.webp" alt="Calendar. A month view with events and to-dos from notes" width="100%">

- See due dates and events by month, week, or day, or as a list
- Complete a to-do on the calendar and it's checked off in the note too
- Repeat events daily, weekly, monthly, or yearly

### Widgets and tools

Expand an item to see a screenshot and a short description.

<details>
<summary><strong>Calendar widgets</strong> · Check your schedule from the desktop</summary>
<br>

<img src=".github/assets/en/poster-05-calendar-widget.webp" alt="The Mini, Standard, and Today calendar widgets" width="100%">

| Style | What it shows |
|---|---|
| Standard | A month calendar and the events and to-dos for the selected date |
| Today | Today's events and to-dos |
| Mini | A small month calendar |

You can set the color and transparency of each widget. Its position and size are restored the next time you start the app.

</details>

<details>
<summary><strong>File and folder links</strong> · Open your work files from a note</summary>
<br>

<img src=".github/assets/en/poster-07-file-link.webp" alt="A note with links to files, folders, and network locations, and the steps to add and open a link" width="100%">

Link local files, folders, and network locations such as a NAS to a note. Only the path is saved. The original files are not copied.

</details>

<details>
<summary><strong>Spine calculator</strong> · Work out book spine width and cover size</summary>
<br>

<img src=".github/assets/en/poster-08-seneca.webp" alt="Spine calculator. Spine width and cover size calculated from the paper and page count" width="100%">

Calculates the spine width from the paper type, paper weight, page count, and printing method, then works out the full cover spread from the trim size, bleed, and flaps. You can copy the result or add it to a note.

> Paper thickness and binding vary by printer. Treat the results as estimates, and check your printer's specifications before production.

</details>

<details>
<summary><strong>Themes and customization</strong> · Set colors and fonts</summary>
<br>

<img src=".github/assets/en/poster-06-theme.webp" alt="The main app shown in several color themes" width="100%">

Choose one of 7 built-in themes, or enter HEX codes for the background, accent, and text colors. You can use any font installed on your PC and set a different font for each note.

The app is available in Korean and English. It follows your Windows language at first, and you can change it in **Settings > General > Language**.

</details>

## Installation

1. Download `pangnote_<version>_x64-setup.exe` from the [latest release](https://github.com/yyuneu/PangNote/releases/latest).
2. Run the setup file and follow the steps.

pangnote installs for the current user, so administrator rights are not required.

> [!NOTE]
> The setup file is not code-signed, so Windows SmartScreen may show a warning. Make sure you downloaded the file from this repository's releases, then select **More info** > **Run anyway**.
>
> If your PC doesn't have the WebView2 Runtime, setup needs an internet connection. After that, you can use the app offline.

When a new version is available, an alert appears in every open window. It stays until you close it, and closing it in one window closes it everywhere. Select **Update** in the alert or in **Settings > General > Update**, and the app downloads the new version, installs it, and opens again. Your notes, settings, and open windows are kept. The Microsoft Store version is updated through Microsoft Store.

If you update by running the setup file yourself and it asks whether to uninstall the earlier version, select **Do not uninstall**. Uninstalling first removes the shortcuts and any icons you pinned to the taskbar.

## Data and privacy

There are no accounts, no cloud sync, and no usage tracking. Notes and settings are stored in a SQLite database on your PC.

| Version | Data location |
|---|---|
| Setup file version | `%LOCALAPPDATA%\com.pangnote.desktop` |
| Either version, after the Microsoft Store version has been run once | `%USERPROFILE%\.pangnote` |

The first time you run the Microsoft Store version, it copies your existing data. The original is kept, and from then on both versions use the same data. Uninstalling either version does not delete the shared folder, `%USERPROFILE%\.pangnote`.

> [!IMPORTANT]
> To switch from the setup file version to the Microsoft Store version, quit pangnote from the notification area, then open the Microsoft Store version. After your notes are moved, the app asks whether to uninstall the earlier version. Select **Yes** to uninstall it. To keep using the setup file version, update it to 0.5.0 or later. Versions before 0.5.0 can't open the data after it's moved.

### Privacy policy

pangnote does not collect or sell your personal information, or share it with third parties.

- **Information stored**: Notes, images, events, calculation history, and settings are stored only in the folders listed above.
- **Internet use**: The app goes online only to check for and download new versions and to open release notes. Your notes and other app data are never sent.
- **Services contacted**: The setup file version checks for and downloads updates from GitHub, and the Microsoft Store version uses Microsoft Store. Both versions load the text and images in release notes from GitHub. When the app connects, those services receive connection details such as your IP address, which are handled under their own privacy policies.
- **Turning off automatic checks**: The app checks for a new version when it starts and once a day after that. You can turn this off in **Settings > General > New version alerts**.
- **Deleting your data**: Notes you delete in the app are kept for 30 days, and they stay in each backup until that backup is deleted. To delete everything, uninstall the app and then delete the folder listed above. If you switched from the setup file version to the Microsoft Store version, the data from before the move is still there, so delete both folders. Deleting a folder also deletes the backups in it and can't be undone.
- **Contact**: [GitHub Issues](https://github.com/yyuneu/PangNote/issues)

### Saving and recovery

| Item | How it works |
|---|---|
| Autosave | Saves your changes automatically. If saving fails, your text is kept and the app tries again |
| Automatic backup | Backs up to your PC once a day and keeps at least the 7 most recent backups |
| Restoring a backup | Choose a backup in Settings. The data from just before the restore is backed up separately |
| Version history | Keeps the 50 most recent versions of each note, and you can restore any of them |
| Deleted notes | Keeps deleted notes for 30 days. Restore them from **Deleted notes** in Settings |

## Tech stack

| Area | Technology |
|---|---|
| Desktop framework | Tauri 2 |
| Backend | Rust |
| Frontend | Svelte 5, TypeScript, Vite |
| Editor | Tiptap 3 (ProseMirror) |
| Database | SQLite (rusqlite) |
| Testing | Vitest, Cargo test |

### Structure

```text
src/                    Svelte UI
├─ lib/editor/          Editor extensions
├─ lib/save/            Autosave and retries
├─ lib/ipc/             Calls to Rust commands
└─ lib/windows/         Main, note, and widget windows
src-tauri/
├─ src/commands/        Commands called by the UI
├─ src/storage/         Storage, search, backup, version history
├─ migrations/          Database migrations
└─ tests/               Storage integration tests
```

The UI calls Rust commands through Tauri IPC and never accesses the database directly. A single dedicated thread handles writes in order, and reads use read-only connections. SQLite runs in WAL mode with `synchronous=FULL`.

## Development

| Tool | Requirement |
|---|---|
| Node.js | 24 or later |
| pnpm | 10 |
| Rust | 1.92 or later (MSVC toolchain) |
| Build tools | MSVC C++ Build Tools, Windows SDK |
| Runtime | WebView2 Runtime |

```bash
# Install dependencies
pnpm install

# Run in development mode
pnpm tauri dev

# Build the setup file (NSIS)
pnpm tauri build
```

The setup file is created in `src-tauri/target/release/bundle/nsis/`.

> [!IMPORTANT]
> Development mode uses the same data folder as the installed app. If you have existing notes, back them up before you run it.

### Checks and tests

```bash
# Type checks and frontend tests
pnpm check
pnpm test

# Rust tests and lints
cd src-tauri
cargo test
cargo clippy --all-targets -- -D warnings
```

### Releases

Pushing a tag that starts with `v` runs GitHub Actions, which builds the Windows setup file and publishes it to GitHub Releases with release notes. If the repository has Partner Center details configured, it also builds an MSIX package and submits it to Microsoft Store. The tag must match the version in `src-tauri/tauri.conf.json`.

## Feedback and contributing

Report bugs and suggest improvements in [GitHub Issues](https://github.com/yyuneu/PangNote/issues). Pull requests for bug fixes, new features, and documentation are welcome.

## License

Released under the [MIT License](LICENSE). Licenses for the bundled third-party libraries and fonts are in [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt). If you change a dependency, run `pnpm notices` to update the file.
