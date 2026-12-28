# Rocket.Chat Client

**English** · [Русский](README.ru.md)

An independent Rocket.Chat client for Windows, Linux, macOS, and Android, built with Tauri and Vue.
The app has its own interface and connects to Rocket.Chat 9.1.x and
[Rocket.Chat FOSS](https://github.com/tergride/rocketchat-foss) through the standard Rocket.Chat API.
Compatibility with Rocket.Chat 8.x has only been checked against its source code.

[Get started](#get-started) · [Sign in and choose a language](#sign-in-and-choose-a-language) · [End-to-end encryption](#end-to-end-encryption) · [Build and test](#build-and-test) · [Android](#android) · [License](#license)

## Get started

We recommend Node.js 24.x. You can also use Node.js 22.x starting at 22.18, or Node.js 26 and later.
Install npm, Rust 1.92 or later, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system.

Run these commands from the repository root.

```sh
npm ci
npm run desktop
```

To try the client without an account, select **Open demo** on the welcome screen.

## Sign in and choose a language

1. Enter your workspace address, such as `https://chat.example.org/team`. External addresses require HTTPS.
2. Once the app verifies the address, enter your username or email and your password. The client does not support SSO.
3. If the server requires a second factor, enter your verification code.

Choose a language on the sign-in screen or under **Settings → General → Appearance → Interface language**.
**System default** selects Russian on systems set to Russian and English on all other systems.
You can also select **Русский** or **English**. Your choice takes effect immediately across all accounts
on the device and persists after sign-out. Your Rocket.Chat profile language and messages stay unchanged.

## Messaging and storage

- Switch between accounts, send direct messages, post in channels, reply in threads, add reactions, and share attachments. You can search within each room. The client saves drafts and queues outgoing messages.
- Select **New chat → Create team**. Open the team's channels from the room menu. Start a discussion from a message menu or the **Discussions** section.
- Set limits for local history and cached attachments under **Settings → Storage**. When signing out, you can separately choose whether to delete local data and whether to reset settings for that account.

## End-to-end encryption

In private rooms, the client follows the server's end-to-end encryption (E2EE) settings.
Open **Room menu → End-to-end encryption** to exchange keys.

- **Attachments.** If the server disables file encryption and allows unencrypted attachments, a warning appears above the message box. The client sends files and voice messages without E2EE and sends the caption as a separate encrypted message. If the server forbids unencrypted attachments, the client blocks the upload.
- **Mentions.** When the server enables mentions in encrypted rooms, typing `@` or `#` shows which usernames and channel names the server will receive for notifications.

## Background operation and notifications

On desktop, launching the app again brings the existing window to the front.
Under **Settings → General**, you can choose to minimize the app to the system tray when closing the window.
To exit, select **Quit** from the tray menu. On Linux, this option requires a system tray indicator.
Saving a session on Linux requires an unlocked Secret Service.

Notifications rely on an active connection to the server.
On Windows, use the installed app for [system notifications](https://v2.tauri.app/plugin/notification/).
Click a notification while it is on screen to open the room.
On Android, you can keep the connection open in the background. Notifications stop if Android stops the app.

On Windows, signing out removes that account's notifications, including those delivered
before a restart. Other accounts keep their notifications. Older builds did not group
notifications by account. You can dismiss those entries manually in Notification Center.

## Updates

Go to **Settings → General → App updates** to check manually, turn off automatic checks,
or include beta versions for all accounts. By default the client checks
[stable releases on GitHub](https://github.com/tergride/rocketchat-client/releases)
on startup and every six hours while running. The request excludes your workspace address and credentials.

The beta channel includes stable releases. For example, `1.1.0` follows `1.1.0-beta.2`.
Turning off beta versions never downgrades the installed app.

For Windows NSIS, Linux DEB, and macOS, choose **Install and restart** when a signed
update is available. The client verifies the signature and version before installation.
On Android and for other formats, open the GitHub release and install the matching package manually.

## Build and test

| Command | Result |
| --- | --- |
| `npm run dev` | Serves the browser demo through Vite. Development mode allows access to a local test API |
| `npm run check` | Runs ESLint, type checks, the UI build, and Vitest |
| `npm run build` | Checks types and builds the UI in `dist/` |
| `npm run icons` | Regenerates desktop icons from `public/mark.svg` and refreshes Android launcher resources after `npm run android:init` |
| `npm run build:desktop` | Builds an executable for the current OS in `src-tauri/target/release/` without an installer |
| `npm run build:windows` | Builds a per-user Windows NSIS installer in `src-tauri/target/release/bundle/nsis/` |
| `npm run build:linux` | Builds a Debian package for the current Linux system in `src-tauri/target/release/bundle/deb/` |
| `npm test` | Runs Vitest |
| `npm run check:native` | Runs Rustfmt, Clippy, and native tests |

## Android

Install a JDK, the Android SDK and NDK, and the Rust targets
`aarch64-linux-android`, `armv7-linux-androideabi`, and `x86_64-linux-android`.
Set `JAVA_HOME`, `ANDROID_HOME`, and `NDK_HOME`, then run `npm run android:init` once per checkout.
This generates the Android project and app icons from `public/mark.svg`.
Run `npm run android` to launch the app on a device or `npm run build:android:debug` to build a debug APK.
To distribute a release built with `npm run build:android`, configure
[Android signing](https://v2.tauri.app/distribute/sign/android/).

## License

© 2026 Tergride.

Rocket.Chat Client is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).
Third-party libraries, fonts, and other assets retain their respective licenses.
See [third-party notices](THIRD_PARTY_NOTICES.txt) for license texts, credits, and source links.
Both license files are included in the application packages.
