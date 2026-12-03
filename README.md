# Inhouse

A desktop mail reader that sorts your Gmail with a language model running on
your own computer.

Inhouse downloads your mail to a local database, asks a small local model a
few questions about every message, and then lets you filter, read and ask
questions about your mail using the answers. It comes with six questions (what
kind of mail it is, whether you have to do something, by when, how much money
it is about, how important it is, and a one-line summary), and you can change
them, remove them or add your own.

Your mail is read from Gmail and stays on your computer. No mail text is sent
to any AI service: the model is a file on your disk and runs in a local process.

**Status: early development.** It has been used on macOS with Apple Silicon and
on nothing else so far. Builds for that platform, when one has been published,
are on the [Releases](https://github.com/ziv/inhouse/releases) page; otherwise
run it from source.

## Contents

- [What it does today](#what-it-does-today)
- [What it does not do](#what-it-does-not-do)
- [What the model is asked](#what-the-model-is-asked)
- [Changing the questions](#changing-the-questions)
- [Requirements](#requirements)
- [Google Cloud setup](#google-cloud-setup)
- [Run it from source](#run-it-from-source)
- [Packaging a build](#packaging-a-build)
- [Models](#models)
- [Where your data lives](#where-your-data-lives)
- [Speed and limits](#speed-and-limits)
- [Feature requests and bug reports](#feature-requests-and-bug-reports)
- [Project layout](#project-layout)
- [Security](#security)
- [Privacy and terms](#privacy-and-terms)
- [License](#license)

## What it does today

The app walks you through three setup steps and then opens on three screens.

**Setup**

1. **Connect Gmail.** Sign-in happens in your own browser, with Google's
   sign-in page. Inhouse asks for read-only access to messages and nothing else
   (see [the scope](#the-scope-inhouse-asks-for)).
2. **Choose a model.** Inhouse looks at your computer's memory and processor,
   recommends one of five models, and downloads the one you pick. The download
   can be interrupted and continued, and the file is checked against a known
   SHA-256 before it is used.
3. **Choose how far back to go.** Last day, week, month, year, ten years, or
   everything. Inhouse then downloads those messages in the background. The
   download can be paused, and it carries on where it stopped after a restart.

**Mail screen**

- A list of your downloaded mail, newest first, that loads more as you scroll.
  Each line shows the sender, the subject, the model's summary and its answers.
  The button at the end of the bar above it gets the mail that arrived since
  the last download, from every mailbox.
- Filters in a panel beside the list, which can be hidden, on everything that
  is known about a message:
  - text (searches subject, sender, recipients, Gmail's preview snippet and the
    model's summary)
  - sender
  - Gmail's own labels: Inbox, Sent, Unread, Starred, Important, and the
    Primary / Promotions / Social / Updates / Forums tabs
  - the model's answers, one filter for each question: the possible answers of
    a question with a list of them, "has a deadline", "has an amount", and so
    on for the questions you add
  - date range, has attachments
- A reader. Clicking a message opens it in place of the list; Back, the close
  button or Esc returns to the list at the same message, and two arrows step to
  the newer and the older message. HTML mail is shown as sent, in a sandbox
  with remote images and scripts blocked; a plain-text view is one click away.
  The model's answers for the open message are shown above it. Links open in
  your browser.
- A conversation area under the list where you ask the local model about the
  mail that the current filter shows, and about the open message. Counts and
  sums of money are computed by the app, not guessed by the model. Drag the
  line above it to change its height; while a message is open and nothing has
  been asked yet, it shrinks to a strip to leave the message more room.

**Status screen**

- Progress of the mail download and of the analysis, with pause and resume.
- How many messages got each answer, for the questions you chose to count, and
  the latest answers.

**Settings screen**

- **Questions**: what the model is asked about every message. See
  [Changing the questions](#changing-the-questions).
- **Prompt**: the opening instructions, how much of a message the model reads,
  and the exact text it is given, shown as you edit.
- **Try it**: runs the questions you are editing on a few recent messages and
  shows the answers next to the stored ones, without saving anything.
- **Conversation**: the instructions for the conversation area and how much it
  may read and write.
- **Model**: download another model, switch to it, or delete a model file.
- **Mailboxes**: for each mailbox, get the mail that arrived since the last
  download, or get older mail by choosing a period that reaches further back;
  mail already downloaded is kept and not downloaded again. Connect another
  Gmail mailbox, or disconnect one. Disconnecting revokes Inhouse's access at
  Google and deletes that mailbox's mail and answers from the computer.
  Disconnecting the last one brings back the setup steps.
  **Delete all downloaded mail** removes every message and every answer for
  all mailboxes and keeps the mailboxes connected, the questions and the model;
  Inhouse then asks again how far back to read.
- **Appearance**: light, dark, or the same as the computer, and one of seven
  colours for the window. The button at the top right of the window switches
  between light and dark as well.

## What it does not do

Knowing this is useful before you ask for something.

- **It never changes your mailbox.** No sending, replying, archiving, deleting,
  labelling or marking as read. The access it asks Google for does not allow
  any of these.
- **New mail does not arrive by itself.** Inhouse downloads when you ask: the
  button above the list, the Status screen, or Settings → Mailboxes. It does
  not check Gmail in the background.
- **What changes in Gmail later is not followed.** A message you delete, read
  or star in Gmail after it was downloaded stays here as it was.
- **No search inside the full text** of messages. The text filter covers the
  fields listed above.
- **No labels you created yourself.** Only Gmail's built-in labels are shown.
  Reading the names of your own labels needs a wider permission than Inhouse
  asks for.
- **Attachments are listed, not opened.** You see file names and sizes. The
  files are not downloaded.
- **Gmail only.** No Outlook, IMAP or other providers.
- **No automatic updates.** A newer build has to be downloaded by hand.
- **Not tested on Windows, Linux or Intel Macs.**

## What the model is asked

Out of the box, every received message gets these six answers. They are what
you filter on.

| Question | Answers |
| --- | --- |
| `category` | `personal`, `work`, `transaction`, `bill`, `account`, `newsletter`, `promotion`, `social`, `other` |
| `action` | `reply` (a person is waiting for an answer), `do` (pay, sign, confirm, book, fill in), `read`, `none` |
| `deadline` | A date, only when the message gives one |
| `amount` | A sum of money and its currency, when the message is about one |
| `importance` | `low`, `normal`, `high` |
| `summary` | One short sentence, in Hebrew for Hebrew mail and in English otherwise |

What the model reads for each message: your address, the date, sender,
recipients, subject, a few hints (sent in bulk, which Gmail tab, attachment
names) and roughly the first 600 tokens of the cleaned text. Links, quoted
replies and invisible padding are removed first.

Drafts, chat transcripts and mail you sent are stored but not analyzed.

The built-in questions and their wording are in
[src/shared/default-definition.ts](src/shared/default-definition.ts). The text
the model is given is put together from them in
[src/main/analysis/compile.ts](src/main/analysis/compile.ts), and Settings →
Prompt shows it in full.

## Changing the questions

Settings → Questions is where the questions are edited. Nothing changes until
you press Save.

A question has a name, a sentence telling the model what to answer, and one of
six kinds of answer:

| Kind | The answer |
| --- | --- |
| One of a list | Exactly one of the answers you list. Each has a name, an optional note on when to choose it, and a colour. |
| Free text | A short text, up to a length you set, in the language of the message, in English or in Hebrew |
| A date | A date, or nothing |
| A sum of money | An amount and its currency, or nothing |
| A number | A number, or nothing |
| Yes or no | Yes or no |

Names and answers can be in any language. Up to 12 questions can be asked at
once; a question can be turned off without deleting it. For each question you
also choose where its answer shows: in the mail list, in the counts on the
Status screen, and in what the conversation is given.

Next to the questions you can change the opening instructions, how much of a
message the model reads, which hints it gets, and which mail is skipped. The
settings screen shows how long one message is expected to take with the
questions as they are.

**Saving can delete every answer.** The answers were given to the old
questions, so when what the model is asked changes, Inhouse deletes all of them
and analyzes the mail again from the start. There is no partial update. The
save bar says which it will be before you press Save, and a deleting save asks
you to confirm.

| Change | Answers |
| --- | --- |
| A question's name, wording or kind; an answer's name or note; adding, removing or reordering answers | Deleted |
| Adding, removing, reordering, or turning a question on or off | Deleted |
| The instructions, how much text is read, the hints, which mail is skipped | Deleted |
| Switching to another model | Deleted |
| Where an answer shows, an answer's colour, hiding an answer from the list | Kept |
| Editing, adding or removing a question that is turned off | Kept |
| The conversation settings | Kept |

Analyzing again takes as long as the first time: about 5 seconds a message on
the computer described under [Speed and limits](#speed-and-limits). *Try it*
is there so you can see what a change does on a few messages before paying
that price.

**Export** writes the questions to a JSON file, and **Import** reads one into
the editor, where it still has to be saved. The file holds the questions and
settings only, no mail and no answers. **Built-in questions** puts the original
six back.

## Requirements

To use a downloaded build:

- **A Google account with Gmail**, the one whose mail you want to read.
- **Memory and disk for a model**: at least 8 GB of memory and about 3 GB of
  free disk for the smallest one. See [Models](#models).
- **macOS on Apple Silicon.** It is the only platform builds are made for.

To run it from source, also:

- **Node.js** 22.12 or later (20.19 or later also works), with npm.
- **A Google Cloud project** with your own OAuth client. It is free, and the
  setup is described [below](#google-cloud-setup).

### Which Google client sign-in goes through

Signing in to Google always goes through a Google Cloud "OAuth client", which
tells Google which app is asking.

- **A downloaded build comes with one**, so there is nothing to set up. That
  client has not been verified by Google: sign-in shows a "Google hasn't
  verified this app" page, and Google limits how many people can use it.
- **You can use your own instead.** On the connect screen, choose
  *Use your own Google client* and enter the client ID and secret from the
  setup below. Do this if sign-in with the built-in one is refused, or if you
  would rather not depend on someone else's Google project.
- **From source there is no built-in one** unless you put yours in `.env`.

The client can be changed only while no mailbox is connected, because a
mailbox's sign-in works only with the client it was made through.

## Google Cloud setup

This is needed when you run from source, or when you want a downloaded build to
sign in through your own client. You do it once. It takes about ten minutes in the
[Google Cloud console](https://console.cloud.google.com/). Google renames the
pages in this area from time to time, so the names below may differ slightly.

1. **Create a project.** Any name will do.
2. **Enable the Gmail API** for the project: APIs & Services → Library →
   Gmail API → Enable.
3. **Set up the OAuth consent screen** (also called Google Auth Platform):
   - User type: **External**.
   - Fill in an app name and your email address where asked.
   - Leave the publishing status at **Testing**.
   - Under **Test users** (Audience), add the Gmail address you are going to
     connect. In Testing, only the addresses listed here can sign in.
4. **Add the scope** (Data Access → Add or remove scopes):
   `https://www.googleapis.com/auth/gmail.messages.readonly`
5. **Create the OAuth client**: Clients → Create client → Application type
   **Desktop app**. Copy the client ID and the client secret.
6. **Give them to Inhouse**, in one of two ways:
   - *In the app:* on the connect screen, choose *Use your own Google client*
     and enter the two values. They are kept on your computer, the secret
     encrypted.
   - *From source:* in the project folder, copy `.env.example` to `.env` and
     fill in the two values. They are then compiled into what you build.

     ```
     MAIN_VITE_GOOGLE_CLIENT_ID=...
     MAIN_VITE_GOOGLE_CLIENT_SECRET=...
     ```

     `.env` is ignored by git. Do not commit it.

### The scope Inhouse asks for

| Scope | What it allows | Why |
| --- | --- | --- |
| `https://www.googleapis.com/auth/gmail.messages.readonly` | Reading messages. Nothing can be sent, changed or deleted. | Downloading your mail |
| `openid`, `email` | Learning the address of the account that signed in | Showing which mailbox is connected |

That is the whole list. It is deliberately the narrowest access that lets the
app read mail.

### Things to know about Testing mode

- Google shows a "Google hasn't verified this app" page during sign-in. That is
  expected for a client you created yourself; choose to continue.
- Google ends the sign-in of an app in Testing after **7 days**. When that
  happens, connect the mailbox again. Your downloaded mail is kept.
- Publishing the app to everyone would require Google's verification for
  access to Gmail. For personal use, Testing is enough.

## Run it from source

```bash
npm install
```

```bash
npm run dev
```

`npm run dev` opens the app with live reload. To build it and run the built
version:

```bash
npm run build
```

```bash
npm start
```

`npm run typecheck` checks the types without building.

```bash
npm test
```

runs the tests. They use made-up mail and a stand-in for the model, need no
Google account, and finish in a few seconds.

```bash
npm run eval
```

runs the built-in questions on the made-up messages in
[tests/fixtures/mail.ts](tests/fixtures/mail.ts) with the real model you
downloaded, and prints how often the answers match what a careful reader would
say. It takes a couple of minutes and is the way to check a change to the
wording or to the way the prompt is put together.

## Packaging a build

For making a build that others can download. macOS on Apple Silicon only.

```bash
npm run dist:mac
```

This builds the app and packages it into `dist/` as a `.dmg` and a `.zip`,
signed with the "Developer ID Application" certificate in your keychain.

```bash
npm run release:mac
```

The same, and it also sends the app to Apple for notarization, so that macOS
opens it without a warning. It expects notarization credentials saved in the
keychain under the name `inhouse-notary`:

```bash
xcrun notarytool store-credentials "inhouse-notary" --apple-id "YOUR_APPLE_ID" --team-id "YOUR_TEAM_ID"
```

Things to know before handing a build to someone:

- **The Google client in your `.env` is compiled into the build**, and anyone
  who has the build can read it out. That is how desktop apps work with Google,
  but it means the build signs people in through *your* Google Cloud project.
  Build without a `.env` to make a build that asks each person for their own.
- **Without a Developer ID certificate** the build is not signed in a way macOS
  accepts from a download, and people will have to override Gatekeeper to open
  it.
- Packaging settings are in [electron-builder.yml](electron-builder.yml).
- The app's icon is drawn in [build/icon.svg](build/icon.svg). After changing
  it, make `build/icon.png` from it at 1024 by 1024 (any SVG tool will do, for
  example `inkscape build/icon.svg --export-type=png --export-filename=build/icon.png -w 1024 -h 1024`)
  and `build/icon.icns` from that with macOS's `sips` and `iconutil`.

## Models

Models are GGUF files downloaded from [Hugging Face](https://huggingface.co/),
each pinned to an exact revision and checksum. The app recommends one from your
computer's memory; you can pick another.

| Model | Download | Suggested memory |
| --- | --- | --- |
| Qwen 3.5 4B | 3.0 GB | 8 GB |
| Qwen 3.5 9B | 5.7 GB | 16 GB |
| Gemma 4 E2B | 3.3 GB | 8 GB |
| Gemma 4 E4B | 5.2 GB | 16 GB |
| Gemma 4 12B | 7.0 GB | 24 GB |

The model runs through [node-llama-cpp](https://node-llama-cpp.withcat.ai/) in
a process of its own, and is unloaded after a few idle minutes.

More than one model can be on disk, and Settings → Model switches between
them. Another model answers differently, so switching deletes every answer and
the mail is analyzed again; the app asks first. Downloading a model does not
switch to it.

So far only Qwen 3.5 9B has been used for real work. The others download and
are expected to work, but their answers have not been checked.

Each model comes with its maker's license, which is shown on its Hugging Face
page.

## Where your data lives

Everything is in one folder:

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/inhouse/` |
| Windows | `%APPDATA%\inhouse\` |
| Linux | `~/.config/inhouse/` |

| File | Contents |
| --- | --- |
| `mail.sqlite` | Your downloaded mail, the model's answers, and your questions and settings. **Not encrypted.** |
| `accounts.json` | The connected mailboxes and their sign-in tokens, encrypted with your system's keychain |
| `google-client.json` | Your own Google client, if you entered one; the secret is encrypted the same way |
| `models/` | The downloaded model files |

The look of the window (light or dark, its colour, the height of the
conversation area) is kept with the window's own settings in the same folder.

To remove everything, disconnect the mailboxes in Settings → Mailboxes and
delete the folder.

The only places Inhouse connects to are Google (sign-in and the Gmail API) and
Hugging Face (downloading the model). There is no telemetry and no server of
ours. More in [SECURITY.md](SECURITY.md).

## Speed and limits

Measured on a MacBook Pro with an M3 Pro and 36 GB of memory, with Qwen 3.5 9B:

- **Download:** about 90 messages a minute. This is Gmail's limit, not the
  computer's: Google allows each user about 100 full messages a minute.
  10,000 messages take close to two hours.
- **Analysis:** about 5 seconds a message with the built-in questions, so
  about 12 a minute. 10,000 messages take around 14 hours. It runs in the
  background, newest mail first, and can be paused and continued at any time.
  More questions and longer answers take longer.
- **Questions:** a few seconds until the answer starts (plus about 10 seconds
  if the model has to be loaded first), and 20 to 35 seconds for a full answer.
  The model reads the newest messages that the filter shows, as many as fit
  (usually 60 to 100), each as one line of sender, date, answers and summary.
  The counts and totals it is given cover all of them.

Known rough edges:

- The model's answers are not always right. Hebrew summaries are readable but
  have small grammar mistakes, relative dates ("by Thursday") are sometimes off
  by a day, and the line between `read` and `none` is not stable.
- The list shows mail as it is downloaded only while you are at its top, and
  does not show new answers as they are given; getting new mail or changing a
  filter reads it again.

## Feature requests and bug reports

Open an [issue](https://github.com/ziv/inhouse/issues). A request is easiest to
act on when it says:

1. **What you were trying to do**, in terms of your mail. "Find every bill I
   have not paid this month" says more than "add a paid filter".
2. **What Inhouse does today**, and where it fell short. Name the screen and
   the filter or field involved.
3. **What you expected to see instead.**
4. **Which part it touches**, if you know:
   - *what is downloaded* (for example new mail, attachments)
   - *what the model is asked*. You can change the questions yourself in
     Settings, so say what the editor would not let you do, or attach the file
     from Settings → Questions → Export if the built-in questions should change
   - *filtering and reading*
   - *the conversation with the model*
   - *setup* (connection, models, platforms)
5. For a bug: your system, the model you chose, and what you did just before.

Two things to keep in mind:

- A request that needs **wider access to Gmail** (your own labels, marking as
  read, archiving, sending) is a bigger decision than it looks, because it
  changes what everyone who runs the app has to grant. Please say so openly in
  the request.
- **Do not paste real mail** into an issue. Describe the message, or write a
  made-up one that shows the same thing.

Security problems do not belong in public issues; see
[SECURITY.md](SECURITY.md).

## Project layout

Electron, TypeScript and Solid. The main process does all the work; the window
only shows it.

```
src/
  shared/            Types shared by both sides; the questions and their rules
  main/              Main process
    providers/gmail/   Sign-in and the Gmail API client
    accounts/          Connected mailboxes and their encrypted tokens
    models/            Model list, hardware check, download
    mail/              Download to SQLite; queries for the mail screen
    analysis/          Turning the questions into a prompt and an answer
                       format, the queue, the model process, chat
    db/                Database schema and migrations
  preload/           The narrow bridge between the window and the main process
  renderer/          The window: setup steps, mail, status and settings screens
tests/               Tests, with made-up mail in tests/fixtures
scripts/eval.ts      Runs the questions on the made-up mail with the real model
docs/specs/          Design documents
```

## Security

See [SECURITY.md](SECURITY.md) for what is stored, what protects it, what does
not, and how to report a problem.

## Privacy and terms

- [Privacy Policy](PRIVACY.md): what Inhouse reads from your Google account,
  what it does with it, and where it is kept. In short, your mail stays on
  your computer.
- [Terms of Service](TERMS.md): the terms for using a published build and the
  Google client that comes with it.

## License

[MIT](LICENSE)

The window's typeface is [Rubik](https://fonts.google.com/specimen/Rubik),
under the SIL Open Font License 1.1. It is packaged with the app from the
`@fontsource-variable/rubik` package, so nothing is fetched for it when the
app runs. Its licence is in
[src/renderer/public/licenses/Rubik-OFL.txt](src/renderer/public/licenses/Rubik-OFL.txt)
and goes into every build.
