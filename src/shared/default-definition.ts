import { DEFAULT_INPUT, type Definition } from './schema'

/**
 * The questions Inhouse asks when nobody has changed them. Ids here are
 * permanent: answers given before definitions could be edited are stored under
 * them.
 */
export const DEFAULT_DEFINITION: Definition = {
  instructions:
    'You sort one email for the owner of a mailbox. Judge only from the email shown.',
  input: DEFAULT_INPUT,
  fields: [
    {
      id: 'summary',
      type: 'text',
      name: 'summary',
      question:
        'one short sentence saying what the email is about and what it wants from the owner. Do not start with "This email" or "The email".',
      enabled: true,
      maxChars: 220,
      language: 'match'
    },
    {
      id: 'category',
      type: 'choice',
      name: 'category',
      question: 'one of',
      enabled: true,
      options: [
        { id: 'personal', name: 'personal', hint: 'from a person, about private life, family or friends', color: 'blue', quiet: false },
        { id: 'work', name: 'work', hint: 'from a person, about a job, clients, colleagues or studies', color: 'purple', quiet: false },
        { id: 'transaction', name: 'transaction', hint: 'a receipt, order, shipping, booking or payment confirmation', color: 'gray', quiet: false },
        { id: 'bill', name: 'bill', hint: 'a request to pay: an invoice, a bill or a payment reminder', color: 'amber', quiet: false },
        { id: 'account', name: 'account', hint: 'a security alert, sign-in code, password or account notice from a service', color: 'gray', quiet: false },
        { id: 'newsletter', name: 'newsletter', hint: 'articles or updates the owner subscribed to', color: 'green', quiet: false },
        { id: 'promotion', name: 'promotion', hint: 'marketing, offers and sales', color: 'gray', quiet: false },
        { id: 'social', name: 'social', hint: 'a notification from a social network or a community', color: 'gray', quiet: false },
        { id: 'other', name: 'other', hint: 'none of the above', color: 'gray', quiet: false }
      ]
    },
    {
      id: 'action',
      type: 'choice',
      name: 'action',
      question: 'what the owner has to do',
      enabled: true,
      options: [
        { id: 'reply', name: 'reply', hint: 'a person is waiting for an answer', color: 'amber', quiet: false },
        { id: 'do', name: 'do', hint: 'something else is required: pay, sign, confirm, book or fill in', color: 'amber', quiet: false },
        { id: 'read', name: 'read', hint: 'the owner would want to read it: news from a person, a security alert, an issue of a newsletter', color: 'blue', quiet: false },
        { id: 'none', name: 'none', hint: 'nothing to do and no need to read: ads, receipts, shipping updates, sign-in codes, routine notifications', color: 'gray', quiet: true }
      ]
    },
    {
      id: 'deadline',
      type: 'date',
      name: 'deadline',
      question:
        'the date the owner must act by, only if the email gives one. For a weekday or "tomorrow", take the date from the Calendar line.',
      enabled: true,
      notBeforeMessage: true
    },
    {
      id: 'amount',
      type: 'money',
      name: 'amount',
      question: 'the total sum of money the email is about.',
      enabled: true
    },
    {
      id: 'importance',
      type: 'choice',
      name: 'importance',
      question: 'how much it matters that the owner sees it',
      enabled: true,
      options: [
        { id: 'high', name: 'high', hint: 'missing it has a real cost, or a person close to the owner is waiting', color: 'red', quiet: false },
        { id: 'normal', name: 'normal', hint: 'everything else', color: 'gray', quiet: true },
        { id: 'low', name: 'low', hint: 'bulk mail that can be ignored', color: 'gray', quiet: true }
      ]
    }
  ],
  display: {
    listSummary: 'summary',
    listChips: ['category', 'action', 'importance'],
    tallies: ['category'],
    chat: ['category', 'action', 'deadline', 'amount', 'summary']
  }
}
