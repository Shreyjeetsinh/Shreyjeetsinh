export type Section = {
  id: string;
  heading: string;
  body: string[];
  steps?: string[];
  note?: string;
  /** Extra words people use for this topic. Used by search, never shown. */
  aka?: string;
};

export type Article = {
  slug: string;
  title: string;
  kind: "Help article" | "PDF guide" | "Release note";
  group: "Getting started" | "Rent" | "Leases" | "Maintenance" | "Account and team" | "Billing and contract";
  updated: string;
  /** Billing and contract wording is always shown word for word, never rewritten by a model. */
  exact?: boolean;
  sections: Section[];
};

/** Sample help center for Lintel, a made-up property management app. */
export const articles: Article[] = [
  {
    slug: "add-a-property",
    title: "Add a property and its units",
    kind: "Help article",
    group: "Getting started",
    updated: "2026-11-04",
    sections: [
      {
        id: "add",
        heading: "Add a property",
        aka: "create new building house",
        body: ["You need the Owner or Manager role to add a property."],
        steps: [
          "Open Properties and select Add property.",
          "Enter the address and choose the property type.",
          "Add at least one unit, with its name and monthly rent.",
          "Select Save property.",
        ],
      },
      {
        id: "bulk-units",
        heading: "Add many units at once",
        aka: "bulk several multiple apartments flats",
        body: ["For a building with many units, open the property, select Units, then Add in bulk. Enter a name pattern and a range, such as Flat 1 to Flat 24. You can add up to 200 units at a time."],
      },
      {
        id: "archive",
        heading: "Archive a property you no longer manage",
        aka: "delete remove sold close",
        body: ["Open the property, select Settings, then Archive. Archived properties keep their history and stop counting toward your plan. A property with an active lease can't be archived until the lease ends."],
      },
    ],
  },
  {
    slug: "import-from-a-spreadsheet",
    title: "Import tenants and units from a spreadsheet",
    kind: "PDF guide",
    group: "Getting started",
    updated: "2026-10-12",
    sections: [
      {
        id: "prepare",
        heading: "Prepare your file",
        aka: "csv excel xlsx upload data columns format migrate",
        body: ["Lintel imports CSV and XLSX files of up to 5,000 rows. Each row needs a property address, a unit name, a tenant name and a tenant email. Dates must use the format YYYY-MM-DD."],
      },
      {
        id: "run",
        heading: "Run the import",
        aka: "csv excel upload bring move",
        body: ["The import checks your file first and changes nothing until you confirm."],
        steps: [
          "Open Settings, then Import data.",
          "Upload your file and match your columns to the Lintel fields.",
          "Review the rows marked with a problem.",
          "Select Confirm import.",
        ],
      },
      {
        id: "undo",
        heading: "Undo an import",
        aka: "revert rollback mistake wrong cancel",
        body: ["You can undo an import for 7 days. Open Settings, then Import data, find the import in the list and select Undo. Records you edited after the import are kept."],
      },
    ],
  },
  {
    slug: "invite-your-team",
    title: "Invite teammates and set their role",
    kind: "Help article",
    group: "Account and team",
    updated: "2026-11-20",
    sections: [
      {
        id: "invite",
        heading: "Invite a teammate",
        aka: "add user colleague staff member employee",
        body: ["Only Owners can invite people."],
        steps: [
          "Open Settings, then Team.",
          "Select Invite teammate and enter their work email.",
          "Choose a role and, for Leasing agents, the properties they can see.",
          "Select Send invite. The link works for 72 hours.",
        ],
      },
      {
        id: "roles",
        heading: "What each role can see",
        aka: "permissions access rights difference manager agent owner",
        body: ["Owners see everything, including billing. Managers see every property, lease and payment, but not billing. Leasing agents see only the properties assigned to them, and they can't see payments or billing."],
      },
      {
        id: "remove",
        heading: "Remove someone from your team",
        aka: "delete user left fired deactivate employee",
        body: ["Open Settings, then Team, select the person and choose Remove access. They are signed out on every device straight away. Their notes and history stay in your account."],
      },
    ],
  },
  {
    slug: "sign-in-and-security",
    title: "Passwords and two-step sign-in",
    kind: "Help article",
    group: "Account and team",
    updated: "2026-09-30",
    sections: [
      {
        id: "reset",
        heading: "Reset your password",
        aka: "forgot forgotten change login log cannot locked",
        body: ["On the sign-in page, select Forgot password and enter your email. The reset link works for 30 minutes. If no email arrives, check your spam folder, then ask an Owner on your team to confirm the address on your account."],
      },
      {
        id: "two-step",
        heading: "Turn on two-step sign-in",
        aka: "2fa two factor authentication mfa authenticator secure security",
        body: ["Two-step sign-in asks for a code from an authenticator app as well as your password."],
        steps: [
          "Open your profile, then Security.",
          "Select Turn on two-step sign-in.",
          "Scan the QR code with your authenticator app and enter the code it shows.",
          "Save your recovery codes somewhere safe.",
        ],
      },
      {
        id: "lost-phone",
        heading: "If you lose your phone",
        aka: "2fa recovery code new device authenticator lost",
        body: ["Sign in with one of your recovery codes, then set up two-step sign-in again on your new phone. If you have no recovery codes, an Owner can reset two-step sign-in for you in Settings, then Team."],
      },
    ],
  },
  {
    slug: "collect-rent-online",
    title: "Collect rent online",
    kind: "Help article",
    group: "Rent",
    updated: "2026-11-28",
    sections: [
      {
        id: "turn-on",
        heading: "Turn on online payments",
        aka: "setup enable accept card bank stripe connect",
        body: ["Online payments run through Stripe. You need the Owner role to connect it."],
        steps: [
          "Open Settings, then Payments, and select Connect Stripe.",
          "Complete the Stripe form with your business and bank details.",
          "Choose whether tenants can pay by bank debit, card, or both.",
          "Select Turn on. Tenants get an email with their payment link.",
        ],
      },
      {
        id: "payout-time",
        heading: "When rent reaches your bank",
        aka: "payout how long arrive transfer deposit money receive",
        body: ["Card payments reach your bank account in 2 business days. Bank debits take 5 business days. Your first payout can take up to 7 days while Stripe checks your account."],
      },
      {
        id: "failed",
        heading: "When a payment fails",
        aka: "declined bounced failed retry insufficient",
        body: ["Lintel tells you and the tenant by email. Bank debits are tried once more after 3 days. Card payments are not retried, so the tenant has to pay again from their payment link."],
      },
    ],
  },
  {
    slug: "record-a-manual-payment",
    title: "Record cash, check and bank transfer payments",
    kind: "Help article",
    group: "Rent",
    updated: "2026-08-19",
    sections: [
      {
        id: "record",
        heading: "Record a payment",
        aka: "cash cheque check log enter mark paid offline manually",
        body: ["Use this when a tenant pays outside Lintel."],
        steps: [
          "Open the tenant and select Payments.",
          "Select Record payment and enter the amount and date.",
          "Choose cash, check or bank transfer, and add a reference if you have one.",
          "Select Save. The tenant's balance updates at once.",
        ],
      },
      {
        id: "partial",
        heading: "Partial payments",
        aka: "part half less short some instalment",
        body: ["Enter the amount you received. Lintel applies it to the oldest unpaid charge first and shows the remaining balance on the tenant's page."],
      },
      {
        id: "correct",
        heading: "Correct a payment you entered by mistake",
        aka: "edit delete wrong void fix error",
        body: ["Open the payment and select Void. A voided payment stays in the history with your name and the date. Then record the correct payment."],
      },
    ],
  },
  {
    slug: "late-fees",
    title: "Set up late fees",
    kind: "Help article",
    group: "Rent",
    updated: "2026-10-02",
    sections: [
      {
        id: "set-up",
        heading: "Add a late fee rule",
        aka: "charge penalty overdue automatic automatically grace",
        body: ["A late fee rule applies to every lease in a property unless you turn it off for one lease."],
        steps: [
          "Open the property, then Settings, then Late fees.",
          "Set the number of grace days.",
          "Choose a fixed amount or a percentage of the rent.",
          "Select Save rule. It applies from the next rent due date.",
        ],
        note: "Limits on late fees differ by location. Check your local rules before you turn this on.",
      },
      {
        id: "waive",
        heading: "Waive a late fee",
        aka: "remove cancel forgive refund delete",
        body: ["Open the tenant, select Payments, choose the late fee and select Waive. You can add a reason, which only your team sees."],
      },
    ],
  },
  {
    slug: "rent-reminders",
    title: "Send rent reminders automatically",
    kind: "Help article",
    group: "Rent",
    updated: "2026-11-11",
    sections: [
      {
        id: "schedule",
        heading: "Set the reminder schedule",
        aka: "automatic email text sms notify tenants before due late",
        body: ["Open Settings, then Notifications, then Rent reminders. You can send up to 3 reminders before the due date and 3 after it, by email or text message. Reminders stop as soon as the rent is paid."],
      },
      {
        id: "wording",
        heading: "Change the wording",
        aka: "edit template message text customise customize",
        body: ["In Rent reminders, select a reminder and then Edit message. You can insert the tenant's name, the amount due and the payment link. Select Send test to see it in your own inbox."],
      },
    ],
  },
  {
    slug: "create-a-lease",
    title: "Create a lease and get it signed",
    kind: "Help article",
    group: "Leases",
    updated: "2026-12-01",
    sections: [
      {
        id: "create",
        heading: "Create a lease",
        aka: "new tenancy agreement contract tenant start",
        body: ["The unit must be vacant on the lease start date."],
        steps: [
          "Open the unit and select New lease.",
          "Add the tenants, the start and end dates, and the monthly rent.",
          "Choose a lease template or upload your own PDF.",
          "Select Send for signature.",
        ],
      },
      {
        id: "signing",
        heading: "Who signs, and in what order",
        aka: "esign electronic signature e-signature sign online tenants phone mobile",
        body: ["Tenants sign first, from a link in their email, on a phone or a computer. They don't need a Lintel account. You sign last. Everyone gets a signed PDF, and the lease becomes active on its start date. Signature requests expire after 14 days."],
      },
      {
        id: "change",
        heading: "Change a lease after it is signed",
        aka: "edit amend update modify amendment",
        body: ["A signed lease can't be edited. Open the lease and select Add amendment, describe the change and send it for signature. The original and the amendment are kept together."],
      },
    ],
  },
  {
    slug: "renew-or-end-a-lease",
    title: "Renew or end a lease",
    kind: "Help article",
    group: "Leases",
    updated: "2026-10-23",
    sections: [
      {
        id: "renew",
        heading: "Renew a lease",
        aka: "extend renewal extension continue new term",
        body: ["Lintel reminds you 90 days before a lease ends."],
        steps: [
          "Open the lease and select Renew.",
          "Set the new end date and rent.",
          "Select Send for signature.",
        ],
      },
      {
        id: "rent-increase",
        heading: "Raise the rent",
        aka: "increase rent higher change amount",
        body: ["Set the new rent when you renew, or open the lease and select Schedule rent change to start it on a later date. The tenant is told by email 30 days before the change. Notice periods differ by location, so check your local rules first."],
      },
      {
        id: "end-early",
        heading: "End a lease early",
        aka: "terminate break cancel leave moving out move-out before",
        body: ["Open the lease, select End lease and enter the move-out date. Lintel works out the final rent by the day and starts the move-out checklist. You can cancel this until the move-out date."],
      },
    ],
  },
  {
    slug: "deposits",
    title: "Hold and return security deposits",
    kind: "PDF guide",
    group: "Leases",
    updated: "2026-07-15",
    sections: [
      {
        id: "record",
        heading: "Record a deposit",
        aka: "security bond add take",
        body: ["Add the deposit amount when you create the lease, or open the lease and select Add deposit. Deposits are shown separately from rent in every report."],
      },
      {
        id: "return",
        heading: "Return a deposit with deductions",
        aka: "refund give back damage deduct security bond keep",
        body: ["You can attach photos to each deduction."],
        steps: [
          "Open the ended lease and select Return deposit.",
          "Add each deduction with a reason and an amount.",
          "Check the statement and select Send to tenant.",
          "Record how you paid the remaining amount.",
        ],
      },
    ],
  },
  {
    slug: "maintenance-requests",
    title: "Handle maintenance requests",
    kind: "Help article",
    group: "Maintenance",
    updated: "2026-11-17",
    sections: [
      {
        id: "submit",
        heading: "How tenants send a request",
        aka: "report repair broken issue problem tenant portal",
        body: ["Tenants open their tenant portal, select Report a problem, choose a category and add photos. You get an email and the request appears in Maintenance as New."],
      },
      {
        id: "assign",
        heading: "Assign a request to a contractor",
        aka: "vendor plumber electrician send job work order repair",
        body: ["The contractor doesn't need a Lintel account."],
        steps: [
          "Open the request and select Assign.",
          "Choose a contractor or add a new one with an email address.",
          "Set a due date and a spending limit.",
          "Select Send. The contractor gets a link to accept the job and add updates.",
        ],
      },
      {
        id: "close",
        heading: "Close a request",
        aka: "complete finish done resolve reopen",
        body: ["Open the request and select Mark as done. The tenant is asked to confirm the repair and can reopen the request within 7 days."],
      },
    ],
  },
  {
    slug: "emergencies",
    title: "Set up emergency contacts for tenants",
    kind: "Help article",
    group: "Maintenance",
    updated: "2026-06-08",
    sections: [
      {
        id: "contacts",
        heading: "Show an emergency number",
        aka: "urgent out of hours night phone flood",
        body: ["Open the property, then Settings, then Emergency contacts. Add a name and phone number for each type of emergency. Tenants see them at the top of the Report a problem page. Lintel does not call contractors or emergency services for you."],
      },
    ],
  },
  {
    slug: "scheduled-maintenance",
    title: "Schedule regular inspections and servicing",
    kind: "PDF guide",
    group: "Maintenance",
    updated: "2026-09-09",
    sections: [
      {
        id: "schedule",
        heading: "Create a repeating task",
        aka: "recurring inspection annual boiler service safety check regular plan",
        body: ["Open Maintenance, then Schedule, and select New repeating task. Choose the properties, how often it repeats and who it is assigned to. Lintel creates the request 14 days before each due date."],
      },
      {
        id: "certificates",
        heading: "Keep certificates with the property",
        aka: "gas electrical safety certificate document expiry store upload",
        body: ["When you close a repeating task you can attach a certificate and its expiry date. Lintel reminds you 30 days before it expires."],
      },
    ],
  },
  {
    slug: "owner-reports",
    title: "Send reports to property owners",
    kind: "Help article",
    group: "Rent",
    updated: "2026-12-05",
    sections: [
      {
        id: "monthly",
        heading: "Send a monthly owner report",
        aka: "statement landlord investor income expenses automatic pdf",
        body: ["The report shows rent received, costs, and the balance for each property."],
        steps: [
          "Open Reports, then Owner reports.",
          "Choose the owner and the month.",
          "Select Send now, or Send every month to do it automatically on the 5th.",
        ],
      },
      {
        id: "export",
        heading: "Export data for your accountant",
        aka: "download csv excel accounting tax quickbooks xero transactions",
        body: ["Open Reports, then Transactions, choose the dates and select Export. You can download a CSV or XLSX file. There is no direct link to accounting software yet."],
      },
    ],
  },
  {
    slug: "tenant-portal",
    title: "Give tenants access to their portal",
    kind: "Help article",
    group: "Getting started",
    updated: "2026-10-28",
    sections: [
      {
        id: "invite",
        heading: "Invite a tenant to the portal",
        aka: "tenant login account access send link app resend",
        body: ["Open the tenant and select Invite to portal. The invitation link works for 7 days, and you can send it again from the same page. Tenants can pay rent, see their lease and report problems."],
      },
      {
        id: "messages",
        heading: "Message your tenants",
        aka: "announcement email everyone building contact send all broadcast",
        body: ["Open Messages and select New message. Choose one tenant, a whole property, or every tenant. Replies arrive in Messages and by email."],
      },
    ],
  },
  {
    slug: "plans-and-invoices",
    title: "Plans, invoices and payment details",
    kind: "Help article",
    group: "Billing and contract",
    updated: "2026-12-02",
    exact: true,
    sections: [
      {
        id: "plans",
        heading: "What the plans cost",
        aka: "price pricing subscription much expensive starter growth portfolio units",
        body: ["Starter is $49 a month for up to 50 units. Growth is $129 a month for up to 250 units. Portfolio is $299 a month for up to 1,000 units. Paying yearly gives you 2 months free."],
      },
      {
        id: "change-plan",
        heading: "Change your plan",
        aka: "upgrade downgrade switch subscription move bigger smaller",
        body: ["Owners can change the plan in Settings, then Billing. An upgrade starts at once and you pay the difference for the rest of the month. A downgrade starts on your next billing date."],
      },
      {
        id: "invoices",
        heading: "Download an invoice",
        aka: "receipt vat tax bill pdf find get copy",
        body: ["Open Settings, then Billing, then Invoices, and select the download icon. Invoices are also emailed to the billing contact on the day of each payment."],
      },
      {
        id: "card",
        heading: "Update your payment card",
        aka: "credit card expired new billing details replace",
        body: ["Open Settings, then Billing, and select Update card. If a payment has failed, it is tried again as soon as you save the new card."],
      },
    ],
  },
  {
    slug: "cancel-and-refunds",
    title: "Cancel your subscription, and refunds",
    kind: "Help article",
    group: "Billing and contract",
    updated: "2026-11-30",
    exact: true,
    sections: [
      {
        id: "cancel",
        heading: "Cancel your subscription",
        aka: "close account stop leave end lintel quit",
        body: ["Owners can cancel in Settings, then Billing, then Cancel subscription. Monthly plans have no minimum term. You keep access until the end of the period you have paid for."],
      },
      {
        id: "refunds",
        heading: "Refunds",
        aka: "money back refunded policy yearly annual plan",
        body: ["Yearly plans can be refunded in full within 30 days of payment. Monthly payments are not refunded."],
      },
      {
        id: "data",
        heading: "What happens to your data",
        aka: "export delete after cancelling keep stored lose",
        body: ["After you cancel, your data stays available for download for 60 days and is then deleted for good. You can export everything in Settings, then Export account."],
      },
    ],
  },
  {
    slug: "release-notes-december-2026",
    title: "What's new in December 2026",
    kind: "Release note",
    group: "Getting started",
    updated: "2026-12-10",
    sections: [
      {
        id: "text-reminders",
        heading: "Rent reminders by text message",
        aka: "new feature sms update",
        body: ["You can now send rent reminders by text message as well as email. Each plan includes 200 text messages a month."],
      },
      {
        id: "dark-mode",
        heading: "Dark mode",
        aka: "theme appearance night color colour display",
        body: ["Dark mode is available on the web. Open your profile, then Appearance, and choose Dark or Match my device."],
      },
    ],
  },
  {
    slug: "release-notes-november-2026",
    title: "What's new in November 2026",
    kind: "Release note",
    group: "Getting started",
    updated: "2026-11-12",
    sections: [
      {
        id: "zapier",
        heading: "Connect Lintel to other apps with Zapier",
        aka: "integration integrate automation automate slack google sheets connection",
        body: ["Lintel now works with Zapier. Open Settings, then Integrations, and select Connect Zapier. New tenants, payments and maintenance requests can start a Zap."],
      },
      {
        id: "faster-search",
        heading: "Search across everything",
        aka: "find look keyboard shortcut",
        body: ["Press / on any page to search tenants, units, leases and payments in one place."],
      },
    ],
  },
];

export type SectionRef = { article: Article; section: Section; key: string };

export const allSections: SectionRef[] = articles.flatMap((article) =>
  article.sections.map((section) => ({ article, section, key: `${article.slug}#${section.id}` })),
);

export const findSection = (key: string) => allSections.find((s) => s.key === key);

export const sectionText = (s: Section) => [...s.body, ...(s.steps ?? []), s.note ?? ""].join(" ").trim();

export const sectionUrl = (key: string) => `/help/${key}`;
