# Spec: user-defined analysis and settings

Status: **built.** Phases 0 to 8 of section 11 are done. Where the build
differs from the first draft of this document, the text below describes the
build; section 13 lists what was checked and what was not.

## 1. Summary

Today Inhouse asks the model six fixed questions about every message. The
questions, their allowed answers and the wording of the prompt are written into
the code, and the database has one column per answer.

This change makes all of that data that the person using the app can edit:
which questions are asked, what kind of answer each one takes, which values a
question may be answered with (any number of them), and the wording the model
reads. The rest of the app (filters, the message list, the reader, the
conversation with the model, the status screen) stops knowing about "category"
or "deadline" and works from whatever questions are defined.

The rule for existing answers is **all or nothing**: any change to what the
model is asked deletes every stored answer, and the whole mailbox is analysed
again. The app says so before the change is saved, with how many messages that
is and how long it takes.

The same Settings screen also gets the conversation's settings, changing the
model, and removing and adding mailboxes.

## 2. Goals and non-goals

### Goals

1. A person can add, edit, reorder, turn off and delete questions ("fields").
2. For a field with a closed list of answers, they can define the list: any
   number of values, each with a name and an explanation for the model.
3. They can edit the wording the model reads: the opening instructions, the
   question of each field, the explanation of each value.
4. They can try a change on a few real messages **before** saving it, because
   saving it throws away hours of work.
5. Before a change that deletes the answers is saved, the app says exactly
   what will happen and how long the redo takes. Nothing is deleted without
   that confirmation.
6. A fresh install behaves as it does today: the current six questions ship as
   the default definition, and "Reset to defaults" brings them back.
7. Existing answers survive the upgrade to this version.
8. Conversation settings, the model, and the connected mailboxes are managed
   from the same screen.

### Non-goals (for this change)

- Keeping some answers when a question changes. Deliberately not done.
- A history of earlier definitions. Export and import cover keeping a copy.
- More than one definition at a time (profiles, one per mailbox).
- Several values for one question on the same message (section 12, note 4).
- Fields that depend on other fields ("ask this only for bills").
- Editing the answer format itself. The app owns the format; that is what makes
  answers parseable.
- The visual redesign. This spec fixes what the settings screen contains, not
  how it looks.

## 3. Terms

| Term | Meaning |
| --- | --- |
| **Definition** | Everything the person can edit about the analysis: the opening instructions, the input settings and the list of fields. There is exactly one. |
| **Field** | One question, with a type. `category` and `deadline` are fields of the default definition. |
| **Option** | One allowed value of a choice field. |
| **Fingerprint** | A short hash of everything in the definition that the model reads or writes. If it changes, the stored answers no longer belong to the definition. |
| **Draft** | The definition as it is being edited in the Settings screen, before it is saved. |

## 4. The definition

### 4.1 Shape

One JSON document. TypeScript, in `src/shared/schema.ts`:

```ts
interface Definition {
  /** Opening instructions: who the model is and how to judge. Editable. */
  instructions: string
  input: InputSettings
  fields: Field[]            // in the order they are asked
  display: DisplaySettings   // never read by the model
}

interface InputSettings {
  /** How much of the message text the model reads. Today 600. */
  bodyTokens: number
  /** Which hints are offered: bulk mail, Gmail tab, starred, attachment names. */
  hints: { bulk: boolean; gmailTab: boolean; starred: boolean; attachments: boolean }
  /** Mail that is stored but not asked about. Today all three are skipped. */
  skip: { drafts: boolean; sent: boolean; chats: boolean }
}

type Field = ChoiceField | TextField | DateField | MoneyField | NumberField | YesNoField

interface FieldBase {
  /** Stable, generated once, never shown or edited. Answers are stored under it. */
  id: string
  /** Shown in the app and written in the prompt. Any language. */
  name: string
  /** What the model is told about this field. */
  question: string
  /** A field that is off is kept in the definition but not asked. */
  enabled: boolean
}

interface ChoiceField extends FieldBase {
  type: 'choice'
  options: Option[]          // at least 2
}
interface Option {
  id: string                 // stable, generated
  name: string               // what the model writes and the app shows
  /** When to choose it. Read by the model. May be empty. */
  hint: string
  color: 'gray' | 'blue' | 'green' | 'amber' | 'red' | 'purple'   // display only
  /** Not shown as a chip, for a value that means "nothing to see". Display only. */
  quiet: boolean
}

interface TextField extends FieldBase {
  type: 'text'
  maxChars: number
  /** 'match' writes in the language of the message (today's behaviour). */
  language: 'match' | 'english' | 'hebrew'
}
interface DateField extends FieldBase {
  type: 'date'
  /** Drop a date earlier than the message itself (today's rule for deadlines). */
  notBeforeMessage: boolean
}
interface MoneyField extends FieldBase { type: 'money' }
interface NumberField extends FieldBase { type: 'number' }
interface YesNoField extends FieldBase { type: 'yesno' }

interface DisplaySettings {
  /** The text field shown as the second line of a list row. */
  listSummary: string | null
  /** Fields shown as chips in a list row, in order. */
  listChips: string[]
  /** Choice fields counted on the status screen. */
  tallies: string[]
  /** Fields written into the one-line description the chat model reads. */
  chat: string[]
}
```

Date, money and number fields can always be answered `none`. A choice field has
no implicit "none"; if the person wants one they add an option for it, the way
`action` has `none` today.

### 4.2 Limits

Enforced when saving, in one validator used by both the window and the main
process:

| Limit | Value | Why |
| --- | --- | --- |
| Enabled fields | 1 to 12 | Every field adds reading and writing time to every message |
| Fields in all, on or off | up to 40 | So the definition cannot grow without bound |
| Options per choice field | 2 to 24 | Same |
| Field name | 1 to 40 characters, one line, no `:` | It is a key in the answer format |
| Option name | 1 to 40 characters, one line, unique in its field ignoring case | The model writes it; the app matches it |
| Question, hint | up to 400 characters | Prompt length |
| Instructions | up to 1,500 characters | Prompt length |
| The assembled instructions | up to 6,000 characters | Prompt length |
| Length of a text answer | 20 to 400 characters | Writing time |
| `bodyTokens` | 200 to 1,500 | Speed and context size |

The settings screen shows an estimate of the cost of the definition as it is
edited: prompt tokens, answer tokens and the resulting seconds per message,
from the measured speed of the current run when there is one.

### 4.3 What deletes the answers

The **fingerprint** is SHA-256 over a canonical JSON of:

- the app's own template version (bumped in code when the fixed parts of the
  prompt or the answer format change),
- `instructions` and `input`,
- the **enabled** fields, **in order**: `type`, `name`, `question`, type
  settings, and for a choice field its options in order (`id`, `name`, `hint`).

The stored answers carry a **key**: the fingerprint they were given under and
the id of the model that gave them (`<fingerprint>:<model id>`). Whenever the
key of the current definition and model differs from it, all answers are
deleted and analysis starts over. The rule is one pure function, `settle()` in
`src/main/analysis/belonging.ts`, with three outcomes:

| Outcome | When |
| --- | --- |
| keep | The key is the same |
| adopt | The answers have no key yet (they come from before this change), or they were given while no model was recorded. They are kept and given the current key. |
| delete | Anything else |

While no model is installed, the model on record stays in the key. So a model
file that goes missing deletes nothing; installing a *different* model does.

| Change | Effect |
| --- | --- |
| Colour of an option, hiding it from the list (`quiet`); anything under `display` | Nothing. Saved at once. |
| Editing, adding or deleting a field that is turned off | Nothing. Saved at once. |
| Question, name or type settings of an enabled field | **All answers deleted** |
| Adding, removing, renaming or reordering options; editing a hint | **All answers deleted** |
| Adding or deleting an enabled field; turning a field on or off | **All answers deleted** |
| Reordering fields | **All answers deleted** (the model writes its answers in order, and each is written after the ones before it) |
| Instructions or input settings | **All answers deleted** |
| Changing the model (section 9.2) | **All answers deleted** |
| An app update with a changed template | **All answers deleted**, after a notice at startup |

Where a field appears on screen (list chips, their order, the list line, the
tallies) is under `display`, so arranging the screen costs nothing.

### 4.4 The default definition

The six current fields, with ids `summary`, `category`, `action`, `deadline`,
`amount`, `importance` and option ids equal to today's values (`personal`,
`work`, …). Wording is taken from today's prompt. `display` reproduces today's
screens: summary as the list line, category and action as chips, category
tallied, all fields in the chat line.

## 5. Prompt, grammar and parsing

All three are generated from the definition by one module,
`src/main/analysis/compile.ts`, as a `CompiledDefinition`:

```ts
interface CompiledDefinition {
  definition: Definition
  fingerprint: string
  system: string                       // instructions + generated format section
  format: AnswerFormat                 // { grammar (GBNF), maxTokens, bodyTokens }
  skipReason(message): string | null
  buildPrompt(message, ownerEmail): Prompt
  parse(text: string, sentAt: number | null): Answers | null
}
```

- **System prompt** = the editable `instructions`, then a section the app
  writes: `answer in exactly this form`, and for each enabled field its name,
  its question and, for a choice field, one line per option (`name - hint`).
  The person edits the parts; the app assembles them. The settings screen shows
  the assembled result read-only.
- **Answer format** stays as it is: one `name: value` line per field, in field
  order. (JSON was rejected earlier because Hebrew abbreviations such as ש"ח
  contain a double quote.)
- **Grammar**: one rule per field, by type:

  | Type | Rule |
  | --- | --- |
  | choice | one of the option names, as string literals |
  | text | `[^\n\r]{1,maxChars}` |
  | date | `"none"` or `YYYY-MM-DD` |
  | money | `"none"` or a number and a three-letter code |
  | number | `"none"` or a number |
  | yesno | `"yes"` or `"no"` |

  Names go into the grammar as literals, so they must be escaped (`\`, `"`),
  and the escaping must be tested with Hebrew, quotes and punctuation.
- **Parsing** is by line prefix in field order, not by splitting on `: `, so a
  free-text answer that contains another field's name cannot confuse it.
  Per-type checks carry over from the old `format.ts` (real calendar dates,
  the not-before-message rule, currency aliases, positive amounts).
- The head of the prompt (owner, date, calendar line, sender, subject, notes)
  is unchanged, except that the notes follow `input.hints` and the
  "Write … in Hebrew/English" line is written per text field from its
  `language` setting.

The answer format travels with every `ask` to the model process. The process
keeps the grammar objects it has built, by grammar text (the last four), so a
grammar is built once and a "try" with a draft does not disturb the saved one.
There is no separate step that could be forgotten or arrive out of order,
which is why this replaced the `configure` request of the first draft.

## 6. Data model

### 6.1 Tables (migration 3)

```sql
-- One row per message the model has been through.
CREATE TABLE analysis_runs (
  account_id   TEXT NOT NULL,
  message_id   TEXT NOT NULL,
  status       TEXT NOT NULL,          -- done | skipped | failed
  model_id     TEXT,
  analyzed_at  INTEGER NOT NULL,
  duration_ms  INTEGER,
  note         TEXT,
  PRIMARY KEY (account_id, message_id)
);
CREATE INDEX analysis_runs_status ON analysis_runs (status);
CREATE INDEX analysis_runs_recent ON analysis_runs (analyzed_at) WHERE status = 'done';

-- One row per answer. An answer of "none" has no row.
CREATE TABLE analysis_values (
  account_id     TEXT NOT NULL,
  message_id     TEXT NOT NULL,
  field_id       TEXT NOT NULL,
  option_id      TEXT,                 -- choice
  text_value     TEXT,                 -- text
  number_value   REAL,                 -- money, number; 1/0 for yesno
  unit           TEXT,                 -- money: the currency
  date_value     TEXT,                 -- date: YYYY-MM-DD
  PRIMARY KEY (account_id, message_id, field_id)
);
CREATE INDEX analysis_values_by_option ON analysis_values (field_id, option_id);
CREATE INDEX analysis_values_by_date   ON analysis_values (field_id, date_value);
CREATE INDEX analysis_values_by_number ON analysis_values (field_id, number_value);
```

In the existing `settings` table:

| Key | Value |
| --- | --- |
| `definition` | The JSON of section 4.1 |
| `answers_fingerprint` | The key the stored answers were given under: `<fingerprint>:<model id>` (section 4.3) |
| `chat` | The conversation settings of section 9.1 |

Why rows per answer and not a JSON column or a column per field:

- A column per field means changing the table whenever the person edits
  settings.
- A JSON column cannot be indexed without creating indexes at run time, and
  every count on the status screen would read every row.
- Rows per answer are indexed, count with a plain `GROUP BY`, and need no
  change to the tables when fields change.

At 100,000 messages and 8 fields this is under a million small rows.

### 6.2 The invariant

Every row in `analysis_runs` and `analysis_values` was produced under
`answers_fingerprint`, and `answers_fingerprint` is the key of `definition` and
the model in use. The only operation that changes the key also empties both
tables, in the same transaction:

```sql
BEGIN;
DELETE FROM analysis_values;
DELETE FROM analysis_runs;
-- settings: definition = ?, answers_fingerprint = ?
COMMIT;
```

So there is no such thing as an out-of-date answer, and nothing in the queries
has to check for one. A message is waiting to be analysed exactly when it has
no row in `analysis_runs`, as today.

At startup the app computes the key of the stored definition and the installed
model and applies `settle()`. If answers had to be deleted (an update that
changed the template, or a model file replaced from outside the app), it
performs the same deletion and shows a notice on the Status screen, once.

### 6.3 Migration of existing data

1. Create the two tables.
2. Store the default definition and its fingerprint.
3. Copy each row of `analysis` into `analysis_runs` and, for `done` rows, into
   `analysis_values`.
4. Drop `analysis` and its indexes.

Existing answers are kept as answers to the default definition. That is honest
only if the prompt generated from the default definition asks the same things
as the hand-written one it replaced. `npm run eval` compares the two on the 16
sample messages with the real model (Qwen 3.5 9B):

| | Hand-written | Generated |
| --- | --- | --- |
| Same answer from both | 72 of 80 compared answers (90%) | |
| Matches a careful reader | 49 of 64 | 51 of 64 |
| Seconds a message | 5.2 | 5.2 |

The eight differences are borderline cases, in both directions (the generated
prompt is better on two deadlines and a moved meeting, worse on one
promotion read as a transaction). That is the same spread as two runs of
slightly different wording, so the old answers are kept.

## 7. Data flow

```mermaid
flowchart TD
  subgraph Window
    S[Settings screen<br/>edits a draft]
    L[Mail list, filters,<br/>reader, status]
    C[Conversation]
  end

  subgraph Main process
    V[Validate + compare keys]
    D[(settings:<br/>definition, answers key)]
    K[Compile: prompt,<br/>grammar, parser]
    Q[Analysis queue]
    A[(analysis_runs<br/>analysis_values)]
    B[Browse queries]
    H[Chat prompt]
  end

  M[Model process]

  S -- draft --> V
  V -- "deletes N answers, redo takes T" --> S
  S -- "try on N messages" --> K
  S -- "save, after the warning" --> D
  D -- "key changed: empty" --> A
  D --> K
  K --> Q
  Q -- "ask(prompt, format)" --> M
  M -- answer --> Q
  Q -- parsed answers --> A
  A --> B --> L
  B --> H --> M
  M -- streamed answer --> C
  D -- "definition (names, options, display)" --> L
```

### 7.1 Saving a change

1. While the draft is edited, the window itself works out whether saving will
   delete the answers (`changesAnswers()` in `src/shared/schema.ts`, the same
   comparison the main process makes) and says so in the save bar. No call to
   the main process is needed for that.
2. On Save the window sends the draft. The main process validates it, compiles
   it and applies `settle()`.
3. **Keep** (display changes, edits to fields that are off): the definition is
   saved at once. Windows reload it. Done.
4. **Delete**, with answers stored and no confirmation given: the main process
   saves nothing and answers `needs_confirmation` with the number of messages.
   The window shows the warning (section 8.3) and sends the draft again with
   the confirmation. Only then does the main process:
   1. stop the running analysis and discard the answer it was waiting for,
   2. run the transaction of section 6.2,
   3. start analysis again from the newest message,
   4. tell every window. The mail screen starts over with an empty filter, and
      a filter arriving from a window is reduced to the conditions that fit
      the current fields (`toFilter()`).

### 7.2 Analysing a message

As today, with two differences: the prompt, grammar and parser come from the
compiled definition, and the result is written as one `analysis_runs` row plus
one `analysis_values` row per answered field, in one transaction.

### 7.3 Trying a change

`tryDefinition(draft)` compiles the draft without saving it, asks the model
about up to ten of the newest messages that the draft would ask about (looking
through the newest 80), and sends back each answer next to the stored one.
Nothing is written. The background analysis waits for the duration and
carries on after. Picking the messages by hand was left out.

### 7.4 Reading

- `MailListItem.analysis` becomes `answers: Record<fieldId, Answer> | null`
  (null until the model has been through the message).
- `MailFilter` loses `categories`, `actions`, `importance`, `hasDeadline`,
  `hasAmount` and gains `fields: Record<fieldId, FieldFilter>`:

  | Field type | Filter |
  | --- | --- |
  | choice | any of these options |
  | date | has a value; from; to |
  | money, number | has a value; at least; at most |
  | yesno | yes or no |
  | text | covered by the text search, which reads every text field |

  Each part becomes an `EXISTS` on `analysis_values`.
- The list reads a page of messages, then their answers in a second query.
- Status counts: one `GROUP BY option_id` per tallied field.
- Chat: the one-line description of a message and the totals given to the
  model are built from `display.chat`: counts per option for choice fields,
  sums per currency for money fields.

## 8. Settings screen

A third screen next to Mail and Status, with these sections: Questions, Prompt,
Conversation, Model, Mailboxes. The first two edit the definition and share one
draft, one Save and one warning.

### 8.1 Questions

- The list of fields: name, type, on/off. Up and down buttons to reorder. Add,
  duplicate, delete.
- Editing a field: name, type, question, type settings, and where it appears
  (list chip, list line, status tally, chat). A new field starts as a list
  chip and in the chat line. Changing the type keeps the name and question
  and, like any change to an enabled field, deletes the answers.
- For a choice field, the options: name, hint, colour, hidden from the list;
  add, delete, reorder.
- Text inputs take Hebrew and English (`dir="auto"`).

### 8.2 Prompt

- The opening instructions, editable.
- Input settings: how much of the message is read, which hints are given,
  which mail is skipped.
- The assembled prompt for the draft, read-only, with its size in tokens and
  the estimated seconds per message.

### 8.3 Try and save

- **Try it** (section 7.3), a section of its own next to Questions and Prompt.
- A bar that appears when the draft differs from what is saved. It says, as
  the draft is edited, whether saving will delete the answers: "Saving keeps
  all answers" or "Saving deletes all answers". Buttons: Save, Discard.
- The warning before a save that deletes the answers, for example:

  > **Delete all 8,412 answers and start over?**
  > This change alters what the model is asked, so the answers it has given no
  > longer fit. Inhouse will delete them and analyse all 8,412 messages again.
  > That takes about 11 hours and runs in the background, newest mail first.
  > Your mail itself is not affected.
  >
  > [Cancel] [Delete answers and save]

  Cancel is the default button.
- **Built-in questions**, **Export** and **Import** (a JSON file of at most
  1 MB, marked `"kind": "inhouse-questions"`, validated like any draft). The
  built-in questions and an imported file are loaded into the draft, so they
  go through the same Save and the same warning. Export is how a definition is
  kept before a risky change, and how it is attached to a feature request.

After such a save, messages appear in the list as not yet analysed, and the
status screen shows the progress of the new run.

## 9. Other settings

### 9.1 Conversation

- The instructions the chat model is given.
- How much mail it reads per question (by default 3,000 tokens of message
  lines and 1,200 of the open message; 500 to 4,000 and 200 to 1,500) and the
  longest answer (by default 700 tokens; 100 to 1,200). Earlier turns of the
  conversation are dropped, oldest first, when the model's context would
  otherwise overflow.

Stored under `settings.chat`. Takes effect on the next question. Has no effect
on stored answers and never triggers the warning.

### 9.2 Model

- The model in use, and the built-in list with the recommendation for this
  computer (the same content as the setup step).
- **Download** another model. Downloading changes nothing by itself: a
  download never replaces a model that is in use. (It is put to use only when
  no model was in use, as in the setup step.)
- **Switch** to a downloaded model. Answers from one model do not mix with
  answers from another, so switching deletes all answers, with the same
  warning as in 8.3, and analysis starts over with the new model.
- **Delete** a downloaded model that is not in use, to free the disk space.

### 9.3 Mailboxes

- The connected mailboxes.
- **Remove** a mailbox: as today, access is revoked at Google and that
  mailbox's mail and answers are deleted from the computer, after a
  confirmation.
- **Add** a mailbox: the connect step, then the history-range step for it.
- When the last mailbox is removed, the app goes back to the setup wizard at
  its first step. The definition, the settings and the downloaded model are
  kept, so the model step is passed as it is today when a model is present.

Changing the Google client stays where it is, on the connect step, because it
is possible only while no mailbox is connected.

Not in this change: download pace (Gmail's limit, not a preference), the Gmail
scope, anything about packaging.

## 10. Risks

- **One careless save destroys hours of work.** This is the price of the
  all-or-nothing rule. What stands against it: the bar that says in advance
  whether a save deletes answers, the warning with Cancel as the default, Try
  on messages, and Export.
- **A small model and free-form prompts.** A badly worded question gives bad
  answers on every message, and finding out costs hours. Try on messages and
  the cost estimate are the answer to this and are not optional.
- **Generated grammar.** A name that breaks the grammar breaks every message.
  The validator and the escaping need tests with hostile input.
- **Slower analysis.** Twelve fields with long hints can double the time per
  message. The estimate must be visible before saving.
- **The default must not regress.** The generated default prompt replaces a
  hand-tuned one; it has to be compared on the sample set before the migration
  ships.
- **Several mailboxes.** The storage has always been keyed by mailbox, but the
  app has only ever been run with one. Adding a second needs its own testing.
- **There was no test suite in the repository.** Phase 0 added one: `npm test`
  (62 tests, made-up mail, a stand-in model) and `npm run eval` (the real
  model over the sample mail).

## 11. Tasks

Each phase ends in something that runs and can be checked.

### Phase 0: tests in the repository

- [x] Add a test runner (`node --test`) and an `npm test` script.
- [x] Recreate the sample mail set (made-up messages, Hebrew and English) with
      the answers expected of the current prompt.
- [x] Tests for what exists and will be reworked: answer parsing, prompt
      building, the analysis queue with a stand-in model, browse queries.
- [x] A script that runs the real model over the sample set and prints a
      comparison table.

### Phase 1: definition as data, behaviour unchanged

- [x] `src/shared/schema.ts`: types, validator, limits, fingerprint.
- [x] The default definition.
- [x] `compile.ts`: system prompt, grammar, parser, token limit, skip rules,
      prompt head from input settings.
- [x] Tests: escaping, parsing by type, fingerprint unchanged by display edits
      and by edits to fields that are off, changed by everything in 4.3.
- [x] Run the sample set with the old prompt and the generated default; the
      answers must match or the differences must be explained.
- [x] Model process: the answer format carried by each `ask` (section 5).

*Done when:* analysis runs through the compiled default definition and stores
answers in the old table exactly as before.

### Phase 2: storage

- [x] Migration 3: new tables, default definition and fingerprint, copy of
      existing answers, drop of `analysis`.
- [x] `AnalysisStore`: queue, writing runs and values, counts, recent results,
      delete-all.
- [x] `MailBrowser`: answers per message, field filters, text search over text
      fields, totals per field.
- [x] Shared types: `answers`, `fields` filter, status with tallies per field.
- [x] Chat prompt built from the definition.
- [x] Startup check of the fingerprint, with the notice.
- [x] Test the migration: a database file in the old form, built by the
      tests, and the made-up database of the test instance. It has **not** been
      run on a real mailbox's database; the first start of this version on one
      is that test.

*Done when:* the app works as before on migrated data, with no column named
after a field left anywhere.

### Phase 3: the window reads the definition

- [x] Load the definition; reload when it changes.
- [x] Filters, list chips, list line, reader's answers box and status tallies
      generated from fields and display settings.
- [x] Remove `CATEGORY_LABELS`, `ACTION_LABELS`, `IMPORTANCE_LABELS` and the
      fixed arrays in `shared/analysis.ts`.

*Done when:* editing the stored definition by hand (a renamed option, an added
field) shows up correctly on every screen after a restart.

### Phase 4: saving changes

- [x] Main process: validate a draft, say what saving will do, save, reset.
- [x] On a changed fingerprint: stop analysis, discard the answer in flight,
      delete, restart.
- [x] Drop parts of the current filter that name a missing field or option.
- [x] Bridge and channel additions; change notification to every window.
- [x] Tests: each row of the table in 4.3; nothing is deleted without the
      confirming call; a crash between steps leaves the invariant of 6.2 true.

### Phase 5: settings screen, Questions and Prompt

- [x] Screen and navigation; draft state. The draft is kept while moving
      between screens. There is no warning when the app is quit with an
      unsaved draft.
- [x] Field list and field editor; option editor.
- [x] Prompt section with the assembled preview and the cost estimate.
- [x] Save bar with the keeps/deletes line; the warning; reset.

### Phase 6: trying and sharing

- [x] Try on messages: main process, model process, side-by-side results.
- [x] Export and import.

### Phase 7: Conversation, Model, Mailboxes

- [x] Conversation settings: storage, use in the chat prompt and the model
      process, section of the screen.
- [x] Model: list and download inside Settings, switch with the warning and
      deletion, delete an unused model file.
- [x] Mailboxes: remove from Settings; add a mailbox with its history step;
      return to the wizard when none is left.
- [x] Run the app with two mailboxes end to end.

### Phase 8: documentation

- [x] README: "What the model is asked" describes the built-in questions, plus
      a section on changing them and on what a change costs.
- [x] SECURITY.md: a definition is the person's own text; an imported one is
      someone else's and is validated but otherwise trusted like a prompt.
- [x] Issue guidance: attach an exported definition to requests about answers.

## 12. Decisions

1. **All or nothing.** Any change to what the model is asked deletes all
   answers. No partial updates, no out-of-date answers kept.
2. Follows from 1: there is nothing out of date to show or hide.
3. **The order of fields counts as a change** to what the model is asked. Where
   fields appear on screen is set separately and costs nothing.
4. **One value per question per message.** Defining any number of possible
   values for a question is in scope and is the heart of this change. What is
   left out is a message receiving several of them at once for the same
   question (a message tagged both "work" and "bill").
5. **Settings also covers** the conversation, changing and downloading models,
   and removing and adding mailboxes; removing the last mailbox returns to the
   setup wizard.
6. **Limits**: up to 12 enabled fields, up to 24 options per field.

Proposed here and then confirmed: **switching the model deletes all answers**
(section 9.2), by the same reasoning as decision 1.

Decided while building:

7. **The answers key includes the model**, so "which model gave these answers"
   is one comparison with "which questions were asked", not a second rule.
8. **Losing a model file deletes nothing.** Only a different model does.
9. **A download never switches the model in use.** Switching is its own
   action, with the warning.
10. **The window decides keep-or-delete for display**, the main process decides
    it for real. Both use the same function over the same data.

## 13. What was checked

By `npm test`: the validator and its limits; prompt, grammar and parser for
every field type, with Hebrew, quotes and punctuation in names; every row of
the table in 4.3; storage, the migration from the old tables, the queue with a
stand-in model (including a stop in the middle and a crash); list, filters,
search and totals; the conversation prompt; reading and writing question
files.

By hand, in a separate copy of the app with made-up mail and the real model
(Qwen 3.5 9B, M3 Pro): migration at startup; all three screens; a display-only
save keeping the answers; a new choice question with a Hebrew answer; the
warning, Cancel, and a confirmed save deleting every answer; a full analysis
with seven questions (5.5 seconds a message, none failed); filters and totals
on the new question; the conversation; Try it; switching the model with the
warning and back; deleting a model file; two mailboxes analysed together;
disconnecting one, then the last, and landing on the first setup step.

Not checked:

- The Export and Import buttons were not pressed in the running app (their
  dialogs are the system's). Reading and writing the files is covered by tests.
- Connecting a second mailbox through Google sign-in from Settings. The second
  mailbox in the check above was put into the test data directly.
- Any model other than Qwen 3.5 9B, and any system other than macOS on Apple
  Silicon.
- A real mailbox's database (see phase 2).
