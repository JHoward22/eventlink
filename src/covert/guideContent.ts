import type { AccessInfo } from "./types";

/**
 * Settings › Guide for the Covert Tickets staff app (never shown in the fan store). Each topic and
 * section says who it's for, so people only read about what they can actually do. Keep it in step
 * with the app when a feature changes, the same way Covert OS keeps src/lib/guide-content.ts.
 */
export type GuideAudience =
  /** Everyone signed in to the staff app, door scanner staff included. */
  | "all"
  /** Full access and up (managers, organization owners/admins, full-access staff). */
  | "full"
  /** Can see the organization's Stripe balance, withdraw and refund. */
  | "finance"
  /** Can choose other people's access. */
  | "team"
  /** The platform owner. */
  | "platform";

export interface GuideSection {
  heading: string;
  audience?: GuideAudience;
  steps?: string[];
  points?: string[];
}

export interface GuideTopic {
  id: string;
  title: string;
  summary: string;
  audience: GuideAudience;
  sections: GuideSection[];
}

export function canRead(access: AccessInfo, audience: GuideAudience = "all"): boolean {
  switch (audience) {
    case "all":
      return access.level !== "none";
    case "full":
      return !access.doorOnly && access.level !== "none";
    case "finance":
      return access.finance;
    case "team":
      return access.canManageTeam;
    case "platform":
      return access.platformAdmin;
  }
}

/** The topics and sections this person can use. */
export function guideFor(access: AccessInfo): GuideTopic[] {
  return GUIDE_TOPICS.filter((topic) => canRead(access, topic.audience))
    .map((topic) => ({
      ...topic,
      sections: topic.sections.filter((section) => canRead(access, section.audience)),
    }))
    .filter((topic) => topic.sections.length > 0);
}

export const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: "start",
    title: "Getting started",
    summary: "What Covert Tickets does and how it fits with Covert OS.",
    audience: "all",
    sections: [
      {
        heading: "Covert Tickets and Covert OS",
        audience: "full",
        points: [
          "Covert Tickets sells and scans tickets for the events your team runs in Covert OS. Both apps share one account and one database.",
          "Managers create events here (Events › New, or + › New event) or in Covert OS. Both use the same wizard and make the same event: it shows up in both apps, with its crew, checklist and production channel in Covert OS and its ticket setup here.",
          "Fans never see this side of the app. They buy from the public store page for each event.",
        ],
      },
      {
        heading: "Getting around",
        audience: "full",
        points: [
          "The bottom bar has Home, Events, the + button for quick actions, Campaigns and Settings. On a computer the same places are in the sidebar.",
          "Home shows your next event, quick links, the sales overview and recent activity.",
          "The + button opens quick actions: new event (managers), event setup, the door scanner, reports, finances (if you have access) and a fan preview of the store.",
        ],
      },
      {
        heading: "Door scanner staff",
        points: [
          "With door scanner access, the app opens straight to the scanner: for every event, or only the events a manager picked for you. Everything else stays with your managers.",
        ],
      },
    ],
  },
  {
    id: "events",
    title: "Events & ticket setup",
    summary: "Products, prices, release windows, codes and the public page.",
    audience: "full",
    sections: [
      {
        heading: "Create an event",
        steps: [
          "Open Events and tap New (or + › New event). Managers only.",
          "Basics: the event type, name, codename (optional), client, city and venue, date and key times. A venue you type can be saved to Venues.",
          "Crew: Autofill puts the 4th Rope personnel from Crew in their roles (the default for 4th Rope shows), or Enter manually. Pick team logins or Crew contacts, or type a name.",
          "Paperwork: add timeline tasks. Files go in the event's Files page in Covert OS after it's created.",
          "Review, leave Set up tickets next on, and tap Create workspace. Ticket setup opens for the new event.",
        ],
        points: [
          "It's the same wizard as Covert OS and creates the same event: the readiness checklist for its type, the crew, the key times in the brief and a production channel.",
        ],
      },
      {
        heading: "Set up tickets for an event",
        steps: [
          "Open Events and tap the event (or use + › Event setup for the next one, or Set up tickets from the event in Covert OS). New events from Covert OS appear within a few seconds.",
          "The setup opens as a summary. Tap Edit to change it.",
          "Add a ticket for each kind: pick a name from the list (General Admission, VIP, Early Bird…) or type your own, then the price and the number of tickets. Add a description if buyers need details.",
          "For a free event or guest list, tap Add an RSVP: RSVPs are always free and buyers pay no fees. Set the number of spots.",
          "To remove a ticket, perk, table or code, tap its bin and save. Tickets that already have sales can't be removed; lower the number of tickets to what's sold instead.",
          "Add perks to a ticket the same way (pick or type), with details if needed. More options has the type, who can buy it, limits and a release window.",
          "Fill in the buyer policies; a preset fills them all in.",
          "Tap Save draft to keep it hidden, or Publish to put it on sale. You'll see a message either way, and the summary shows what's saved.",
        ],
        points: [
          "Once it's published, Publish goes away: tap Edit, make your changes and Save changes. Unpublish hides the ticket page again.",
          "If something is missing, the message above the buttons lists exactly what to fix.",
          "Share the ticket link from the published message or the event's Settings tab.",
        ],
      },
      {
        heading: "Codes, perks and reserved seats",
        points: [
          "Access codes unlock hidden products; discount codes take an amount or a percentage off. Each can have a maximum number of uses and a valid-from / valid-until window.",
          "Included perks (entitlements) list what comes with a ticket, such as a meet and greet or merch.",
          "Reserved units hold specific seats or tables, and products marked staff only never appear in the store.",
          "Products can share one inventory pool, so a show's total capacity is never oversold.",
        ],
      },
      {
        heading: "Orders",
        steps: [
          "Open Orders (or an event's Orders tab) and search by name, email, phone, order number or promo code, or filter: Paid, Partly refunded, Refunded, Door & comps.",
          "Tap an order to see its tickets (and who checked in), the payment (discount, service fee, refunds) and its history (placed, tickets emailed, refunds).",
          "From there: Resend tickets (same QR codes), Refund, Message, Email or copy the order number.",
          "Tap Select to pick orders, or Select all for everything the filter shows, then Resend tickets, Message buyers, Export, or Refund in full (owners and admins; it asks first).",
        ],
        points: [
          "Each order shows where it came from: online, door or comp, plus the promo code and tracking link used.",
          "Fans can ask to cancel. Requests are pinned at the top of Orders; approving a paid order opens its refund.",
        ],
      },
      {
        heading: "Tracking links",
        steps: [
          "Open an event › Marketing › Tracking links.",
          "Name a link for each place you promote it (Instagram bio, a flyer, each promoter) and tap Create link. A custom code and UTM tags are optional.",
          "Copy the link or download its QR code for print.",
        ],
        points: [
          "Each link shows visits, orders, tickets, ticket sales and how many visitors bought. A fan who arrives through a link and buys within 7 days counts for it.",
          "Archive a link to stop it counting new visits; its results stay.",
        ],
      },
    ],
  },
  {
    id: "door",
    title: "Door scanner",
    summary: "Checking people in, guest lookup, walk-ups and working offline.",
    audience: "all",
    sections: [
      {
        heading: "Check people in",
        steps: [
          "Open the scanner (+ › Door scanner, or Settings › Open Scanner) and choose the show.",
          "Tap Open Camera QR Scanner and point the camera at the ticket. Green means admitted; anything else says why (already used, wrong event, refunded).",
          "No QR code? Use Guest Lookup to search by name, phone or ticket code and check them in from there.",
        ],
      },
      {
        heading: "Lists and walk-ups",
        points: [
          "Checked-In Guests shows everyone admitted so far; the VIP & Ringside List shows premium passes for the show.",
          "Walk-Up / Door Comp issues a ticket at the door for a name and phone number.",
        ],
      },
      {
        heading: "When the signal drops",
        points: [
          "Open the scanner for the show while you're still connected, before doors open. That saves the show's ticket list on the device so scanning keeps working offline.",
          "Offline scans are marked provisional and sync when the connection returns.",
          "If two devices admitted the same ticket while offline, the first accepted scan wins and the other appears under Offline Scan Conflicts for a manager to review.",
        ],
      },
    ],
  },
  {
    id: "messages",
    title: "Campaigns & fans",
    summary: "Blasts, automations and the customer CRM.",
    audience: "full",
    sections: [
      {
        heading: "Send a blast",
        steps: [
          "Open Campaigns › New, or an event's Marketing tab for messages about that event only.",
          "1 Start with: a template or a blank message (and which event it's about). The event name, venue, date and links fill in.",
          "2 Who gets it: ticket holders, everyone subscribed, past attendees or repeat buyers. If nobody can receive it, it says why and offers the other channel when that works.",
          "3 Message: write it, then Send a test to me to see it arrive (marked [Test]).",
          "4 When: send now, pick a suggested time (like 3 hours before doors) or choose your own.",
        ],
        points: [
          "Only fans who opted in to email or SMS marketing receive marketing blasts.",
          "Upcoming lists scheduled messages; Sent shows each one's results (sent, delivered, opened, clicked, failed) grouped by month. Opens are approximate.",
        ],
      },
      {
        heading: "Automations",
        points: [
          "Automations send messages on their own, such as order confirmations and day-of-show reminders. Turn each one on or off in Campaigns.",
        ],
      },
      {
        heading: "Customer CRM",
        points: [
          "Customer CRM (Settings) has every fan: contact details, consent, tickets bought, lifetime spend and last show.",
          "Sort and filter into smart lists, or add a contact by hand.",
        ],
      },
    ],
  },
  {
    id: "money",
    title: "Finances & refunds",
    summary: "Getting paid, withdrawing and refunding orders.",
    audience: "finance",
    sections: [
      {
        heading: "Get paid",
        steps: [
          "Open Settings › Finances and tap Connect Stripe to get paid. Stripe asks for your business and bank details.",
          "Once Stripe approves the account, card payments and payouts switch on.",
        ],
      },
      {
        heading: "Withdraw",
        points: [
          "Available to withdraw is what you can send to your bank now; On the way is already heading there.",
          "Tap Withdraw to your bank and enter an amount. Payout history lists past withdrawals.",
        ],
      },
      {
        heading: "Refund an order",
        steps: [
          "In Finances, use Find an order (buyer name, email or order number), or open the order from Orders.",
          "Choose the tickets or amount and a reason. The sheet shows what the buyer gets back.",
          "Confirm. The refund comes out of your balance and the tickets stop working at the door.",
        ],
        points: [
          "The service fee is set by the platform. When a refund includes it, the organization covers that share from its balance; the platform keeps the fee it collected.",
        ],
      },
    ],
  },
  {
    id: "reports",
    title: "Reports",
    summary: "Sales, refunds and attendance, and exporting them.",
    audience: "full",
    sections: [
      {
        heading: "Read and export reports",
        steps: [
          "Open Reports (from + or Settings) and pick the event and period.",
          "Tap Export report, choose what to include and the format: CSV, Excel workbook or PDF report.",
          "Download it, or Share it straight to email or another app.",
        ],
      },
    ],
  },
  {
    id: "team",
    title: "Team & access",
    summary: "Who can use Covert Tickets and what they can do.",
    audience: "team",
    sections: [
      {
        heading: "Choose someone's access",
        steps: [
          "Open Settings › Team & access.",
          "Pick a level for each person: Full access (events, orders, refunds, campaigns, reports and the scanner), Door · every event (scans tickets at every event, nothing else), Door · chosen events (then tick the events they can scan) or No access.",
          "To give someone the door at one event, open the event › Team › Door scanners › Add door scanner and pick them; Remove takes it away. Check-ins shows how the door is going, and Full access lists who can run the event.",
        ],
        points: [
          "Owner/Admins and Managers always have full access, including the Stripe balance, withdrawals and refunds. Only they can give or take door access.",
          "The same setting is in Covert OS under Settings › Admin › People, so you can change it from either app.",
        ],
      },
    ],
  },
  {
    id: "integrations",
    title: "Integrations",
    summary: "Connect Stripe, your email account and Twilio.",
    audience: "team",
    sections: [
      {
        heading: "Connect your accounts",
        steps: [
          "Open Settings › Integrations (managers only).",
          "Stripe: tap Connect Stripe and fill in Stripe's form. Ticket money then lands in your own Stripe balance; withdraw it from Finances.",
          "Email: pick Resend or SendGrid, paste an API key and the address emails come from. The domain must be verified with the provider first.",
          "SMS: paste your Twilio Account SID, Auth Token and the number (or Messaging Service) to send from.",
          "Send yourself a test from each card. A connection that stops working is marked Needs attention with the provider's reason.",
        ],
        points: [
          "Every key is checked with the provider before it's saved, stored encrypted, and never shown again. Change account replaces it; Disconnect deletes it.",
          "Without your own email or Twilio account, messages use the platform's default if there is one. Campaigns says so when nothing can send.",
          "Texting US numbers needs A2P 10DLC registration in Twilio.",
          "The banner at the top shows whether automatic delivery is running and how many messages are waiting.",
        ],
      },
    ],
  },
  {
    id: "platform",
    title: "Platform console",
    summary: "Service fees and the platform's own balance.",
    audience: "platform",
    sections: [
      {
        heading: "Platform console",
        points: [
          "Settings › Platform console sets the service fee buyers pay and shows the platform's fee balance and every connected organization.",
          "Only the platform owner sees this. Organizations can't change the fee.",
        ],
      },
    ],
  },
  {
    id: "app",
    title: "Settings & help",
    summary: "Notifications, haptics and fixing common problems.",
    audience: "all",
    sections: [
      {
        heading: "Your settings",
        audience: "full",
        points: [
          "Notifications: choose which alerts (new sales, door scans, refund requests) appear in your Activity feed.",
          "Haptic feedback: a light tap on your phone when you press buttons and scan, the same as Covert OS. Turn it off in Settings if you prefer.",
          "Preview Fan Store shows the buying experience exactly as fans see it.",
        ],
      },
      {
        heading: "Install the app",
        steps: [
          "Open Settings › Install app (door scanner staff: open Covert Tickets in the browser and use the browser's menu).",
          "Tap Install, or follow the steps shown for your phone or computer (on iPhone: Share › Add to Home Screen).",
          "Open Covert Tickets from its new icon. After it has been opened once online, it opens without a signal too.",
        ],
        points: [
          "Before doors, open the scanner for the show while you're still connected, so its ticket list is saved for offline scanning.",
        ],
      },
      {
        heading: "Something isn't working",
        points: [
          "Can't sign in: use the same email and password as Covert OS. Ask an Owner/Admin to reset you if you've forgotten it.",
          "A screen says you don't have access: ask a manager to check your level in Team & access.",
          "It says it couldn't check your access: that's the connection, not your access. Tap Try again once you're back online.",
          "Scanning says the offline list expired: reconnect and reopen the scanner for the show to refresh it.",
          "Card payments are off: an Owner/Admin needs to finish connecting Stripe in Finances.",
        ],
      },
    ],
  },
];
