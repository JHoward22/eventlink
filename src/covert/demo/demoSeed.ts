// @ts-nocheck -- deterministic browser-demo fixture builder
import { serviceFeeFor } from "../fees";
import { SEED_CONVERSATIONS, SEED_GHL_CONFIG, SEED_MESSAGES } from "../seedData";
import type {
  AuditEvent,
  AutomationRule,
  Campaign,
  Customer,
  Dispute,
  Event,
  EventCategory,
  EventLink,
  Order,
  OrderSource,
  PublicEventDetails,
  RefundRecord,
  MockExternalTicket,
  PublicOrganization,
  ScanEvent,
  TicketRecord,
  TicketTier,
} from "../types";
import type { MockFinanceState, TicketingSnapshot } from "../services/TicketingService";

export const DEMO_SEED_VERSION = 5;

/** The demo's one organization: its public page is /demo. */
export const DEMO_ORGANIZATION: PublicOrganization = {
  id: "00000000-0000-4000-8000-00000000d0e0",
  name: "EventLink Demo",
  slug: "demo",
  bio: "Wrestling, comedy and late shows. Tickets here, on Posh and on Eventbrite.",
  links: [
    { kind: "instagram", url: "https://instagram.com/eventlink" },
    { kind: "website", url: "https://eventlink.example" },
  ],
};
export const DEMO_VIEWER_CUSTOMER_ID = "fan-demo-viewer";

const DAY_MS = 86_400_000;
const money = (value: number) => Math.round(value * 100) / 100;
const iso = (value: Date | number) => new Date(value).toISOString();

export function demoSeedDate(value = new Date()) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function mulberry32(seed: number) {
  return () => {
    let value = (seed += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function hashSeed(value: string) {
  let hash = 2_166_136_261;
  for (const char of value) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

function mockSignature(value: string) {
  let hash = 2_166_136_261;
  for (const char of `covert-tickets-demo-secret:${value}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36).toUpperCase();
}

function mockQr(code: string, eventId: string) {
  const body = `${eventId}|${code}`;
  return `ctk.mock.v1|${body}|${mockSignature(body)}`;
}

type DemoTier = {
  name: string;
  price: number;
  capacity: number;
  target: number;
  kind?: TicketTier["kind"];
  zone?: string;
  perks: string[];
};

type DemoEvent = {
  id: string;
  name: string;
  category: EventCategory;
  dayOffset: number;
  venue: string;
  city: string;
  address: string;
  region: string;
  coordinates: [number, number];
  image: string;
  tiers: DemoTier[];
};

const BLUEPRINTS: DemoEvent[] = [
  {
    id: "demo-u1",
    name: "Fourth Rope: Gold Rush",
    category: "4th Rope Wrestling",
    dayOffset: 18,
    venue: "Ironworks Hall",
    city: "Atlanta",
    address: "184 Foundry Walk",
    region: "GA",
    coordinates: [33.755, -84.39],
    image: "fourthRopeArena",
    tiers: [
      {
        name: "General Admission",
        price: 38,
        capacity: 180,
        target: 100,
        perks: ["Arena admission"],
      },
      {
        name: "Ringside Reserved",
        price: 78,
        capacity: 130,
        target: 90,
        zone: "Ringside",
        perks: ["Reserved ringside chair", "Early entry"],
      },
      {
        name: "Gold Corner VIP",
        price: 145,
        capacity: 50,
        target: 35,
        zone: "VIP",
        perks: ["Front-row seat", "Meet and greet", "Event poster"],
      },
    ],
  },
  {
    id: "demo-u2",
    name: "Midnight Frequency",
    category: "Westside Gunn",
    dayOffset: 34,
    venue: "Signal Room",
    city: "Brooklyn",
    address: "72 Meridian Street",
    region: "NY",
    coordinates: [40.678, -73.944],
    image: "westsideConcert",
    tiers: [
      { name: "Floor", price: 55, capacity: 220, target: 120, perks: ["Standing floor access"] },
      {
        name: "Balcony",
        price: 82,
        capacity: 110,
        target: 65,
        zone: "Balcony",
        perks: ["Reserved balcony seat", "Private bar access"],
      },
      {
        name: "Artist Lounge",
        price: 175,
        capacity: 45,
        target: 25,
        zone: "Lounge",
        perks: ["Lounge access", "Commemorative laminate", "Priority entry"],
      },
    ],
  },
  {
    id: "demo-u3",
    name: "Neon District After Dark",
    category: "Afterparty",
    dayOffset: 52,
    venue: "The Halcyon",
    city: "Chicago",
    address: "915 Kinzie Avenue",
    region: "IL",
    coordinates: [41.889, -87.651],
    image: "vipLounge",
    tiers: [
      {
        name: "Advance Entry",
        price: 30,
        capacity: 180,
        target: 115,
        perks: ["Entry before midnight"],
      },
      {
        name: "Anytime Entry",
        price: 48,
        capacity: 130,
        target: 80,
        perks: ["Anytime admission", "Express line"],
      },
      {
        name: "Velvet Booth Deposit",
        price: 220,
        capacity: 45,
        target: 30,
        kind: "deposit",
        zone: "Booths",
        perks: ["Reserved booth", "Dedicated host"],
      },
    ],
  },
  {
    id: "demo-u4",
    name: "The Collectors Market",
    category: "Pop-Up",
    dayOffset: 78,
    venue: "Union Arcade",
    city: "Charlotte",
    address: "410 Trade Passage",
    region: "NC",
    coordinates: [35.227, -80.843],
    image: "championshipRing",
    tiers: [
      {
        name: "Free RSVP",
        price: 0,
        capacity: 160,
        target: 90,
        kind: "rsvp",
        perks: ["Timed market entry"],
      },
      {
        name: "Early Access",
        price: 22,
        capacity: 110,
        target: 70,
        perks: ["One-hour early entry", "Limited tote"],
      },
      {
        name: "Collector Preview",
        price: 65,
        capacity: 40,
        target: 25,
        zone: "Preview",
        perks: ["Private preview", "Vendor gift pack"],
      },
    ],
  },
  {
    id: "demo-u5",
    name: "Fourth Rope: Heat Check",
    category: "4th Rope Wrestling",
    dayOffset: 126,
    venue: "Southline Pavilion",
    city: "Nashville",
    address: "260 Ember Lane",
    region: "TN",
    coordinates: [36.162, -86.781],
    image: "championshipRing",
    tiers: [
      {
        name: "Upper Bowl",
        price: 32,
        capacity: 210,
        target: 110,
        zone: "Upper Bowl",
        perks: ["Upper bowl admission"],
      },
      {
        name: "Lower Bowl",
        price: 62,
        capacity: 150,
        target: 75,
        zone: "Lower Bowl",
        perks: ["Lower bowl seat", "Dedicated entrance"],
      },
      {
        name: "Walkout Experience",
        price: 155,
        capacity: 48,
        target: 30,
        zone: "Floor",
        perks: ["Floor seat", "Walkout photo", "Early entry"],
      },
    ],
  },
  {
    id: "demo-p1",
    name: "Fourth Rope: Winter War",
    category: "4th Rope Wrestling",
    dayOffset: -12,
    venue: "Crown Foundry",
    city: "Baltimore",
    address: "801 Harbor Forge",
    region: "MD",
    coordinates: [39.29, -76.612],
    image: "fourthRopeArena",
    tiers: [
      { name: "Arena Entry", price: 40, capacity: 190, target: 120, perks: ["Arena admission"] },
      {
        name: "Floor Reserved",
        price: 84,
        capacity: 140,
        target: 95,
        zone: "Floor",
        perks: ["Reserved floor seat", "Early doors"],
      },
      {
        name: "Champion Package",
        price: 165,
        capacity: 50,
        target: 35,
        zone: "VIP",
        perks: ["Front row", "Signed print", "Meet and greet"],
      },
    ],
  },
  {
    id: "demo-p2",
    name: "Noir Soundstage",
    category: "Westside Gunn",
    dayOffset: -29,
    venue: "Blackbird Terminal",
    city: "Detroit",
    address: "133 Cass Exchange",
    region: "MI",
    coordinates: [42.331, -83.046],
    image: "westsideConcert",
    tiers: [
      { name: "Standing Room", price: 50, capacity: 220, target: 130, perks: ["Main room access"] },
      {
        name: "Mezzanine",
        price: 88,
        capacity: 115,
        target: 75,
        zone: "Mezzanine",
        perks: ["Reserved view", "Private bar"],
      },
      {
        name: "Backstage Reception",
        price: 195,
        capacity: 42,
        target: 30,
        zone: "Backstage",
        perks: ["Reception access", "Priority entry", "Merch pack"],
      },
    ],
  },
  {
    id: "demo-p3",
    name: "Chrome Room Sessions",
    category: "Afterparty",
    dayOffset: -58,
    venue: "Chrome Room",
    city: "Miami",
    address: "25 Biscayne Court",
    region: "FL",
    coordinates: [25.775, -80.19],
    image: "vipLounge",
    tiers: [
      { name: "Before 11", price: 28, capacity: 170, target: 110, perks: ["Entry before 11 PM"] },
      { name: "Open Entry", price: 46, capacity: 135, target: 85, perks: ["Anytime entry"] },
      {
        name: "Sky Booth",
        price: 240,
        capacity: 45,
        target: 30,
        kind: "deposit",
        zone: "Sky Booths",
        perks: ["Reserved booth", "Express entry"],
      },
    ],
  },
  {
    id: "demo-p4",
    name: "Archive Goods Weekend",
    category: "Pop-Up",
    dayOffset: -91,
    venue: "Paper Mill Exchange",
    city: "Philadelphia",
    address: "604 Archway Row",
    region: "PA",
    coordinates: [39.952, -75.165],
    image: "championshipRing",
    tiers: [
      {
        name: "Market RSVP",
        price: 0,
        capacity: 160,
        target: 105,
        kind: "rsvp",
        perks: ["Market admission"],
      },
      {
        name: "First Look",
        price: 20,
        capacity: 120,
        target: 80,
        perks: ["First-look entry", "Canvas tote"],
      },
      {
        name: "Dealer Preview",
        price: 58,
        capacity: 45,
        target: 25,
        zone: "Preview",
        perks: ["Dealer preview", "Coffee reception"],
      },
    ],
  },
  {
    id: "demo-p5",
    name: "Fourth Rope: City Limits",
    category: "4th Rope Wrestling",
    dayOffset: -148,
    venue: "Metro Assembly",
    city: "Washington",
    address: "1200 District Way",
    region: "DC",
    coordinates: [38.907, -77.037],
    image: "fourthRopeArena",
    tiers: [
      {
        name: "Grandstand",
        price: 36,
        capacity: 190,
        target: 115,
        zone: "Grandstand",
        perks: ["Grandstand seat"],
      },
      {
        name: "Floor Seat",
        price: 76,
        capacity: 135,
        target: 85,
        zone: "Floor",
        perks: ["Reserved floor seat", "Early entry"],
      },
      {
        name: "City Limits VIP",
        price: 150,
        capacity: 46,
        target: 30,
        zone: "VIP",
        perks: ["Front row", "Photo opportunity", "Event poster"],
      },
    ],
  },
];

const FIRST_NAMES = [
  "Avery",
  "Jordan",
  "Morgan",
  "Riley",
  "Cameron",
  "Taylor",
  "Casey",
  "Drew",
  "Parker",
  "Quinn",
  "Reese",
  "Skyler",
];
const LAST_NAMES = [
  "Brooks",
  "Carter",
  "Diaz",
  "Ellis",
  "Foster",
  "Grant",
  "Hayes",
  "Jordan",
  "King",
  "Lane",
  "Monroe",
  "Price",
];
const CITIES = [
  "Atlanta",
  "Brooklyn",
  "Chicago",
  "Charlotte",
  "Nashville",
  "Baltimore",
  "Detroit",
  "Miami",
  "Philadelphia",
  "Washington",
];

function buildCustomers(): Customer[] {
  return Array.from({ length: 72 }, (_, index) => {
    const viewer = index === 0;
    return {
      id: viewer ? DEMO_VIEWER_CUSTOMER_ID : `fan-demo-${String(index + 1).padStart(3, "0")}`,
      name: viewer
        ? "Demo Guest"
        : `${FIRST_NAMES[index % FIRST_NAMES.length]} ${LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length]}`,
      email: viewer
        ? "demo.viewer@example.com"
        : `fan${String(index + 1).padStart(3, "0")}@example.com`,
      phone: `+155501${String(index).padStart(2, "0")}`,
      city: CITIES[index % CITIES.length],
      lastEvent: "",
      totalTickets: 0,
      tags: [],
      ltv: 0,
      smsOptIn: index % 3 !== 0,
      emailOptIn: index % 5 !== 0,
      ghlSynced: false,
      lifecycleStage: "Lead",
      history: [],
      commsLog:
        index % 9 === 0
          ? [
              {
                id: `comms-${index}`,
                channel: "email",
                subject: "Thanks for coming",
                message: "Your event recap is ready.",
                sentAt: "",
              },
            ]
          : [],
      staffNotes: index % 17 === 0 ? "Prefers aisle seating when available." : undefined,
    };
  });
}

function policyFor(index: number) {
  return {
    cancellation:
      index % 2
        ? "Requests accepted until 48 hours before doors."
        : "Orders are final unless the event is cancelled.",
    reschedule: "Tickets automatically transfer to the announced replacement date.",
    refund: "Approved refunds return to the original payment method.",
    transfer:
      index % 3
        ? "Transfers are allowed before doors."
        : "Contact the organizer for transfer assistance.",
    reentry: index % 2 ? "No reentry after scanning." : "Reentry requires a door-issued wristband.",
    age:
      index % 3 === 0
        ? "18+ with government-issued ID."
        : "All ages; guests under 16 need an adult.",
    accessibility: "Accessible entry and companion seating are available on request.",
    feeTaxDisplay: "Displayed totals include applicable service fees; taxes appear where required.",
    delivery: "Mobile passes are delivered immediately after confirmation.",
  };
}

function orderDate(
  anchor: Date,
  eventDate: Date,
  isPast: boolean,
  localIndex: number,
  rng: () => number,
) {
  if (!isPast && localIndex < 3)
    return new Date(anchor.getTime() - (2 + localIndex * 7) * 3_600_000);
  if (isPast) {
    const daysBefore = localIndex % 17 === 0 ? 0 : Math.floor(2 + Math.pow(rng(), 1.7) * 70);
    const hour = localIndex % 17 === 0 ? 18 + (localIndex % 4) : 10 + Math.floor(rng() * 10);
    const value = new Date(eventDate.getTime() - daysBefore * DAY_MS);
    value.setHours(hour, Math.floor(rng() * 60), 0, 0);
    return value;
  }
  const daysAgo =
    localIndex < 18 ? Math.floor(rng() * 7) : Math.floor(7 + Math.pow(rng(), 1.35) * 50);
  const value = new Date(anchor.getTime() - daysAgo * DAY_MS);
  value.setHours(9 + Math.floor(rng() * 12), Math.floor(rng() * 60), 0, 0);
  return value;
}

export function buildDemoSnapshot(now = new Date()): TicketingSnapshot {
  const seededForDate = demoSeedDate(now);
  const anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  const rng = mulberry32(hashSeed(`${seededForDate}:${DEMO_SEED_VERSION}`));
  const customers = buildCustomers();
  const tickets: TicketRecord[] = [];
  const orders: Order[] = [];
  const refunds: RefundRecord[] = [];
  const scanEvents: ScanEvent[] = [];
  const mockOrderSources: Record<string, OrderSource> = {};
  const mockLinks: Record<string, EventLink[]> = {};
  const mockPublicDetails: Record<string, PublicEventDetails> = {};
  let orderSequence = 0;
  let ticketSequence = 0;

  const platform = {
    bps: 1000,
    fixed: 0.99,
    currency: "USD",
    stripeMode: "test",
    version: 1,
    shareBps: 6000,
    stripeBps: 290,
    stripeFixed: 0.3,
    instantBps: 100,
    instantMin: 0.5,
    instantPassThrough: true,
    smsIncluded: 4000,
    smsOverageCents: 1.5,
  } as const;
  const events: Event[] = BLUEPRINTS.map((blueprint, eventIndex) => {
    const eventDate = new Date(anchor.getTime() + blueprint.dayOffset * DAY_MS);
    const isPast = blueprint.dayOffset < 0;
    const tiers: TicketTier[] = blueprint.tiers.map((tier, tierIndex) => ({
      id: `${blueprint.id}-tier-${tierIndex + 1}`,
      name: tier.name,
      price: tier.price,
      quantity: tier.capacity,
      sold: 0,
      inventoryPoolId: `${blueprint.id}-pool-${tierIndex + 1}`,
      purchaseLimit: tier.kind === "deposit" ? 2 : 4,
      admissionCount: 1,
      releaseName:
        tierIndex === 0 ? "Early release" : tierIndex === 1 ? "General on-sale" : "Limited release",
      releaseSequence: tierIndex + 1,
      releaseStartAt: iso(anchor.getTime() - (65 - tierIndex * 8) * DAY_MS),
      releaseLimit: tier.capacity,
      kind: tier.kind || "admission",
      visibility: tierIndex === 2 && eventIndex % 3 === 0 ? "code" : "public",
      accessCode: tierIndex === 2 && eventIndex % 3 === 0 ? "COVERTVIP" : undefined,
      zone: tier.zone,
      description: `${tier.name} for ${blueprint.name}, with a distinct arrival and access experience.`,
      entitlements: tier.perks.map((perk, perkIndex) => ({
        code: `${blueprint.id}-${tierIndex + 1}-${perkIndex + 1}`,
        name: perk,
        kind: /early/i.test(perk)
          ? "early_entry"
          : /meet|photo/i.test(perk)
            ? "meet_greet"
            : /bar|lounge|booth/i.test(perk)
              ? "vip_area"
              : /poster|tote|merch|pack/i.test(perk)
                ? "merchandise"
                : "admission",
        quantity: 1,
        description: `Includes ${perk.toLowerCase()} for each eligible guest.`,
      })),
    }));

    const promoCodes = [
      {
        id: `${blueprint.id}-promo-1`,
        code: "INSIDER10",
        discountType: "percent" as const,
        value: 10,
        usageCount: 0,
        maxUsage: 90,
        active: true,
      },
      {
        id: `${blueprint.id}-promo-2`,
        code: "CREW5",
        discountType: "fixed" as const,
        value: 5,
        usageCount: 0,
        maxUsage: 60,
        active: true,
      },
    ];
    const event: Event = {
      id: blueprint.id,
      name: blueprint.name,
      category: blueprint.category,
      date: demoSeedDate(eventDate),
      time: "20:00",
      doorsTime: "18:30",
      showTime: "20:00",
      timezone: "America/New_York",
      venue: blueprint.venue,
      city: `${blueprint.city}, ${blueprint.region}`,
      image: blueprint.image,
      description: `${blueprint.name} brings a full-scale live experience to ${blueprint.city}. Expect intentional production, fast mobile entry, and a crowd-first night from doors through the final moment.`,
      status: isPast ? "Ended" : "Live",
      isPast,
      ticketsSold: 0,
      revenue: 0,
      tiers,
      checkedIn: 0,
      publicSlug: blueprint.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, ""),
      salesStartAt: iso(anchor.getTime() - 65 * DAY_MS),
      ticketingPolicy: policyFor(eventIndex),
      promoCodes,
      isRSVPOnly: blueprint.tiers.every((tier) => tier.price === 0),
    };

    const links = [
      ["Instagram bio", "instagram", "social"],
      ["TikTok launch", "tiktok", "paid-social"],
      ["Promoter partner", "promoter", "referral"],
      ["Email announcement", "newsletter", "email"],
    ].map(([name, source, medium], linkIndex): EventLink => ({
      id: `${blueprint.id}-link-${linkIndex + 1}`,
      code: `${source}-${blueprint.id}`,
      name,
      utmSource: source,
      utmMedium: medium,
      utmCampaign: event.publicSlug || blueprint.id,
      createdAt: iso(anchor.getTime() - (58 - linkIndex * 5) * DAY_MS),
      archivedAt: null,
      visits: 0,
      orders: 0,
      tickets: 0,
      sales: 0,
    }));
    mockLinks[event.id] = links;
    mockPublicDetails[event.id] = {
      venue: blueprint.venue,
      address: blueprint.address,
      city: blueprint.city,
      region: blueprint.region,
      country: "US",
      latitude: blueprint.coordinates[0],
      longitude: blueprint.coordinates[1],
      organizerName: "Covert Operations",
      contactEmail: "hello@covert.example.com",
    };

    let localOrderIndex = 0;
    blueprint.tiers.forEach((tierPlan, tierIndex) => {
      let remaining = tierPlan.target;
      while (remaining > 0) {
        const roll = rng();
        const requested = roll < 0.22 ? 1 : roll < 0.67 ? 2 : roll < 0.94 ? 3 : 4;
        const quantity = Math.min(requested, remaining);
        remaining -= quantity;
        orderSequence += 1;
        localOrderIndex += 1;
        const customer =
          customers[
            orderSequence % 34 === 0
              ? 0
              : (orderSequence * 7 + Math.floor(rng() * 13)) % customers.length
          ];
        const channel: Order["channel"] =
          orderSequence % 41 === 0
            ? "comp"
            : isPast && orderSequence % 13 === 0
              ? "door"
              : "online";
        const subtotal = channel === "comp" ? 0 : money(tierPlan.price * quantity);
        const promo =
          channel === "online" && subtotal > 0 && orderSequence % 6 === 0
            ? promoCodes[orderSequence % 12 === 0 ? 1 : 0]
            : undefined;
        const discount = promo
          ? money(
              promo.discountType === "percent"
                ? (subtotal * promo.value) / 100
                : Math.min(subtotal, promo.value),
            )
          : 0;
        if (promo) promo.usageCount += 1;
        const serviceFee =
          channel === "online" && subtotal - discount > 0
            ? serviceFeeFor(platform, subtotal - discount, quantity)
            : 0;
        const total = money(subtotal - discount + serviceFee);
        const createdAt = iso(orderDate(anchor, eventDate, isPast, localOrderIndex, rng));
        const orderId = `ord-demo-${String(orderSequence).padStart(4, "0")}`;
        const createdTickets: TicketRecord[] = Array.from(
          { length: quantity },
          (_, admissionIndex) => {
            ticketSequence += 1;
            const code = `CT-${String(eventIndex + 1).padStart(2, "0")}-${String(ticketSequence).padStart(5, "0")}`;
            return {
              id: `ticket-demo-${String(ticketSequence).padStart(5, "0")}`,
              orderId,
              code,
              qrPayload: mockQr(code, event.id),
              eventId: event.id,
              eventName: event.name,
              tierName: tierPlan.name,
              quantity: 1,
              admissionNumber: admissionIndex + 1,
              admissionCount: quantity,
              pricePaid: money(total / quantity),
              customerId: customer.id,
              customerName: customer.name,
              customerPhone: customer.phone,
              customerEmail: customer.email,
              purchasedAt: createdAt,
              checkedIn: false,
              status: "valid",
              syncStatus: "confirmed",
            };
          },
        );
        tickets.push(...createdTickets);
        const order: Order = {
          id: orderId,
          eventId: event.id,
          eventName: event.name,
          customerId: customer.id,
          customerName: customer.name,
          customerEmail: customer.email,
          customerPhone: customer.phone,
          status: "confirmed",
          paymentStatus: total === 0 ? "free" : "paid",
          channel,
          subtotal,
          discount,
          serviceFee,
          total,
          createdAt,
          lineItems: [
            {
              id: `line-${orderId}`,
              tierId: tiers[tierIndex].id,
              tierName: tierPlan.name,
              quantity,
              unitPrice: channel === "comp" ? 0 : tierPlan.price,
              subtotal,
            },
          ],
          ticketIds: createdTickets.map((ticket) => ticket.id),
        };
        orders.push(order);

        const link = links[orderSequence % links.length];
        mockOrderSources[orderId] = {
          promoCode: promo?.code || null,
          linkName: orderSequence % 4 === 3 ? null : link.name,
          linkCode: orderSequence % 4 === 3 ? null : link.code,
        };
      }
    });
    return event;
  });

  orders.forEach((order, index) => {
    const orderTickets = tickets.filter((ticket) => ticket.orderId === order.id);
    if (order.total > 0 && index % 53 === 0) {
      order.status = "refunded";
      order.paymentStatus = "refunded";
      order.refundedAmount = order.total;
      order.feeRefunded = order.serviceFee;
      orderTickets.forEach((ticket) => {
        ticket.status = "refunded";
      });
      refunds.push({
        id: `refund-demo-${index + 1}`,
        orderId: order.id,
        eventId: order.eventId,
        amount: order.total,
        reason: "Unable to attend",
        status: "succeeded",
        providerReference: `re_demo_${index + 1}`,
        purchaserName: order.customerName,
        orderTotal: order.total,
        orderRefunded: order.total,
        createdAt: iso(new Date(order.createdAt).getTime() + 2 * DAY_MS),
        updatedAt: iso(new Date(order.createdAt).getTime() + 2 * DAY_MS),
        feeRefund: order.serviceFee,
        ticketCount: orderTickets.length,
        requestedBy: "Demo Operator",
      });
    } else if (order.total > 0 && index % 79 === 0) {
      const amount = money(order.total * 0.42);
      order.status = "partially_refunded";
      order.paymentStatus = "partially_refunded";
      order.refundedAmount = amount;
      order.feeRefunded = money(Math.min(order.serviceFee, amount * 0.1));
      refunds.push({
        id: `refund-demo-${index + 1}`,
        orderId: order.id,
        eventId: order.eventId,
        amount,
        reason: "Partial ticket adjustment",
        status: "succeeded",
        providerReference: `re_demo_${index + 1}`,
        purchaserName: order.customerName,
        orderTotal: order.total,
        orderRefunded: amount,
        createdAt: iso(new Date(order.createdAt).getTime() + DAY_MS),
        updatedAt: iso(new Date(order.createdAt).getTime() + DAY_MS),
        feeRefund: order.feeRefunded,
        ticketCount: 0,
        requestedBy: "Demo Operator",
      });
    }
  });
  const disputed = orders.find((order) => order.paymentStatus === "paid" && order.total > 0);
  if (disputed) disputed.paymentStatus = "disputed";

  events.forEach((event, eventIndex) => {
    const eventTickets = tickets.filter((ticket) => ticket.eventId === event.id);
    if (event.isPast) {
      eventTickets
        .filter((ticket) => ticket.status === "valid")
        .forEach((ticket, index) => {
          if ((index + eventIndex) % 10 === 0) return;
          const eventDate = new Date(`${event.date}T18:30:00`);
          const checkedInAt = iso(eventDate.getTime() + (index % 150) * 45_000);
          ticket.checkedIn = true;
          ticket.checkedInAt = checkedInAt;
          scanEvents.push({
            id: `scan-demo-${ticket.id}`,
            eventId: event.id,
            ticketId: ticket.id,
            action: "check_in",
            result: "accepted",
            platform: "eventlink",
            method: "scan",
            deviceId: index % 2 ? "mock-door-01" : "mock-door-02",
            timestamp: checkedInAt,
            offline: index % 23 === 0,
          });
        });
    }
    event.tiers.forEach((tier) => {
      tier.sold = eventTickets.filter(
        (ticket) => ticket.tierName === tier.name && ticket.status === "valid",
      ).length;
    });
    event.ticketsSold = eventTickets.filter((ticket) => ticket.status === "valid").length;
    event.checkedIn = eventTickets.filter(
      (ticket) => ticket.checkedIn && ticket.status === "valid",
    ).length;
    const eventOrders = orders.filter((order) => order.eventId === event.id);
    event.revenue = money(
      eventOrders
        .filter((order) => order.status === "confirmed" || order.status === "partially_refunded")
        .reduce((sum, order) => sum + order.total, 0),
    );
    event.pageVisits = Math.max(
      eventOrders.length + 1,
      Math.round(eventOrders.length / (0.06 + (eventIndex % 5) * 0.02)),
    );

    const links = mockLinks[event.id];
    eventOrders.forEach((order) => {
      const source = mockOrderSources[order.id];
      const link = links.find((candidate) => candidate.code === source?.linkCode);
      if (!link) return;
      link.orders += 1;
      link.tickets += order.lineItems.reduce((sum, item) => sum + item.quantity, 0);
      link.sales = money(
        link.sales + order.subtotal - order.discount - (order.refundedAmount || 0),
      );
    });
    links.forEach((link, linkIndex) => {
      link.visits = Math.max(link.orders, Math.round(link.orders / (0.07 + linkIndex * 0.025)));
    });
  });

  customers.forEach((customer) => {
    const customerOrders = orders.filter(
      (order) => order.customerId === customer.id && order.status !== "refunded",
    );
    const historyByEvent = new Map<string, Customer["history"][number]>();
    let vip = false;
    customerOrders.forEach((order) => {
      const count = order.lineItems.reduce((sum, item) => sum + item.quantity, 0);
      vip ||= order.lineItems.some((item) =>
        /vip|lounge|booth|backstage|champion|preview/i.test(item.tierName),
      );
      const event = events.find((candidate) => candidate.id === order.eventId)!;
      const previous = historyByEvent.get(order.eventId) || {
        eventId: event.id,
        eventName: event.name,
        date: event.date,
        tickets: 0,
        amount: 0,
      };
      previous.tickets += count;
      previous.amount = money(previous.amount + order.total - (order.refundedAmount || 0));
      historyByEvent.set(order.eventId, previous);
    });
    customer.history = [...historyByEvent.values()].sort((a, b) => b.date.localeCompare(a.date));
    customer.totalTickets = customer.history.reduce((sum, item) => sum + item.tickets, 0);
    customer.ltv = money(customer.history.reduce((sum, item) => sum + item.amount, 0));
    customer.lastEvent = customer.history[0]?.eventName || "Newsletter subscriber";
    customer.lifecycleStage = vip
      ? "VIP"
      : customer.history.length >= 2
        ? "Repeat Fan"
        : customer.history.length
          ? "Ticket Buyer"
          : "Lead";
    customer.tags = [
      ...new Set(
        [customer.lifecycleStage, customer.city || "", vip ? "High Intent" : "Mobile Buyer"].filter(
          Boolean,
        ),
      ),
    ];
    if (customer.commsLog?.length)
      customer.commsLog.forEach((entry) => {
        entry.sentAt = iso(anchor.getTime() - 9 * DAY_MS);
      });
  });

  const upcomingOrders = orders.filter(
    (order) =>
      !events.find((event) => event.id === order.eventId)?.isPast && order.status === "confirmed",
  );
  const cancellationRequests = upcomingOrders.slice(8, 10).map((order, index) => ({
    id: `cancel-demo-${index + 1}`,
    orderId: order.id,
    eventId: order.eventId,
    reason: index ? "Travel plans changed" : "Schedule conflict",
    status: "requested" as const,
    createdAt: iso(anchor.getTime() - (index + 1) * 5 * 3_600_000),
  }));

  const campaigns: Campaign[] = [
    ["Gold Rush on-sale", "both", "All subscribers", "sent", -22, 1240, 1198, 536, 174],
    ["Midnight Frequency artist drop", "email", "Concert buyers", "sent", -16, 860, 842, 421, 138],
    [
      "Collectors Market early access",
      "sms",
      "Past pop-up attendees",
      "sent",
      -9,
      615,
      596,
      0,
      104,
    ],
    ["Heat Check ringside alert", "both", "VIP and repeat fans", "sent", -3, 488, 472, 231, 92],
    ["Neon District final release", "sms", "Afterparty buyers", "scheduled", 2, 0, 0, 0, 0],
    ["Spring schedule preview", "email", "All subscribers", "draft", 0, 0, 0, 0, 0],
  ].map((row, index) => ({
    id: `campaign-demo-${index + 1}`,
    name: row[0] as string,
    channel: row[1] as Campaign["channel"],
    segment: row[2] as string,
    subject: `${row[0]} — Covert Tickets`,
    message: `A new update from Covert Operations: ${row[0]}.`,
    recipientCount: row[5] as number,
    sentAt: row[3] === "sent" ? iso(anchor.getTime() + (row[4] as number) * DAY_MS) : "",
    scheduledFor:
      row[3] === "scheduled" ? iso(anchor.getTime() + (row[4] as number) * DAY_MS) : undefined,
    deliveryRate: row[5] ? `${Math.round(((row[6] as number) / (row[5] as number)) * 100)}%` : "—",
    engagementRate: row[5]
      ? `${Math.round(((row[8] as number) / (row[5] as number)) * 100)}%`
      : "—",
    status: row[3] as Campaign["status"],
    deliveredCount: row[6] as number,
    openCount: row[7] as number,
    clickCount: row[8] as number,
    emailSentCount: row[1] === "sms" ? 0 : (row[5] as number),
    confirmedCount: row[6] as number,
    failedCount: Math.max(0, (row[5] as number) - (row[6] as number)),
    version: 1,
  }));
  const automations: AutomationRule[] = [
    {
      id: "auto-demo-1",
      name: "Order confirmation",
      trigger: "When an order is confirmed",
      triggerKind: "order_confirmed",
      delaySeconds: 0,
      channel: "both",
      enabled: true,
      sentCount: 984,
      template: "Your passes are ready for {{event_name}}.",
      systemKey: undefined,
    },
    {
      id: "auto-demo-2",
      name: "Doors reminder",
      trigger: "Four hours before doors",
      triggerKind: "before_doors",
      delayLabel: "4 hours before",
      delaySeconds: -14400,
      channel: "sms",
      enabled: true,
      sentCount: 682,
      template: "Doors for {{event_name}} open at {{doors_time}}.",
    },
    {
      id: "auto-demo-3",
      name: "Low inventory alert",
      trigger: "Inventory below 15%",
      triggerKind: "inventory_threshold",
      delaySeconds: 0,
      channel: "email",
      enabled: true,
      sentCount: 204,
      template: "Limited passes remain for {{event_name}}.",
    },
    {
      id: "auto-demo-4",
      name: "Post-event thank you",
      trigger: "One day after event",
      triggerKind: "after_event",
      delayLabel: "1 day after",
      delaySeconds: 86400,
      channel: "email",
      enabled: true,
      sentCount: 731,
      template: "Thanks for joining us at {{event_name}}.",
    },
  ];

  const auditEvents: AuditEvent[] = Array.from({ length: 15 }, (_, index) => {
    const actions = [
      "event.published",
      "promo.created",
      "payout.requested",
      "refund.succeeded",
      "ticket.check_in_reversed",
    ];
    const event = events[index % events.length];
    return {
      id: `audit-demo-${index + 1}`,
      action: actions[index % actions.length],
      actor: index % 3 ? "Demo Operator" : "Jordan Reyes",
      subject: event.name,
      timestamp: iso(anchor.getTime() - (index + 1) * 9 * 3_600_000),
      metadata: { demo: true, eventId: event.id },
    };
  });

  // One open chargeback on a card order, with EventLink's evidence draft ready for the promoter.
  // The demo order already marked disputed above gets the matching dispute record.
  const mockDisputes: Dispute[] = disputed
    ? [
        {
          id: "00000000-0000-4000-8000-0000000d1500",
          orderId: disputed.id,
          amountMinor: Math.round(disputed.total * 100),
          currency: "USD",
          reason: "fraudulent",
          status: "needs_response",
          evidenceDueBy: iso(anchor.getTime() + 9 * DAY_MS),
          evidenceStaged: true,
          evidenceSubmittedAt: null,
          note: "",
          outcome: null,
          buyer: disputed.customerName,
          eventName: disputed.eventName,
          createdAt: iso(anchor.getTime() - 2 * DAY_MS),
        },
      ]
    : [];

  // Guests sold on Eventbrite and Posh, imported (read-only) so one EventLink door admits everyone.
  // The next event has a fresh list; a past event shows them in the scan log with one unknown QR.
  // Consent the way real fans leave it: one unsubscribed from email, one replied STOP to texts,
  // and one person entered twice (same phone, typed differently) for the merge suggestion.
  if (customers[3]) Object.assign(customers[3], { emailState: "unsubscribed", emailOptIn: false });
  if (customers[4]) Object.assign(customers[4], { smsState: "stopped", smsOptIn: false });
  const twin = customers[6];
  if (twin)
    customers.push({
      ...twin,
      id: "fan-demo-duplicate",
      email: `old.${twin.email}`,
      phone: twin.phone.replace(/^\+1/, "1-"),
      tags: [],
      commsLog: [],
      history: [],
      totalTickets: 0,
      ltv: 0,
      lastEvent: "",
    });
  const mockExternalTickets: MockExternalTicket[] = [];
  const addGuest = (
    event: Event,
    platform: "eventbrite" | "posh",
    ref: string,
    holderName: string,
    options: Partial<MockExternalTicket> = {},
  ) => {
    const guest: MockExternalTicket = {
      id: `ext-demo-${event.id}-${ref}`,
      eventId: event.id,
      platform,
      attendeeRef: ref,
      orderRef: platform === "posh" ? ref : `EB-${ref.replace(/\D/g, "")}`,
      barcode:
        platform === "eventbrite"
          ? `48213${ref.replace(/\D/g, "").padStart(9, "0")}001`
          : undefined,
      holderName,
      email: `${holderName.split(" ")[0].toLowerCase()}@example.com`,
      phone: "",
      ticketType: platform === "eventbrite" ? "General Admission" : "",
      admissions: 1,
      admitted: 0,
      status: "valid",
      importedAt: iso(anchor.getTime() - 2 * DAY_MS),
      ...options,
    };
    mockExternalTickets.push(guest);
    return guest;
  };
  const nextEvent = events.find((event) => !event.isPast);
  if (nextEvent) {
    addGuest(nextEvent, "eventbrite", "1001", "Jordan Ellis", {
      amountMinor: 2599,
      currency: "USD",
    });
    addGuest(nextEvent, "eventbrite", "1002", "Priya Shah", { amountMinor: 2599, currency: "USD" });
    addGuest(nextEvent, "eventbrite", "1003", "Marcus Lee", {
      status: "refunded",
      amountMinor: 2599,
      currency: "USD",
    });
    addGuest(nextEvent, "posh", "P-58211", "Tasha Greene", {
      admissions: 3,
      amountMinor: 7500,
      currency: "USD",
    });
    addGuest(nextEvent, "posh", "P-58240", "Omar Haddad", {
      admissions: 2,
      amountMinor: 5000,
      currency: "USD",
    });
    // An EventLink fan who also bought on Posh (same email, other capitals): one person in the fan list.
    const crossBuyer = customers[5];
    if (crossBuyer)
      addGuest(nextEvent, "posh", "P-58301", crossBuyer.name, {
        email: crossBuyer.email.toUpperCase(),
        amountMinor: 6000,
        currency: "USD",
      });
  }
  const pastEvent = events.find((event) => event.isPast);
  if (pastEvent) {
    const doorsOpen = new Date(`${pastEvent.date}T19:10:00`).getTime();
    const admit = (guest: MockExternalTicket, times: number, minute: number, manual = false) => {
      for (let i = 0; i < times; i += 1) {
        guest.admitted += 1;
        scanEvents.push({
          id: `scan-demo-${guest.id}-${i}`,
          eventId: guest.eventId,
          externalTicketId: guest.id,
          action: "check_in",
          result: "accepted",
          platform: guest.platform,
          method: manual ? "manual" : "scan",
          deviceId: "mock-door-01",
          timestamp: iso(doorsOpen + (minute + i) * 60_000),
          offline: false,
          scannedCode: manual ? undefined : guest.barcode,
          externalOrderRef: guest.orderRef,
        });
      }
    };
    admit(
      addGuest(pastEvent, "eventbrite", "2001", "Kendra Wallace", {
        amountMinor: 2599,
        currency: "USD",
      }),
      1,
      4,
    );
    admit(
      addGuest(pastEvent, "eventbrite", "2002", "Luis Romero", {
        amountMinor: 2599,
        currency: "USD",
      }),
      1,
      9,
    );
    admit(
      addGuest(pastEvent, "posh", "P-41007", "Bria Thompson", {
        admissions: 4,
        amountMinor: 10000,
        currency: "USD",
      }),
      3,
      15,
      true,
    );
    // An EventLink fan who bought on Eventbrite with only a phone, typed another way: still one person.
    const phoneBuyer = customers[8];
    if (phoneBuyer)
      admit(
        addGuest(pastEvent, "eventbrite", "2003", phoneBuyer.name, {
          email: "",
          phone: phoneBuyer.phone.replace(/^\+1(\d{3})(\d+)$/, "1 ($1) $2"),
          amountMinor: 3500,
          currency: "USD",
        }),
        1,
        30,
      );
    scanEvents.push({
      id: `scan-demo-unknown-${pastEvent.id}`,
      eventId: pastEvent.id,
      action: "check_in",
      result: "invalid",
      platform: "unknown",
      method: "scan",
      deviceId: "mock-door-02",
      timestamp: iso(doorsOpen + 22 * 60_000),
      offline: false,
      scannedCode: "https://posh.vip/t/9f3k2q",
    });
  }

  const mockFinance: MockFinanceState = {
    platform: { ...platform },
    feeOverrides: {},
    // Some blast texts already sent this month.
    smsUsed: 1240,
    smsPaused: 0,
    payouts: [
      [6200, "standard", "paid", -45],
      [4800, "instant", "paid", -34],
      [7100, "standard", "paid", -26],
      [3650, "instant", "paid", -18],
      [5800, "standard", "paid", -11],
      [2900, "instant", "paid", -6],
      [4200, "standard", "in_transit", -1],
    ].map((row, index) => ({
      id: `payout-demo-${index + 1}`,
      amount: row[0] as number,
      currency: "USD",
      method: row[1] as "standard" | "instant",
      status: row[2] as "paid" | "in_transit",
      arrivalDate: demoSeedDate(new Date(anchor.getTime() + ((row[3] as number) + 2) * DAY_MS)),
      createdAt: iso(anchor.getTime() + (row[3] as number) * DAY_MS),
    })),
    platformPayouts: [
      {
        id: "platform-payout-1",
        amount: 1800,
        currency: "USD",
        method: "standard",
        status: "paid",
        arrivalDate: demoSeedDate(new Date(anchor.getTime() - 19 * DAY_MS)),
        createdAt: iso(anchor.getTime() - 21 * DAY_MS),
      },
      {
        id: "platform-payout-2",
        amount: 950,
        currency: "USD",
        method: "instant",
        status: "paid",
        arrivalDate: seededForDate,
        createdAt: iso(anchor.getTime() - 8 * DAY_MS),
      },
    ],
  };

  return {
    version: 3,
    seedVersion: DEMO_SEED_VERSION,
    seededForDate,
    schemaVersion: 7,
    access: {
      level: "owner",
      finance: true,
      platformAdmin: true,
      canManageTeam: true,
      doorOnly: false,
    },
    legalStatus: { organizationId: DEMO_ORGANIZATION.id, required: false, missing: [] },
    mockTeam: [
      {
        userId: "demo-owner",
        name: "You (demo owner)",
        orgRole: "owner_admin",
        isSelf: true,
        level: "manager",
      },
      {
        userId: "demo-manager",
        name: "Jordan Reyes",
        orgRole: "manager_producer",
        isSelf: false,
        level: "manager",
      },
      {
        userId: "demo-staff-1",
        name: "Maya Brooks",
        orgRole: "crew",
        isSelf: false,
        level: "full",
      },
      {
        userId: "demo-staff-2",
        name: "Dre Coleman",
        orgRole: "crew",
        isSelf: false,
        level: "door",
        doorEventIds: [events[0].id],
      },
    ],
    mockFinance,
    mockLinks,
    mockOrderSources,
    mockPublicDetails,
    mockDisputes,
    mockExternalTickets,
    mockOrganization: DEMO_ORGANIZATION,
    // Events this promoter sells on other platforms: on their page, linking out.
    mockExternalListings: [
      {
        id: "listing-demo-posh",
        platform: "posh",
        title: "Rooftop Day Party",
        startsAt: iso(anchor.getTime() + 12 * DAY_MS + 15 * 60 * 60 * 1000),
        venue: "The Terrace",
        city: "Buffalo, NY",
        ticketUrl: "https://posh.vip/e/rooftop-day-party",
        hidden: false,
      },
      {
        id: "listing-demo-eventbrite",
        platform: "eventbrite",
        title: "Comedy Workshop",
        startsAt: iso(anchor.getTime() + 26 * DAY_MS + 19 * 60 * 60 * 1000),
        venue: "Studio B",
        city: "Buffalo, NY",
        ticketUrl: "https://www.eventbrite.com/e/1000000001",
        externalRef: "1000000001",
        hidden: false,
      },
    ],
    events,
    customers,
    tickets: tickets.sort((a, b) => {
      const validity = Number(a.status !== "valid") - Number(b.status !== "valid");
      if (validity) return validity;
      const timing =
        Number(events.find((event) => event.id === a.eventId)?.isPast) -
        Number(events.find((event) => event.id === b.eventId)?.isPast);
      if (timing) return timing;
      return Number(a.checkedIn) - Number(b.checkedIn);
    }),
    orders: orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    campaigns,
    automations,
    crew: [
      { id: "crew-demo-1", name: "Maya Brooks", role: "Box office", phone: "+15550190" },
      { id: "crew-demo-2", name: "Dre Coleman", role: "Door lead", phone: "+15550191" },
      { id: "crew-demo-3", name: "Kai Monroe", role: "Production", phone: "+15550192" },
    ],
    messages: structuredClone(SEED_MESSAGES),
    conversations: structuredClone(SEED_CONVERSATIONS),
    notifications: [
      {
        id: "notif-demo-1",
        title: "New order",
        message: `${orders[0].customerName} purchased passes for ${orders[0].eventName}.`,
        timestamp: "18 minutes ago",
        isRead: false,
        type: "success",
      },
      {
        id: "notif-demo-2",
        title: "Low inventory",
        message: `${events[0].tiers[2].name} is approaching its release limit.`,
        timestamp: "2 hours ago",
        isRead: false,
        type: "alert",
      },
      {
        id: "notif-demo-3",
        title: "Refund request",
        message: "Two cancellation requests need review.",
        timestamp: "Today",
        isRead: false,
        type: "info",
      },
    ],
    auditEvents,
    scanEvents,
    scannerDevices: [
      {
        id: "mock-door-01",
        userId: "demo-staff-2",
        name: "Front door iPad",
        status: "active",
        lastSeenAt: iso(anchor.getTime() - 8 * 60_000),
        createdAt: iso(anchor.getTime() - 120 * DAY_MS),
      },
      {
        id: "mock-door-02",
        userId: "demo-staff-1",
        name: "VIP entrance phone",
        status: "active",
        lastSeenAt: iso(anchor.getTime() - 21 * 60_000),
        createdAt: iso(anchor.getTime() - 90 * DAY_MS),
      },
      {
        id: "mock-door-03",
        userId: "demo-manager",
        name: "Box office backup",
        status: "active",
        lastSeenAt: iso(anchor.getTime() - DAY_MS),
        createdAt: iso(anchor.getTime() - 60 * DAY_MS),
      },
    ],
    scannerAssignments: [
      { eventId: events[0].id, userId: "demo-staff-2" },
      { eventId: events[1].id, userId: "demo-staff-2" },
    ],
    operationalStatus: events.map((event, index) => ({
      eventId: event.id,
      pendingOutbox: index % 3,
      failedOutbox: 0,
      expiringHolds: event.isPast ? 0 : index % 2,
      inventoryViolations: 0,
      scanConflicts: index === 5 ? 1 : 0,
      webhookFailures: 0,
      providerMismatches: 0,
      unresolvedAlerts: index % 4 === 0 ? 1 : 0,
    })),
    cancellationRequests,
    refunds: refunds.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    ghlConfig: {
      ...structuredClone(SEED_GHL_CONFIG),
      connected: false,
      liveApiConfigured: false,
      autoSyncContacts: false,
    },
    securityConfig: { requirePin: false, promoterPin: "", doorPin: "" },
    providerState: {
      dataMode: "mock",
      payment: "demo",
      email: "mock",
      sms: "mock",
      offline: false,
    },
  } as TicketingSnapshot;
}
