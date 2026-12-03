# Terms of Service

Effective December 3, 2026

Inhouse is an open-source desktop app, published by Ziv Perry, that downloads
your Gmail to your own computer and lets a language model running on that
computer sort it and answer questions about it.

These terms apply when you use a build from the project's
[Releases page](https://github.com/ziv/inhouse/releases), and in particular
when you sign in to Google through the Google client that comes with it. By
using the app you agree to them. If you do not agree, do not use it.

## The software

The source code is published under the [MIT License](LICENSE). You may use,
copy, change and share it as that license allows, and nothing here takes those
rights away.

Inhouse is free of charge. It is a project in early development, maintained in
spare time. There is no promise of support, of fixes, of future versions, or
that it will keep working. The app does not update itself.

## Your Google account

- Connect only mailboxes that are yours, or that you are allowed to read.
- Your use of Gmail stays subject to
  [Google's Terms of Service](https://policies.google.com/terms). Inhouse is
  not made, endorsed or supported by Google.
- The app asks Google for read-only access to your messages. It cannot send,
  change or delete mail. What it does with what it reads is described in the
  [Privacy Policy](PRIVACY.md).
- You can withdraw the app's access at any time: in the app (Settings →
  Mailboxes → Disconnect) or in
  [your Google Account](https://myaccount.google.com/connections).

## The Google client that comes with a build

A published build signs in to Google through a Google Cloud project that
belongs to the publisher. It is shared by everyone who uses the build.

- Google limits how many people can use it, and may show a warning page during
  sign-in. Sign-in through it may be refused, may stop working, or may be
  withdrawn, at any time and without notice.
- Use it only to sign in to your own mailbox from Inhouse. Do not take it out
  of the app to use in other software, and do not use it in a way that breaks
  Google's rules or uses up what Google allows the project.
- You can always enter a Google client of your own on the connect screen
  instead. The [README](README.md#google-cloud-setup) explains how.

## Your data is your responsibility

Your mail is kept on your computer, in a database file that is **not
encrypted**. Keeping that computer, its backups and its user account safe is
up to you. [SECURITY.md](SECURITY.md) says what the app protects and what it
does not.

The project holds no copy of your data and cannot recover anything you delete
or lose.

## The model's answers

The summaries, categories, dates, amounts and replies in Inhouse are produced
by a language model. They can be wrong, incomplete or misleading, and the
content of a message can steer them. They are not legal, financial, medical or
any other professional advice. Check the message itself before acting on
anything that matters, such as a payment or a deadline.

## Other people's software and services

The language models you download come from their own makers, under their own
licenses, which are shown on each model's page. Hugging Face, which serves the
model files, and Google have their own terms. You are responsible for
following them.

## No warranty

Inhouse is provided "as is", without warranty of any kind, express or implied,
including the warranties of merchantability, fitness for a particular purpose
and non-infringement.

## Limit of liability

To the fullest extent the law allows, the authors and contributors are not
liable for any claim, damages or other liability arising from the app or from
using it. That includes lost or exposed data, a missed message, payment or
deadline, and decisions made on the strength of the model's answers.

Some places do not allow some of these limits. Where that is so, they apply
only as far as the law there permits.

## Stopping

You can stop using Inhouse at any time. To remove your data, follow
[Removing your data](SECURITY.md#removing-your-data).

## Changes to these terms

Changes are made in this file, and its
[history](https://github.com/ziv/inhouse/commits/main/TERMS.md) shows every
earlier version. Using a build published after a change means agreeing to the
terms as they stand then.

## Contact

Questions about these terms: open an
[issue](https://github.com/ziv/inhouse/issues).
