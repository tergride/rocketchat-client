# Rocket.Chat Client

**English** · [Русский](README.ru.md)

An independent Rocket.Chat client for Windows, Linux, macOS, and Android, built with Tauri and Vue.
The app has its own interface and connects through the Rocket.Chat API.

We support only [Tergride’s Rocket.Chat FOSS](https://github.com/tergride/rocketchat-foss).
The current client has been tested with server version `9.1.0-r25`.
You can connect multiple accounts across separate installations of this build.

[Get started](#get-started) · [Sign in and choose a language](#sign-in-and-choose-a-language) · [Workspace services](#workspace-services) · [End-to-end encryption](#end-to-end-encryption) · [Build and test](#build-and-test) · [Android](#android) · [License](#license)

## Get started

We recommend Node.js 24.x. You can also use Node.js 22.x starting at 22.18, or Node.js 26 and later.
Install npm, Rust 1.92 or later, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system.

Run these commands from the repository root.

```sh
npm ci
npm run desktop
```

## Sign in and choose a language

1. Enter your workspace address, such as `https://chat.example.org/team`. External addresses require HTTPS.
2. Enter your username or email and password. To use your organization’s sign-in service, open the dedicated window on desktop or paste a one-time sign-in code or link if your server provides one.
3. Enter a second factor if requested. For organizational sign-in, check the server address and account before confirming.

Desktop sign-in lists the OAuth and CAS services advertised by the server.
If you received a one-time `/login-token/` link and use an authenticator app, enter its code
before submitting the link. You will need a fresh link if verification fails.

Paste an invitation, email verification link, or password reset link on the first screen.
If the server allows registration or guest access to public channels, you can sign up or read messages after the address check.

Choose a language on the sign-in screen or under **Settings → General → Appearance → Interface language**.
**System default** selects Russian on systems set to Russian and English on all other systems.
You can also select **Русский** or **English**. Your choice takes effect immediately across all accounts
on the device and persists after sign-out. Your Rocket.Chat profile language and messages stay unchanged.

**Settings → General → Appearance → Reduce motion** follows the system setting by default.
Choose **On** to reduce motion or **Off** to keep animations enabled regardless of the system setting.
This preference applies to all accounts on the device.

Under **Settings → General → Appearance**, choose Light, Dark, **Graphite** (dark gray),
or **Mist** (light gray). The system option switches between Light and Dark.

On Windows and Linux, hardware acceleration is on by default. Change it under
**Settings → General → Application**, choose **Quit**, then start the app again.

## My profile

Select your name or avatar below the chat list to change availability, edit your status
message, or clear it. Changing availability keeps the message and expiration time.
Select a photo in your profile or next to a message to zoom in.

Open the menu next to your name and select **My profile**. Use **Profile** to edit your photo,
name, username, email, phone numbers, and other account fields. The server controls which
fields you can edit. Use **My status** to set an expiration time. Use **Password** to change
your account password and follow any verification prompts.

Under **Settings → Security**, set up two-factor authentication, sign out other sessions,
manage personal access tokens, or request a data archive. These actions and account deletion
depend on server settings and your permissions.

## Messaging and storage

- In **Search in room**, use **Search filters** to narrow results by sender, mentions, dates, links, location, and file information. You can also type `from:me is:pinned` to find your pinned messages. In encrypted rooms, searching the server requires a separate choice for each query.
- Search the emoji picker by shortcode, such as `:seven:`. The client recognizes standard Rocket.Chat shortcodes locally in messages and reactions.
- The client loads custom emoji and aliases from your workspace. If an image is unavailable, its shortcode stays visible.
- Quotes show the author and an excerpt when available. Select a quote to jump to the original. Messages containing only one to three emoji appear larger.
- Use the arrows above the chat list to go back and forward. Open **…** in the room header for **Room information**, **Mentions**, and **Notification settings**. Available actions depend on room type and permissions.
- Use the formatting toolbar for lists, links, and code blocks. Video recording requires camera and microphone access. After recording, you can discard or send the clip.
- Message drafts stay on this device. Others can see when you type, record audio or video, or upload a file. Turn this off in **Settings → Messages**. Your recording stays on this device until you send it.
- Select a room announcement above the conversation to read the full text. In older Matrix rooms, you can read available history and see the source server when known.
- Once you send a message, the app can queue it for delivery. Before confirming **Prune messages**, review the date range, authors, and deletion options. Pinned messages, threads, and discussions are preserved by default. Including discussions may delete entire discussions, even messages outside the date range.
- In rooms with existing attribute-based access restrictions, the client blocks posting, forwarding, and conversion between rooms and teams.
- Select **New chat → Create team**. Open the team's channels from the room menu. Start a discussion from a message menu or the **Discussions** section.
- Select the parent name beneath a discussion or team channel title to go back. Hidden chats reopen without joining again. A public team you haven’t joined opens in the directory.
- When leaving a team or removing a member, review the list of channels first. Select only the channels the member should leave. The server protects channels where the member is the last owner.
- Set limits for local history and cached attachments under **Settings → Storage**. When signing out, you can separately choose whether to delete local data and whether to reset settings for that account.

## Workspace services

Available actions depend on server settings, your role, and your room permissions.

- Open **Calendar** from the profile menu to manage events and reminders. You can open available call history from earlier call messages.
- Open **Omnichannel** next to the chat list to view the visitor queue. Agents can take, transfer, and close conversations. Supervisors can review history, view reports, and manage the team.
- Select **Administration** in the profile menu to manage users, roles, rooms, and server settings. Sending data to Rocket.Chat Cloud during initial setup requires separate consent.
- When creating a user, the welcome email is optional and requires outgoing mail to be configured. Check your server's template before opting in, since it can include the password you entered.
- When creating or editing a user, you can have the server generate a temporary password. Confirm the recipient's address first. The server sends the password in plain text in a separate email, even when the welcome email is off. The user must change it at sign-in.
- The workspace overview can list server instances. **Statuses** shows the current and peak connection counts. Administrators can resume presence broadcasting if the server allows it.
- In **Server settings**, search for `Assets_` to preview or replace the workspace logos, background, and icons. Review the required format and size before saving. Restoring the original removes the custom image.
- Message cards can display text, tables, and links. When you mention someone outside a private room, review the recipients before sending an invitation or a link.

## Attachments and video

When opening a file, use the × next to its progress indicator to stop the download.
Closing the last viewer also stops an unfinished transfer. Use the save button to keep a separate copy.
Use the arrow keys or swipe to browse photos in a room. In encrypted rooms, you can browse images from local history.

Use the image viewer controls, the mouse wheel, or a pinch gesture to zoom in on images and GIFs.
Click the background to close the viewer at any zoom level. Press `0` to reset the zoom. With manual video downloads, the app shows a server thumbnail,
a frame from an already downloaded video, or a download card.

Hover over a video or tap it to show the playback controls and save button.
Double-click to toggle full screen. The controls hide after a short period of inactivity.
With the player focused, press `Space` or `K` to play or pause, `M` to mute or unmute,
`F` to toggle full screen, and `←` or `→` to skip five seconds.

Open a text attachment in a chat, thread, or the room's **Files** panel to read it without saving a copy.
The viewer supports logs, CSV, JSON, XML, configuration files, source code, and other text formats.
You can toggle line wrapping. The viewer recognizes UTF-8 and UTF-16 with a byte order mark.
For files without a mark, it tries UTF-8 first and detects Windows-1251 when the text looks like Cyrillic.
Use the encoding menu to correct the choice.

Markdown offers a formatted preview and a source view. HTML and scripts remain plain text.
The viewer skips external images and displays up to 2 MiB of text. Saving preserves the entire original file.

## End-to-end encryption

In private rooms, the client follows the server's end-to-end encryption (E2EE) settings.
Open **Room menu → End-to-end encryption** to exchange keys.

- **Messages.** You can read unencrypted messages without a key. If the server disables E2EE, a warning appears in the room. When E2EE is on and the room key is missing, sending unencrypted text requires explicit approval in that chat and permission from the server. Your choice expires when you change chats or receive the key. Sending this way requires a connection.
- **Attachments.** If the server disables file encryption and allows unencrypted attachments, a warning appears above the message box. The client sends files, voice messages, and videos without E2EE and sends the caption as a separate encrypted message. If the server forbids unencrypted attachments, the client blocks the upload.
- **Mentions.** When the server enables mentions in encrypted rooms, typing `@` or `#` shows which usernames and channel names the server will receive for notifications.

## Background operation and notifications

Open **Settings** from the profile menu next to your name or press `Ctrl+,` (`⌘+,` on macOS).
Under **General**, choose **Appearance**, **Messages**, **Auto-download**, or **Application**.
Press `Ctrl+R` (`⌘+R` on macOS) or `F5` to refresh the current chat.
`Ctrl+Shift+R` (`⌘+Shift+R` on macOS) reloads the interface and reconnects saved accounts.
Save changes in open forms first.

On desktop, launching the app again brings the existing window to the front.
Under **Settings → General → Application**, you can choose to minimize the app to the system tray when closing the window.
On Linux, this option requires a system tray indicator. Choose **Quit** from the profile or tray menu to exit while staying signed in.
Saving a session on Linux requires an unlocked Secret Service.

Notifications rely on an active connection to the server. Check delivery under
**Settings → Notifications**. A configured server push gateway alone does not deliver
notifications to this app while it is closed.
On Windows, use the installed app for [system notifications](https://v2.tauri.app/plugin/notification/).
Click a notification while it is on screen to open the room.
On Android, you can keep the connection open in the background. Notifications stop if Android stops the app.

On Windows, signing out removes that account's notifications, including those delivered
before a restart. Other accounts keep their notifications. Older builds did not group
notifications by account. You can dismiss those entries manually in Notification Center.

## Updates

Go to **Settings → General → Application → App updates** to check manually, turn off automatic checks,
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
| `npm run dev` | Serves the interface through Vite. Development mode allows access to a local test API |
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
