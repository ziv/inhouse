# Privacy Policy

Effective December 3, 2026

Inhouse is an open-source desktop app, published by Ziv Perry, that downloads
your Gmail to your own computer and lets a language model running on that
computer sort it and answer questions about it.

**The short version: your mail stays on your computer. Inhouse has no server,
and nobody who works on Inhouse can see your mail, your address or anything
else about you.**

This policy covers the builds published on the project's
[Releases page](https://github.com/ziv/inhouse/releases) and the source code in
this repository. A build from anywhere else may behave differently.

## What Inhouse reads from your Google account

Inhouse asks Google for the narrowest access that lets it read mail:

| Permission | What it gives the app |
| --- | --- |
| `https://www.googleapis.com/auth/gmail.messages.readonly` | Reading your messages. The app cannot send, change or delete anything in your mailbox. |
| `openid`, `email` | The address of the account you signed in with |

With that access, the app downloads the messages in the period you choose:
their headers (sender, recipients, subject, dates), their text and HTML, their
Gmail labels, and the names, types and sizes of their attachments. The
attachments themselves are never downloaded.

Signing in happens in your own browser, on Google's pages. The app never sees
your Google password.

## What Inhouse does with it

- **Shows it to you**, in the app's mail screen.
- **Passes it to a language model that runs on your computer**, to answer the
  questions set up in the app (for example a summary, a category, whether a
  reply is needed) and the questions you ask in the conversation. The model is
  a file on your computer. It is not an online service, and it does not learn
  from your mail: reading a message does not change the model.

That is all. Your mail is not used for advertising, not used to build a
profile of you, not used to train or improve any AI model, and not read by any
person other than you.

## Where it is kept

Everything is in one folder on your computer (on macOS,
`~/Library/Application Support/inhouse/`):

- The downloaded mail, the model's answers, and your questions and settings,
  in a database file. **This file is not encrypted.** Anyone, or any program,
  that can read your user's files can read it; so can a backup or sync service
  that copies your home folder.
- The sign-in tokens Google gave the app, encrypted with your system's
  keychain.
- The model files.

How this data is protected, and what it is not protected against, is described
in [SECURITY.md](SECURITY.md).

## What leaves your computer

The app connects to these places and no others:

| Where | Why | What is sent |
| --- | --- | --- |
| Google (`accounts.google.com`, `oauth2.googleapis.com`, `gmail.googleapis.com`) | Signing in, and downloading your mail | The requests needed to sign in and to fetch your messages |
| Hugging Face (`huggingface.co` and the hosts it redirects downloads to) | Downloading the model file you choose | A request for that file. Nothing about your mail or your Google account. |

As with any connection, these services see your IP address. Their own privacy
policies apply to what they receive:
[Google](https://policies.google.com/privacy),
[Hugging Face](https://huggingface.co/privacy).

Inhouse has no telemetry, no crash reporting, no analytics, no update check and
no accounts of its own.

## Sharing

Inhouse does not share, sell or transfer your data to anyone. There is no
server to send it to: the project does not receive your mail, your address,
your tokens or your usage in any form.

## Google's Limited Use requirements

Inhouse's use and transfer to any other app of information received from
Google APIs will adhere to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements.

## Keeping and deleting

Your data is kept on your computer until you remove it. You are in control of
that:

- **Settings → Mailboxes → Disconnect** revokes the app's access at Google and
  deletes that mailbox's mail and answers from your computer.
- **Settings → Mailboxes → Delete all downloaded mail** deletes the mail and
  answers of every mailbox and keeps you signed in.
- **Deleting the data folder** removes everything, including the models.
- You can also withdraw the app's access at any time in
  [your Google Account](https://myaccount.google.com/connections).

Since the project holds none of your data, there is nothing for it to delete
on request and nothing it could hand over to anyone.

## Using your own Google client

The app lets you sign in through a Google Cloud project of your own instead of
the one that comes with a build. Nothing in this policy changes when you do;
the consent page Google shows is then the one you set up.

## Children

Inhouse is not directed at children. It works only with a Google account, and
Google's own age requirements apply to having one.

## Changes to this policy

Changes are made in this file, and its
[history](https://github.com/ziv/inhouse/commits/main/PRIVACY.md) shows every
earlier version. A change that affects how the app treats your Google data
will also be noted in the release that introduces it.

## Contact

Questions about this policy: open an
[issue](https://github.com/ziv/inhouse/issues). Please do not paste real mail
into an issue.

Security problems: report them privately, as described in
[SECURITY.md](SECURITY.md).
