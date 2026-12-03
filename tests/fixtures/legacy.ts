// The instructions and the answer grammar as they were written by hand, before
// what the model is asked became a definition people can edit. Kept so the
// generated ones can be compared with them on the real model (scripts/eval.ts):
// answers given before the change are kept, which is only right if the
// built-in definition asks the same thing.

export const LEGACY_SYSTEM_PROMPT = `You sort one email for the owner of a mailbox. Judge only from the email shown and answer in exactly this form:

summary: one short sentence saying what the email is about and what it wants from the owner. Do not start with "This email" or "The email".
category: one of
  personal - from a person, about private life, family or friends
  work - from a person, about a job, clients, colleagues or studies
  transaction - a receipt, order, shipping, booking or payment confirmation
  bill - a request to pay: an invoice, a bill or a payment reminder
  account - a security alert, sign-in code, password or account notice from a service
  newsletter - articles or updates the owner subscribed to
  promotion - marketing, offers and sales
  social - a notification from a social network or a community
  other - none of the above
action: what the owner has to do
  reply - a person is waiting for an answer
  do - something else is required: pay, sign, confirm, book or fill in
  read - the owner would want to read it: news from a person, a security alert, an issue of a newsletter
  none - nothing to do and no need to read: ads, receipts, shipping updates, sign-in codes, routine notifications
deadline: the date the owner must act by, as YYYY-MM-DD, only if the email gives one. For a weekday or "tomorrow", take the date from the Calendar line. Otherwise none.
amount: the total sum of money the email is about, as a number and a three-letter currency code such as 120.50 ILS or 30 USD. Otherwise none.
importance: high if missing it has a real cost or a person close to the owner is waiting; low for bulk mail that can be ignored; otherwise normal.`

export const LEGACY_GRAMMAR = String.raw`
root ::= "summary: " text "\ncategory: " category "\naction: " action "\ndeadline: " deadline "\namount: " amount "\nimportance: " importance
text ::= [^\n\r]{1,220}
category ::= "personal" | "work" | "transaction" | "bill" | "account" | "newsletter" | "promotion" | "social" | "other"
action ::= "reply" | "do" | "read" | "none"
deadline ::= "none" | [0-9]{4} "-" [0-9]{2} "-" [0-9]{2}
amount ::= "none" | [0-9]{1,9} ("." [0-9]{1,2})? " " [A-Z]{3}
importance ::= "high" | "normal" | "low"
`.trim()

export const LEGACY_MAX_TOKENS = 320
