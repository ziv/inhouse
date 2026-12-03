import type { MessageForAnalysis } from '../../src/main/analysis/prompt'

// Made-up mail in the two languages the app is used with, for trying the
// questions on. None of it is anyone's real mail: the people, companies,
// addresses and numbers are invented.

export const OWNER = 'noa.levi@example.com'

/** Thursday, 19 November 2026, 09:30 in Israel. */
const SENT = Date.UTC(2026, 10, 19, 7, 30)
const HOUR = 60 * 60 * 1000

interface Sample {
  id: string
  from: string
  subject: string
  body: string
  labels?: string[]
  headers?: { name: string; value: string }[]
  attachments?: string[]
  to?: string
  /** What a careful reader would answer, for the questions that have one clear answer. */
  expect: { category: string; action: string; deadline?: string; amount?: string }
}

const BULK = [{ name: 'List-Unsubscribe', value: '<mailto:unsubscribe@example.com>' }]

const SAMPLES: Sample[] = [
  {
    id: 'electric-bill',
    from: 'חברת החשמל הדרומית <bills@hashmal-darom.example>',
    subject: 'חשבון חשמל לתקופה 09-10/2026',
    body: 'שלום נועה,\n\nמצורף חשבון החשמל לתקופה ספטמבר-אוקטובר 2026.\nסכום לתשלום: 412.50 ש"ח.\nמועד אחרון לתשלום: 01/12/2026.\n\nניתן לשלם באתר או בהוראת קבע.\n\nבברכה,\nחברת החשמל הדרומית בע"מ',
    labels: ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'],
    attachments: ['heshbon-2026-10.pdf'],
    expect: { category: 'bill', action: 'do', deadline: '2026-12-01', amount: '412.5 ILS' }
  },
  {
    id: 'friend-dinner',
    from: 'Maya Cohen <maya.cohen@example.org>',
    subject: 'Dinner on Saturday?',
    body: 'Hi Noa,\n\nAre you two free this Saturday evening? We are thinking of having people over around eight. Let me know by tomorrow so I can plan the food.\n\nMaya',
    labels: ['INBOX', 'UNREAD', 'CATEGORY_PERSONAL'],
    expect: { category: 'personal', action: 'reply', deadline: '2026-11-20' }
  },
  {
    id: 'work-report',
    from: 'Daniel Katz <daniel.katz@acme-labs.example>',
    subject: 'Q3 report draft - comments needed by Monday',
    body: 'Noa,\n\nAttached is the draft of the Q3 report. Could you go over section 4 (the cost figures) and send me your comments by Monday? I want to circulate it to the board on Tuesday.\n\nThanks,\nDaniel',
    labels: ['INBOX', 'IMPORTANT', 'CATEGORY_PERSONAL'],
    attachments: ['Q3-report-draft.docx'],
    expect: { category: 'work', action: 'do', deadline: '2026-11-23' }
  },
  {
    id: 'order-shipped',
    from: 'Bookworm Store <orders@bookworm.example>',
    subject: 'Your order #48213 has shipped',
    body: 'Hello Noa Levi,\n\nGood news: your order #48213 is on its way.\n\nItems: The Long Way Home (paperback) x1\nTotal charged: 23.90 USD\nCarrier: PostFast, tracking number PF123456789\n\nNo action is needed. You can follow the parcel on our site.',
    labels: ['INBOX', 'CATEGORY_UPDATES'],
    headers: BULK,
    expect: { category: 'transaction', action: 'none', amount: '23.9 USD' }
  },
  {
    id: 'security-alert',
    from: 'Cloudbox Security <no-reply@cloudbox.example>',
    subject: 'New sign-in to your Cloudbox account',
    body: 'We noticed a new sign-in to your account.\n\nDevice: Windows PC\nLocation: Lisbon, Portugal\nTime: 19 November 2026, 06:12 UTC\n\nIf this was you, there is nothing to do. If not, change your password right away.',
    labels: ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'],
    expect: { category: 'account', action: 'read' }
  },
  {
    id: 'verification-code',
    from: 'PayQuick <verify@payquick.example>',
    subject: 'Your verification code',
    body: 'Your PayQuick verification code is 481 207. It expires in 10 minutes. Never share this code with anyone.',
    labels: ['INBOX', 'CATEGORY_UPDATES'],
    expect: { category: 'account', action: 'none' }
  },
  {
    id: 'newsletter',
    from: 'The Slow Web <letters@slowweb.example>',
    subject: 'Issue 112: Why small software lasts',
    body: 'This week: an essay on software that is built to be finished, three links worth your time, and a reader question about backups.\n\nSmall programs survive because nobody has a reason to rewrite them...\n\nYou are receiving this because you subscribed at slowweb.example.',
    labels: ['INBOX', 'CATEGORY_UPDATES'],
    headers: BULK,
    expect: { category: 'newsletter', action: 'read' }
  },
  {
    id: 'sale',
    from: 'Shoe Planet <deals@shoeplanet.example>',
    subject: '48 hours only: 40% off everything',
    body: 'Our biggest sale of the year starts now. 40% off all sneakers and boots until Friday midnight. Free shipping over 50 USD. Shop now!',
    labels: ['INBOX', 'CATEGORY_PROMOTIONS'],
    headers: BULK,
    expect: { category: 'promotion', action: 'none' }
  },
  {
    id: 'social',
    from: 'Linkbook <notifications@linkbook.example>',
    subject: 'Yael Shapiro commented on your photo',
    body: 'Yael Shapiro commented on your photo: "Great picture!"\n\nSee the comment on Linkbook.',
    labels: ['INBOX', 'CATEGORY_SOCIAL'],
    headers: BULK,
    expect: { category: 'social', action: 'none' }
  },
  {
    id: 'school-form',
    from: 'בית ספר אלונים <office@alonim-school.example>',
    subject: 'אישור הורים לטיול השנתי - להחזיר עד יום ראשון',
    body: 'הורים יקרים,\n\nהטיול השנתי של שכבת ד\' יתקיים ביום שלישי 24.11.2026.\nיש למלא את טופס אישור ההורים המצורף ולהחזירו עד יום ראשון.\nעלות הטיול 85 ש"ח, ישולם דרך אפליקציית התשלומים.\n\nתודה,\nמזכירות בית הספר',
    labels: ['INBOX', 'UNREAD', 'IMPORTANT', 'CATEGORY_PERSONAL'],
    attachments: ['ishur-horim.pdf'],
    expect: { category: 'personal', action: 'do', deadline: '2026-11-22', amount: '85 ILS' }
  },
  {
    id: 'mom',
    from: 'אמא <ruth.levi@example.net>',
    subject: 'מה שלומכם?',
    body: 'נועה יקרה,\n\nלא דיברנו כבר שבוע. מה שלום הילדים? אבא שואל אם אתם באים בשישי לארוחה.\nתתקשרי כשיש לך רגע.\n\nנשיקות,\nאמא',
    labels: ['INBOX', 'UNREAD', 'CATEGORY_PERSONAL'],
    expect: { category: 'personal', action: 'reply' }
  },
  {
    id: 'client-invoice-question',
    from: 'Tomer Ben-David <tomer@bd-design.example>',
    subject: 'Re: חשבונית 2031',
    body: 'היי נועה,\n\nקיבלתי את החשבונית על סך 3,200 ש"ח, תודה. יש לי שאלה לגבי השורה השנייה - האם היא כוללת את התיקונים מהשבוע שעבר? אשמח לתשובה כדי שאוכל להעביר לתשלום.\n\nתומר',
    labels: ['INBOX', 'UNREAD', 'CATEGORY_PERSONAL'],
    expect: { category: 'work', action: 'reply', amount: '3200 ILS' }
  },
  {
    id: 'insurance-renewal',
    from: 'Shield Insurance <service@shield-ins.example>',
    subject: 'Your car insurance renews on 15 December',
    body: 'Dear Noa Levi,\n\nYour car insurance policy 77-204-551 will renew automatically on 15 December 2026. The premium for the coming year is 2,840 ILS and will be charged to the card on file.\n\nIf you want to change your cover or cancel, contact us before the renewal date.',
    labels: ['INBOX', 'CATEGORY_UPDATES'],
    expect: { category: 'bill', action: 'read', amount: '2840 ILS' }
  },
  {
    id: 'receipt',
    from: 'קפה נמל <receipts@cafe-namal.example>',
    subject: 'הקבלה שלך מקפה נמל',
    body: 'תודה שביקרת בקפה נמל!\n\nקפה הפוך x2 - 28.00\nקרואסון חמאה - 16.00\nסה"כ שולם: 44.00 ש"ח בכרטיס אשראי\n\nנשמח לראותך שוב.',
    labels: ['INBOX', 'CATEGORY_UPDATES'],
    expect: { category: 'transaction', action: 'none', amount: '44 ILS' }
  },
  {
    id: 'meeting-moved',
    from: 'Daniel Katz <daniel.katz@acme-labs.example>',
    subject: 'Tomorrow\'s sync moved to 14:00',
    body: 'Hi all,\n\nTomorrow\'s weekly sync is moved from 10:00 to 14:00 because of the client visit. Same room. No need to reply unless you cannot make it.\n\nDaniel',
    labels: ['INBOX', 'CATEGORY_PERSONAL'],
    to: 'team@acme-labs.example',
    expect: { category: 'work', action: 'read' }
  },
  {
    id: 'html-only',
    from: 'Green Grocer <hello@greengrocer.example>',
    subject: 'Your weekly box is ready to edit',
    body: '',
    labels: ['INBOX', 'CATEGORY_PROMOTIONS'],
    headers: BULK,
    expect: { category: 'promotion', action: 'none' }
  }
]

const HTML_ONLY =
  '<html><body><style>.x{color:red}</style><table><tr><td><h1>Your weekly box</h1>' +
  '<p>Hi Noa, your vegetable box for next week is ready. You can swap items until Sunday.</p>' +
  '<p><a href="https://greengrocer.example/box">Edit my box</a></p>' +
  '<p style="font-size:10px">Unsubscribe &middot; Green Grocer Ltd.</p></td></tr></table></body></html>'

export interface SampleMessage {
  message: MessageForAnalysis
  expect: Sample['expect']
}

/** The samples as stored messages, newest first, a few hours apart. */
export const SAMPLE_MAIL: SampleMessage[] = SAMPLES.map((sample, index) => ({
  expect: sample.expect,
  message: {
    accountId: 'acc-test',
    id: sample.id,
    internalDate: SENT - index * 5 * HOUR,
    labelIds: sample.labels ?? ['INBOX'],
    subject: sample.subject,
    from: sample.from,
    to: sample.to ?? OWNER,
    cc: null,
    headers: sample.headers ?? [],
    bodyText: sample.body || null,
    bodyHtml: sample.id === 'html-only' ? HTML_ONLY : null,
    attachments: (sample.attachments ?? []).map((filename) => ({ filename }))
  }
}))
