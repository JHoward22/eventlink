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
          "One address for everyone: it opens the fan store. Sign in from Profile and the app takes you to your screens: managers and full-access staff to operations, door scanner staff to the scanner. Fans only ever see the fan store and their own tickets.",
          "Fans see events only once they're published here, plus past events.",
        ],
      },
      {
        heading: "Getting around",
        audience: "full",
        points: [
          "The bottom bar has Home, Events, the + button for quick actions, Campaigns and Settings. On a computer the same places are in the sidebar.",
          "Home shows your next event, quick links, the sales overview and recent activity.",
          "The + button opens quick actions: New event (managers), Event setup, the door scanner, reports, finances (if you have access) and a fan preview of the store.",
          "Look for a ? or “How … works” button on a screen: it opens a short explanation of that screen.",
        ],
      },
      {
        heading: "Door scanner staff",
        points: [
          "With door scanner access, signing in opens straight to the scanner: for every event, or only the events a manager picked for you. Everything else stays with your managers.",
        ],
      },
    ],
  },
  {
    id: "events",
    title: "Events & ticket setup",
    summary: "Creating events, ticket types, codes and the public page.",
    audience: "full",
    sections: [
      {
        heading: "Create an event",
        steps: [
          "Open Events and tap New (or + › New event). Managers only.",
          "Basics: the event type, name, codename (optional), client, city and venue, date and key times. A venue you type can be saved to Venues.",
          "Crew: Autofill puts the 4th Rope personnel from Crew in their roles (the default for 4th Rope shows), or choose Enter manually. Pick team logins or Crew contacts, or type a name.",
          "Paperwork: add timeline tasks. Files go in the event's Files page in Covert OS after it's created.",
          "Review: leave Set up tickets next on and tap Create workspace. Ticket setup opens for the new event.",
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
          "For a free event or guest list, tap Add an RSVP. RSVPs are always free and buyers pay no fees. Set the number of spots.",
          "Add perks to a ticket the same way (pick or type), with details if needed. More options has the type, who can buy it, limits and a release window.",
          "To remove a ticket, perk, table or code, tap its bin and save. Tickets that already have sales can't be removed; lower the number of tickets to what's sold instead.",
          "Fill in the buyer policies; a preset fills them all in.",
          "Tap Save draft to keep it hidden, or Publish to put it on sale.",
        ],
        points: [
          "Once it's published, tap Edit, make your changes and Save changes. Unpublish hides the ticket page again.",
          "If something is missing, the message above the buttons lists exactly what to fix.",
          "Share the ticket link from the published message or the event's Settings tab.",
        ],
      },
      {
        heading: "Codes, perks and reserved seats",
        points: [
          "Access codes unlock hidden tickets; discount codes take an amount or a percentage off. Each can have a maximum number of uses and a valid-from / valid-until window.",
          "Perks list what comes with a ticket, such as a meet and greet or merch.",
          "Reserved units hold specific seats or tables, and tickets marked staff only never appear in the store.",
          "Tickets can share one inventory pool, so a show's total capacity is never oversold.",
        ],
      },
    ],
  },
  {
    id: "event-page",
    title: "The event page",
    summary: "Everything about one event, tab by tab.",
    audience: "full",
    sections: [
      {
        heading: "Tabs",
        points: [
          "Overview and Analytics: this event's sales, page visits, conversion and tickets by type.",
          "Attendees: everyone with a ticket, and who has checked in.",
          "Tickets: promo codes and complimentary tickets for this event.",
          "Orders: this event's orders (see Orders below).",
          "Marketing: New, Upcoming, Sent, Automations and Tracking links, all for this event only.",
          "Team: Door scanners, Check-ins and Full access for this event.",
          "Settings: publish or unpublish, copy the ticket link, preview the fan page and export the attendee list.",
        ],
      },
      {
        heading: "Orders",
        steps: [
          "Open Orders (or an event's Orders tab). Search by name, email, phone, order number or promo code, or filter: Paid, Partly refunded, Refunded or Door & comps.",
          "Tap an order to see its tickets (and who checked in), the payment (discount, service fee, refunds) and its history (placed, tickets emailed, refunds).",
          "From there: Resend tickets (same QR codes), Refund, Message, Email or Copy order number.",
          "Tap Select to pick orders, or tick Select all for everything the filter shows. Then: Resend tickets, Message buyers, Export, or Refund in full (Owner/Admins and Managers; it asks first).",
        ],
        points: [
          "Each order shows where it came from: online, door or comp, plus the promo code and tracking link used.",
          "Fans can ask to cancel. Requests are pinned at the top of Orders; approving a paid order opens its refund.",
        ],
      },
      {
        heading: "Team: door scanners",
        audience: "team",
        steps: [
          "Open the event › Team › Door scanners.",
          "Tap Add door scanner, search your team and tap Add. They can now scan this event only and open the app straight to the scanner.",
          "Tap Remove to take it away.",
        ],
        points: [
          "Check-ins shows how the door is going: checked in out of valid tickets, by ticket type, and the latest arrivals.",
          "Someone new? An Owner/Admin adds them in Settings › Team & access › Add team member first.",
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
          "Managers: open the event and tap Scan to scan that show. Or open the scanner from + › Door scanner or Settings › Open Scanner and choose the show.",
          "Tap Open Camera QR Scanner and point the camera at the ticket. Green means admitted; anything else says why (already used, wrong event, refunded).",
          "No QR code? Use Guest Lookup to search by name, phone or ticket code and check them in from there.",
        ],
      },
      {
        heading: "Lists and walk-ups",
        points: [
          "Checked-In Guests shows everyone admitted so far; the VIP & Ringside list shows premium passes for the show.",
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
    summary: "Blasts, automations, tracking links and the customer CRM.",
    audience: "full",
    sections: [
      {
        heading: "Send a blast",
        steps: [
          "Open Campaigns › New, or an event's Marketing tab for messages about that event only.",
          "Start with: a template or a blank message, and which event it's about. The event name, venue, date and links fill in.",
          "Who gets it: ticket holders, everyone subscribed, past attendees or repeat buyers. If nobody can receive it, it says why and offers the other channel when that works.",
          "Message: write it, then use Send a test to me to see it arrive (marked [Test]).",
          "When: send now, pick a suggested time (like 3 hours before doors) or choose your own.",
        ],
        points: [
          "Only fans who opted in to email or SMS marketing receive blasts.",
          "Upcoming lists scheduled messages. Sent shows each one's results (sent, delivered, opened, clicked, failed), grouped by month. Opens are approximate.",
          "Use again (on a sent message) copies it into a new one.",
        ],
      },
      {
        heading: "Automations",
        points: [
          "Automations send themselves, one person at a time, when something happens: a purchase, an upcoming show, a change.",
          "Recommended ones switch on with one tap. Always sent ones (like order confirmations) can be reworded but not switched off. Custom ones are your own rules.",
          "An event's Marketing › Automations holds rules for that event only; Campaigns › Automations holds the ones for every event.",
        ],
      },
      {
        heading: "Tracking links",
        steps: [
          "Open an event › Marketing › Tracking links.",
          "Name a link for each place you promote it (Instagram bio, a flyer, each promoter) and tap Create link. A custom code and UTM tags are optional.",
          "Copy the link, or download its QR code for print.",
        ],
        points: [
          "Each link shows visits, orders, tickets, ticket sales and how many visitors bought. A fan who arrives through a link and buys within 7 days counts for it.",
          "Archive a link to stop it counting new visits; its results stay.",
        ],
      },
      {
        heading: "Customer CRM",
        points: [
          "Settings › Customer CRM has every fan: contact details, consent, tickets bought, lifetime spend and last show.",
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
          "Open Settings › Integrations (or Finances) and tap Connect Stripe. Stripe asks for your business and bank details.",
          "Once Stripe approves the account, card payments and payouts switch on.",
        ],
      },
      {
        heading: "Withdraw",
        points: [
          "Available to withdraw is what you can send to your bank now; On the way is already heading there.",
          "Tap Withdraw and enter an amount. Payout history lists past withdrawals.",
        ],
      },
      {
        heading: "Refund an order",
        steps: [
          "Open the order from Orders, or search under Finances › Refund an order (buyer name, email or order number).",
          "Choose the whole order, chosen tickets or an amount, and a reason. The sheet shows what the buyer gets back.",
          "Confirm. The refund comes out of your balance and the refunded tickets stop working at the door.",
        ],
        points: [
          "Buyers get back what they paid, service fee included. The organization covers the fee share from its balance; the platform keeps the fee it collected.",
          "To refund many orders at once, use Select in Orders, then Refund in full.",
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
          "Download it, or share it straight to email or another app.",
        ],
      },
    ],
  },
  {
    id: "team",
    title: "Team & access",
    summary: "Who can use Covert Tickets, what they can do, and adding people.",
    audience: "team",
    sections: [
      {
        heading: "Choose someone's access",
        steps: [
          "Open Settings › Team & access. Staff is the first tab; use the search and the filters (Full, Door · every event, Door · chosen events, No access) to find people.",
          "Pick a level for each person: Full access, Door · every event, Door · chosen events (then tick the events they can scan) or No access.",
        ],
        points: [
          "Full access covers events, orders, refunds, campaigns, reports and the scanner. Door access is the scanner only.",
          "Owner/Admins and Managers always have full access, including the Stripe balance, withdrawals and refunds. Only they can change access.",
          "The same setting is in Covert OS under Settings › Admin › People, so you can change it from either app.",
        ],
      },
      {
        heading: "Add a team member",
        steps: [
          "Open Settings › Team & access and tap Add team member (Owner/Admins only).",
          "Enter their name and email. A temporary password is filled in; you can change it.",
          "Pick their Covert Tickets access (and the events, for Door · chosen events), then tap Add to team.",
          "Tap Copy sign-in details and send them to the person. No email is sent.",
        ],
        points: [
          "They show under Not signed in yet until their first sign-in (to Covert Tickets or Covert OS). Their access starts then, and they're asked to choose their own password.",
          "New people join as Staff. Making someone a Manager is done in Covert OS.",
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
          "Send yourself a test from each card.",
        ],
        points: [
          "“Where do I find these?” on each card shows where to get the keys.",
          "Every key is checked with the provider before it's saved, stored encrypted and never shown again. Change account replaces it; Disconnect deletes it.",
          "A connection that stops working is marked Needs attention, with the provider's reason.",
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
          "Settings › Integrations shows the platform setup checklist (Stripe keys, webhooks, default email and SMS, delivery).",
          "Only the platform owner sees these. Organizations can't change the fee.",
        ],
      },
    ],
  },
  {
    id: "app",
    title: "Settings & help",
    summary: "Notifications, haptics, installing the app and fixing common problems.",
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
          "Can't sign in: use the same email and password as Covert OS. New team members use the temporary password they were given. Ask an Owner/Admin to reset it if it's forgotten.",
          "A screen says you don't have access: ask a manager to check your level in Team & access.",
          "It says it couldn't check your access: that's the connection, not your access. Tap Try again once you're back online.",
          "Scanning says the offline list expired: reconnect and reopen the scanner for the show to refresh it.",
          "Card payments are off: an Owner/Admin needs to finish connecting Stripe in Settings › Integrations, and the platform must have payments switched on.",
          "Messages aren't going out: connect an email account or Twilio in Settings › Integrations. The banner there shows whether delivery is running.",
        ],
      },
    ],
  },
];
