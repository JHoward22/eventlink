// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import type {
  AutomationRule,
  Campaign,
  Conversation,
  CrewMember,
  Customer,
  Event,
  GHLConfig,
  Message,
  Notification,
  Payout,
  SecurityConfig,
  TicketRecord
} from './types';

export const SEED_EVENTS: Event[] = [
  {
    id: 'evt-4r-3',
    name: '4th Rope: Heels Have Eyes III',
    category: '4th Rope Wrestling',
    date: '2026-12-12',
    time: '19:30',
    venue: 'Buffalo RiverWorks',
    city: 'Buffalo, NY',
    image: 'fourthRopeArena',
    status: 'Live',
    ticketsSold: 842,
    revenue: 68450,
    checkedIn: 0,
    description:
      'Covert Operations presents 4th Rope Wrestling: Heels Have Eyes III live in Buffalo. Championship bouts, ringside VIP access, and live Westside Gunn entrance performance.',
    tableDeposit: 500,
    tableNotes:
      'Ringside VIP Suite includes 6 passes, dedicated server, and backstage meet & greet access.',
    promoCodes: [
      { id: 'pc-1', code: '4THROPE10', discountType: 'percent', value: 10, usageCount: 64, maxUsage: 250 },
      { id: 'pc-2', code: 'BUFFALO20', discountType: 'fixed', value: 20, usageCount: 31, maxUsage: 100 }
    ],
    requiredFields: ['email', 'phone'],
    tiers: [
      { id: 't-4r-1', name: 'General Admission', price: 45, quantity: 600, sold: 512 },
      { id: 't-4r-2', name: 'Floor Ringside', price: 110, quantity: 300, sold: 265 },
      { id: 't-4r-3', name: 'Front Row VIP + M&G', price: 250, quantity: 80, sold: 65 }
    ]
  },
  {
    id: 'evt-wsg-nyc',
    name: 'Westside Gunn: Still Praying Live',
    category: 'Westside Gunn',
    date: '2026-12-19',
    time: '21:00',
    venue: 'Terminal 5',
    city: 'New York, NY',
    image: 'westsideConcert',
    status: 'Live',
    ticketsSold: 1420,
    revenue: 112600,
    checkedIn: 0,
    description:
      'One night only in NYC. Westside Gunn performs live with special guests from Griselda & Covert Operations.',
    tableDeposit: 750,
    tableNotes: 'VIP Balcony box for 8 guests with expedited entry.',
    promoCodes: [
      { id: 'pc-3', code: 'FLYGOD15', discountType: 'percent', value: 15, usageCount: 92, maxUsage: 300 }
    ],
    requiredFields: ['email', 'phone'],
    tiers: [
      { id: 't-wsg-1', name: 'GA Floor', price: 65, quantity: 1200, sold: 1140 },
      { id: 't-wsg-2', name: 'VIP Early Entry + Vinyl', price: 165, quantity: 300, sold: 280 }
    ]
  },
  {
    id: 'evt-4r-after',
    name: 'Covert Ops Official Afterparty',
    category: 'Afterparty',
    date: '2026-12-12',
    time: '23:30',
    venue: 'The Velvet Vault',
    city: 'Buffalo, NY',
    image: 'vipLounge',
    status: 'Live',
    ticketsSold: 145,
    revenue: 5800,
    checkedIn: 0,
    description:
      'Post-show celebration following Heels Have Eyes III. Sounds by DJ Shay Tribute Set & special guests.',
    tableDeposit: 400,
    tableNotes: 'Bottle service required for booth reservations.',
    requiredFields: ['email', 'phone'],
    tiers: [{ id: 't-aft-1', name: 'Afterparty Entry', price: 40, quantity: 200, sold: 145 }]
  },
  {
    id: 'evt-4r-4',
    name: '4th Rope: Championship Night',
    category: '4th Rope Wrestling',
    date: '2027-01-24',
    time: '20:00',
    venue: '2300 Arena',
    city: 'Philadelphia, PA',
    image: 'championshipRing',
    status: 'Draft',
    ticketsSold: 0,
    revenue: 0,
    checkedIn: 0,
    description:
      '4th Rope Wrestling returns to Philadelphia for Championship Night. Full card announcement dropping soon.',
    requiredFields: ['email', 'phone'],
    tiers: [
      { id: 't-phl-1', name: 'GA Bleachers', price: 50, quantity: 700, sold: 0 },
      { id: 't-phl-2', name: 'Ringside Row 1-3', price: 150, quantity: 180, sold: 0 }
    ]
  },
  {
    id: 'evt-4r-2',
    name: '4th Rope: Heels Have Eyes II',
    category: '4th Rope Wrestling',
    date: '2026-08-16',
    time: '19:30',
    venue: 'Buffalo RiverWorks',
    city: 'Buffalo, NY',
    image: 'championshipRing',
    status: 'Ended',
    ticketsSold: 950,
    revenue: 74200,
    checkedIn: 912,
    description: 'Sold-out summer 4th Rope Wrestling showcase in Buffalo.',
    tiers: [
      { id: 't-past-1', name: 'General Admission', price: 45, quantity: 650, sold: 650 },
      { id: 't-past-2', name: 'Ringside', price: 120, quantity: 300, sold: 300 }
    ]
  },
  {
    id: 'template-wrestling',
    name: '4th Rope Wrestling Card',
    category: '4th Rope Wrestling',
    date: '',
    time: '19:30',
    venue: 'Arena Venue',
    city: 'Buffalo, NY',
    image: 'fourthRopeArena',
    status: 'Draft',
    ticketsSold: 0,
    revenue: 0,
    checkedIn: 0,
    isTemplate: true,
    description:
      'Standard 4th Rope live wrestling setup with GA, Floor Ringside, and VIP Meet & Greet tiers.',
    tiers: [
      { id: 'tt-w1', name: 'General Admission', price: 45, quantity: 600, sold: 0 },
      { id: 'tt-w2', name: 'Floor Ringside', price: 110, quantity: 250, sold: 0 },
      { id: 'tt-w3', name: 'Front Row VIP + M&G', price: 250, quantity: 60, sold: 0 }
    ]
  },
  {
    id: 'template-concert',
    name: 'Westside Gunn Live Show',
    category: 'Westside Gunn',
    date: '',
    time: '21:00',
    venue: 'Concert Hall',
    city: 'New York, NY',
    image: 'westsideConcert',
    status: 'Draft',
    ticketsSold: 0,
    revenue: 0,
    checkedIn: 0,
    isTemplate: true,
    description: 'Standard concert setup with GA Floor and VIP Early Entry + Merch Bundle tiers.',
    tiers: [
      { id: 'tt-c1', name: 'GA Floor', price: 65, quantity: 1000, sold: 0 },
      { id: 'tt-c2', name: 'VIP Early Entry + Vinyl', price: 165, quantity: 200, sold: 0 }
    ]
  }
];

export const SEED_CUSTOMERS: Customer[] = [
  {
    id: 'c1',
    name: 'Marcus Vance',
    phone: '(716) 555-0142',
    email: 'marcus.vance@gmail.com',
    city: 'Buffalo, NY',
    lastEvent: '4th Rope: Heels Have Eyes III',
    totalTickets: 6,
    tags: ['VIP', 'Ringside', '4th Rope', 'Repeat'],
    ltv: 1140,
    smsOptIn: true,
    emailOptIn: true,
    ghlSynced: true,
    lifecycleStage: 'VIP',
    tableNumber: 'Ringside Row A · Seats 1-2',
    staffNotes: 'Front row regular. Picked up signed 4th Rope title poster last show.',
    commsLog: [
      {
        id: 'log-1',
        channel: 'sms',
        message: 'Ringside Row A seats confirmed for Dec 12. Use Lane A VIP entrance.',
        sentAt: '2026-11-20 14:25'
      }
    ],
    history: [
      { eventId: 'evt-4r-3', eventName: '4th Rope: Heels Have Eyes III', date: '2026-12-12', tickets: 2, amount: 500 },
      { eventId: 'evt-4r-2', eventName: '4th Rope: Heels Have Eyes II', date: '2026-08-16', tickets: 4, amount: 640 }
    ]
  },
  {
    id: 'c2',
    name: 'Elena Rostova',
    phone: '(917) 555-0188',
    email: 'elena.r@outlook.com',
    city: 'Brooklyn, NY',
    lastEvent: 'Westside Gunn: Still Praying Live',
    totalTickets: 4,
    tags: ['VIP', 'Westside Gunn', 'Table'],
    ltv: 910,
    smsOptIn: true,
    emailOptIn: true,
    ghlSynced: true,
    lifecycleStage: 'VIP',
    tableNumber: 'VIP Balcony Box 2',
    staffNotes: 'VIP Balcony group — confirm 2 bottles on arrival.',
    commsLog: [],
    history: [
      { eventId: 'evt-wsg-nyc', eventName: 'Westside Gunn: Still Praying Live', date: '2026-12-19', tickets: 4, amount: 910 }
    ]
  },
  {
    id: 'c3',
    name: 'Devon Brooks',
    phone: '(716) 555-0194',
    email: 'dbrooks716@yahoo.com',
    city: 'Rochester, NY',
    lastEvent: '4th Rope: Heels Have Eyes III',
    totalTickets: 3,
    tags: ['4th Rope', 'Repeat'],
    ltv: 295,
    smsOptIn: true,
    emailOptIn: true,
    ghlSynced: true,
    lifecycleStage: 'Repeat Fan',
    commsLog: [],
    history: [
      { eventId: 'evt-4r-3', eventName: '4th Rope: Heels Have Eyes III', date: '2026-12-12', tickets: 2, amount: 220 },
      { eventId: 'evt-4r-2', eventName: '4th Rope: Heels Have Eyes II', date: '2026-08-16', tickets: 1, amount: 75 }
    ]
  },
  {
    id: 'c4',
    name: 'Tasha Williams',
    phone: '(215) 555-0137',
    email: 'tasha.w@icloud.com',
    city: 'Philadelphia, PA',
    lastEvent: 'Westside Gunn: Still Praying Live',
    totalTickets: 2,
    tags: ['Westside Gunn'],
    ltv: 130,
    smsOptIn: true,
    emailOptIn: false,
    ghlSynced: false,
    lifecycleStage: 'Ticket Buyer',
    commsLog: [],
    history: [
      { eventId: 'evt-wsg-nyc', eventName: 'Westside Gunn: Still Praying Live', date: '2026-12-19', tickets: 2, amount: 130 }
    ]
  },
  {
    id: 'c5',
    name: 'Andre Holloway',
    phone: '(716) 555-0165',
    email: 'aholloway@covertlist.com',
    city: 'Buffalo, NY',
    lastEvent: '4th Rope: Heels Have Eyes III',
    totalTickets: 8,
    tags: ['VIP', 'Ringside', '4th Rope', 'Westside Gunn'],
    ltv: 1850,
    smsOptIn: true,
    emailOptIn: true,
    ghlSynced: true,
    lifecycleStage: 'VIP',
    staffNotes: 'High LTV collector — always sends merch bundle requests.',
    commsLog: [],
    history: [
      { eventId: 'evt-4r-3', eventName: '4th Rope: Heels Have Eyes III', date: '2026-12-12', tickets: 4, amount: 1000 },
      { eventId: 'evt-wsg-nyc', eventName: 'Westside Gunn: Still Praying Live', date: '2026-12-19', tickets: 4, amount: 850 }
    ]
  }
];

export const SEED_TICKETS: TicketRecord[] = [
  {
    id: 'tk-101',
    code: 'CO-4R-8821',
    eventId: 'evt-4r-3',
    eventName: '4th Rope: Heels Have Eyes III',
    tierName: 'Front Row VIP + M&G',
    quantity: 2,
    pricePaid: 500,
    customerId: 'c1',
    customerName: 'Marcus Vance',
    customerPhone: '(716) 555-0142',
    customerEmail: 'marcus.vance@gmail.com',
    purchasedAt: '2026-11-20 14:22',
    checkedIn: false,
    seatOrTable: 'Ringside Row A · Seats 1-2'
  },
  {
    id: 'tk-102',
    code: 'CO-4R-4419',
    eventId: 'evt-4r-3',
    eventName: '4th Rope: Heels Have Eyes III',
    tierName: 'Floor Ringside',
    quantity: 2,
    pricePaid: 220,
    customerId: 'c3',
    customerName: 'Devon Brooks',
    customerPhone: '(716) 555-0194',
    customerEmail: 'dbrooks716@yahoo.com',
    purchasedAt: '2026-11-21 19:05',
    checkedIn: false
  },
  {
    id: 'tk-103',
    code: 'CO-4R-9012',
    eventId: 'evt-4r-3',
    eventName: '4th Rope: Heels Have Eyes III',
    tierName: 'Front Row VIP + M&G',
    quantity: 4,
    pricePaid: 1000,
    customerId: 'c5',
    customerName: 'Andre Holloway',
    customerPhone: '(716) 555-0165',
    customerEmail: 'aholloway@covertlist.com',
    purchasedAt: '2026-11-18 11:48',
    checkedIn: false,
    seatOrTable: 'Ringside Row A · Seats 5-8'
  },
  {
    id: 'tk-104',
    code: 'CO-WSG-3304',
    eventId: 'evt-wsg-nyc',
    eventName: 'Westside Gunn: Still Praying Live',
    tierName: 'VIP Early Entry + Vinyl',
    quantity: 4,
    pricePaid: 660,
    customerId: 'c2',
    customerName: 'Elena Rostova',
    customerPhone: '(917) 555-0188',
    customerEmail: 'elena.r@outlook.com',
    purchasedAt: '2026-11-19 16:30',
    checkedIn: false,
    seatOrTable: 'VIP Balcony Box 2'
  }
];

export const SEED_CAMPAIGNS: Campaign[] = [
  {
    id: 'cmp-1',
    name: 'Heels Have Eyes III — VIP Ringside Alert',
    channel: 'sms',
    segment: '4th Rope Fans',
    message:
      '4TH ROPE: Heels Have Eyes III in Buffalo is 85% sold out. Only 15 Front Row VIP passes left: covertops.live/4thrope',
    recipientCount: 1840,
    sentAt: 'Nov 24 · 6:00 PM',
    deliveryRate: '99.2%',
    engagementRate: '34.8% CTR',
    status: 'Sent'
  },
  {
    id: 'cmp-2',
    name: 'Westside Gunn NYC — Presale Drop',
    channel: 'both',
    segment: 'VIP & Ringside',
    subject: 'Covert Ops Presale: Westside Gunn Live at Terminal 5',
    message:
      'Presale is open for Westside Gunn: Still Praying Live at Terminal 5. Use code FLYGOD15 at checkout.',
    recipientCount: 920,
    sentAt: 'Nov 21 · 12:00 PM',
    deliveryRate: '98.9%',
    engagementRate: '46.1% Open',
    status: 'Sent'
  }
];

export const SEED_AUTOMATIONS: AutomationRule[] = [
  {
    id: 'auto-1',
    name: 'Ticket Confirmation + QR Pass',
    trigger: 'Immediately on ticket purchase',
    delayLabel: 'Instant (<5s)',
    channel: 'both',
    enabled: true,
    sentCount: 2407,
    template:
      'You’re locked in for {{event_name}}. Present code {{ticket_code}} at the door. Doors open {{event_time}}.'
  },
  {
    id: 'auto-2',
    name: '24-Hour Event Reminder',
    trigger: '24 hours before doors open',
    delayLabel: 'T-24h Scheduled',
    channel: 'sms',
    enabled: true,
    sentCount: 1680,
    template:
      'Reminder: {{event_name}} at {{venue}} is tomorrow! Doors at {{event_time}}. Have your QR pass ready.'
  },
  {
    id: 'auto-3',
    name: 'New Show VIP Presale Alert',
    trigger: 'When a Covert Ops event status switches to Live',
    delayLabel: 'Instant Broadcast',
    channel: 'both',
    enabled: false,
    sentCount: 640,
    template:
      'Covert Operations VIP Alert: {{event_name}} tickets just dropped. Grab ringside & VIP before public on-sale.'
  },
  {
    id: 'auto-4',
    name: 'Post-Show Follow-Up & Merch Drop',
    trigger: '12 hours after event check-in closes',
    delayLabel: 'T+12h Delay',
    channel: 'email',
    enabled: true,
    sentCount: 912,
    template:
      'Thank you for pulling up to {{event_name}}. Replay highlights and limited drop merch are live now.'
  }
];

export const SEED_PAYOUTS: Payout[] = [
  { id: 'pay-1', date: '2026-11-18', amount: 112600, method: 'Stripe · Chase ****4821', status: 'Paid' },
  { id: 'pay-2', date: '2026-10-28', amount: 28900, method: 'Stripe · Chase ****4821', status: 'Paid' },
  { id: 'pay-3', date: '2026-08-19', amount: 74200, method: 'Stripe · Chase ****4821', status: 'Paid' }
];

export const SEED_CREW: CrewMember[] = [
  { id: '1', name: 'Covert Ops HQ', role: 'Owner', phone: '(716) 555-0101' },
  { id: '2', name: 'Derrick Vance', role: 'Head of Security', phone: '(716) 555-0148' },
  { id: '3', name: 'Maya Chen', role: 'VIP & Ringside Host', phone: '(917) 555-0177' }
];

export const SEED_MESSAGES: Message[] = [
  {
    id: 'm1',
    conversationId: 'c-general',
    senderId: 'p1',
    senderName: 'Covert Ops HQ',
    senderRole: 'promoter',
    text: 'Buffalo RiverWorks doors open at 6:30 PM. Ringside VIP check-in uses Lane A.',
    timestamp: '18:10'
  },
  {
    id: 'm2',
    conversationId: 'c-general',
    senderId: 'd1',
    senderName: 'Derrick (Head of Security)',
    senderRole: 'door',
    text: 'Lane A scanner stations tested and online.',
    timestamp: '18:14'
  },
  {
    id: 'm3',
    conversationId: 'c-general',
    senderId: 'd2',
    senderName: 'Maya (VIP Host)',
    senderRole: 'door',
    text: 'Meet & Greet wristbands are staged at the backstage tunnel.',
    timestamp: '18:18'
  },
  {
    id: 'm4',
    conversationId: 'c-derrick',
    senderId: 'd1',
    senderName: 'Derrick (Security)',
    senderRole: 'door',
    text: 'Lane A scanner stations tested and online.',
    timestamp: '18:14'
  },
  {
    id: 'm5',
    conversationId: 'c-maya',
    senderId: 'd2',
    senderName: 'Maya (VIP Host)',
    senderRole: 'door',
    text: 'Need extra VIP lanyards at Will Call.',
    timestamp: '17:55'
  }
];

export const SEED_NOTIFICATIONS: Notification[] = [
  {
    id: 'n1',
    title: 'Ticket Milestone',
    message: '4th Rope: Heels Have Eyes III passed $68,000 in gross ticket sales.',
    timestamp: '1h ago',
    isRead: false,
    type: 'success'
  },
  {
    id: 'n2',
    title: 'Fan profiles updated',
    message: 'New ticket buyers are ready in the native fan workspace.',
    timestamp: '3h ago',
    isRead: false,
    type: 'info'
  },
  {
    id: 'n3',
    title: 'Scanner manifest refreshed',
    message: 'The latest event admissions are ready for offline door testing.',
    timestamp: '2d ago',
    isRead: true,
    type: 'success'
  }
];

export const SEED_GHL_CONFIG: GHLConfig = {
  connected: true,
  locationId: 'co_ghl_buffalo_01',
  autoSyncContacts: true,
  syncPurchaseTags: true,
  webhookUrl: '',
  liveApiConfigured: false
};

export const SEED_SECURITY_CONFIG: SecurityConfig = {
  requirePin: false,
  promoterPin: '4444',
  doorPin: '1234'
};

export const SEED_CONVERSATIONS: Conversation[] = [
  {
    id: 'c-general',
    name: 'Event Night Crew',
    type: 'group',
    lastMessage: 'Meet & Greet wristbands are staged at the tunnel.',
    timestamp: '18:18',
    unreadCount: 2,
    participants: ['p1', 'd1', 'd2']
  },
  {
    id: 'c-derrick',
    name: 'Derrick (Security)',
    type: 'dm',
    lastMessage: 'Lane A scanner stations tested and online.',
    timestamp: '18:14',
    unreadCount: 0,
    participants: ['p1', 'd1']
  },
  {
    id: 'c-maya',
    name: 'Maya (VIP Host)',
    type: 'dm',
    lastMessage: 'Need extra VIP lanyards at Will Call.',
    timestamp: '17:55',
    unreadCount: 1,
    participants: ['p1', 'd2']
  }
];
