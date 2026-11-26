// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import React, { useMemo, useState } from 'react';
import {
  Activity,
  CircleDollarSign,
  Database,
  Inbox,
  Mail,
  RefreshCcw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  TicketCheck,
  Users
} from 'lucide-react';
import type { AuditEvent, Customer, Event, Order, ProviderState, TicketRecord } from '../types';
import { Button, Card, MobileHeader, MobileScreen } from './MobileShell';

const money = (value: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);

const dateTime = (value: string) =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

function StatusPill({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'success' | 'warning' | 'danger' | 'neutral' }) {
  const toneClass = {
    success: 'bg-emerald-400/10 text-emerald-300 border-emerald-400/20',
    warning: 'bg-amber-400/10 text-amber-200 border-amber-400/20',
    danger: 'bg-red-400/10 text-red-300 border-red-400/20',
    neutral: 'bg-white/[0.04] text-[#B5BAC6] border-white/[0.09]'
  }[tone];
  return <span className={`inline-flex px-2 py-1 rounded-full border text-[11px] font-bold uppercase tracking-wide ${toneClass}`}>{children}</span>;
}

function exportOrdersCsv(list: Order[]) {
  const cols = ['id','createdAt','eventName','customerName','customerEmail','customerPhone','status','paymentStatus','channel','subtotal','discount','serviceFee','total'] as const;
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [cols.join(','), ...list.map((o) => [...cols.map((c) => esc((o as any)[c])), esc(o.lineItems.map((l) => `${l.quantity}x ${l.tierName}`).join('; '))].join(','))];
  rows[0] += ',items';
  const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = `covert-orders-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  URL.revokeObjectURL(url);
}

export function OrdersView({ orders, bottomNav }: { orders: Order[]; bottomNav: React.ReactNode }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | Order['status']>('all');
  const shown = useMemo(() => orders.filter((order) => {
    const matchesQuery = `${order.id} ${order.customerName} ${order.customerEmail} ${order.eventName}`.toLowerCase().includes(query.toLowerCase());
    return matchesQuery && (status === 'all' || order.status === status);
  }), [orders, query, status]);

  return (
    <MobileScreen header={<MobileHeader title="Orders" subtitle={`${orders.length} orders across every sales channel`} />} bottomBar={bottomNav}>
      <div className="space-y-4">
        <div className="flex flex-col md:flex-row gap-2">
          <label className="relative flex-1">
            <span className="sr-only">Search orders</span>
            <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6F7583]" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search order, customer, or event" className="co-input pl-10 min-h-11" />
          </label>
          <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className="co-input md:w-44 min-h-11" aria-label="Filter order status">
            <option value="all">All statuses</option>
            <option value="confirmed">Confirmed</option>
            <option value="cancelled">Cancelled</option>
            <option value="refunded">Refunded</option>
          </select>
          <button type="button" onClick={() => exportOrdersCsv(shown)} className="co-input md:w-40 min-h-11 font-semibold">Export CSV</button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Metric label="Gross demo volume" value={money(orders.reduce((sum, order) => sum + order.total, 0))} icon={CircleDollarSign} />
          <Metric label="Admissions issued" value={String(orders.reduce((sum, order) => sum + order.ticketIds.length, 0))} icon={TicketCheck} />
          <Metric label="Online" value={String(orders.filter((order) => order.channel === 'online').length)} icon={ShoppingBag} />
          <Metric label="Door + comps" value={String(orders.filter((order) => order.channel !== 'online').length)} icon={Users} />
        </div>

        <div className="co-card overflow-hidden">
          <div className="hidden lg:grid grid-cols-[1.1fr_1.4fr_1.2fr_.8fr_.8fr] gap-4 px-5 py-3 border-b border-white/[0.07] text-[11px] uppercase tracking-wider font-bold text-[#737987]">
            <span>Order</span><span>Customer</span><span>Event</span><span>Status</span><span className="text-right">Total</span>
          </div>
          {shown.length === 0 ? (
            <div className="p-10 text-center text-[#8C92A0]">No orders match this filter.</div>
          ) : shown.map((order) => (
            <div key={order.id} className="grid lg:grid-cols-[1.1fr_1.4fr_1.2fr_.8fr_.8fr] gap-2 lg:gap-4 px-4 md:px-5 py-4 border-b last:border-b-0 border-white/[0.06] items-center">
              <div><p className="font-mono text-[13px] font-bold text-[#F2F3F6]">{order.id}</p><p className="text-[12px] text-[#737987]">{dateTime(order.createdAt)}</p></div>
              <div><p className="text-[14px] font-semibold">{order.customerName}</p><p className="text-[12px] text-[#8C92A0] truncate">{order.customerEmail}</p></div>
              <div><p className="text-[14px] font-semibold truncate">{order.eventName}</p><p className="text-[12px] text-[#8C92A0]">{order.ticketIds.length} admission{order.ticketIds.length === 1 ? '' : 's'} · {order.channel}</p></div>
              <div><StatusPill tone={order.status === 'confirmed' ? 'success' : order.status === 'refunded' ? 'warning' : 'danger'}>{order.status}</StatusPill></div>
              <p className="lg:text-right text-[15px] font-bold tabular-nums">{money(order.total)}</p>
            </div>
          ))}
        </div>
      </div>
    </MobileScreen>
  );
}

export function InboxView({ customers, onSend, bottomNav, showToast }: {
  customers: Customer[];
  onSend: (customerId: string, payload: { channel: 'sms' | 'email'; subject?: string; message: string }) => Promise<void>;
  bottomNav: React.ReactNode;
  showToast: (message: string) => void;
}) {
  const [selectedId, setSelectedId] = useState(customers[0]?.id ?? '');
  const [channel, setChannel] = useState<'sms' | 'email'>('sms');
  const [message, setMessage] = useState('');
  const selected = customers.find((customer) => customer.id === selectedId) ?? customers[0];
  const send = async () => {
    if (!selected || !message.trim()) return;
    await onSend(selected.id, { channel, message: message.trim(), subject: channel === 'email' ? 'A message from Covert Tickets' : undefined });
    setMessage('');
    showToast(`Mock ${channel.toUpperCase()} queued for ${selected.name}.`);
  };

  return (
    <MobileScreen header={<MobileHeader title="Unified Inbox" subtitle="Fan replies, delivery history, and direct outreach" />} bottomBar={bottomNav} fullHeight>
      <div className="flex-1 min-h-0 grid md:grid-cols-[280px_1fr] bg-[#0D0F14]">
        <aside className="border-r border-white/[0.07] overflow-y-auto p-3">
          {customers.map((customer) => (
            <button key={customer.id} type="button" onClick={() => setSelectedId(customer.id)} className={`w-full text-left p-3 rounded-xl mb-1 transition-colors ${selected?.id === customer.id ? 'bg-[#20232C] border border-white/[0.09]' : 'hover:bg-white/[0.03]'}`}>
              <div className="flex justify-between gap-3"><span className="text-[14px] font-bold truncate">{customer.name}</span><span className="text-[11px] text-[#777D8A]">{customer.commsLog?.length ?? 0}</span></div>
              <p className="text-[12px] text-[#8C92A0] truncate mt-1">{customer.commsLog?.at(-1)?.message ?? 'No conversation yet'}</p>
            </button>
          ))}
        </aside>
        <section className="min-h-0 flex flex-col">
          {selected ? <>
            <div className="px-4 md:px-6 py-3 border-b border-white/[0.07]"><p className="font-bold">{selected.name}</p><p className="text-[12px] text-[#8C92A0]">{selected.phone} · {selected.email}</p></div>
            <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-3">
              {(selected.commsLog ?? []).map((entry) => <div key={entry.id} className="ml-auto max-w-[78%] bg-[#222630] border border-white/[0.08] rounded-2xl rounded-br-md px-4 py-3"><p className="text-[11px] uppercase font-bold text-[#F5A524] mb-1">{entry.channel}</p><p className="text-[14px] leading-relaxed">{entry.message}</p><p className="text-[11px] text-[#737987] mt-2">{dateTime(entry.sentAt)}</p></div>)}
              {(selected.commsLog ?? []).length === 0 && <div className="h-full flex flex-col items-center justify-center text-center text-[#8C92A0]"><Inbox size={30} className="mb-3" /><p>No messages yet.</p></div>}
            </div>
            <div className="p-3 md:p-4 border-t border-white/[0.07] flex gap-2">
              <select value={channel} onChange={(event) => setChannel(event.target.value as 'sms' | 'email')} className="co-input w-24" aria-label="Message channel"><option value="sms">SMS</option><option value="email">Email</option></select>
              <input value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void send(); }} className="co-input flex-1" placeholder="Write a mock message…" />
              <Button onClick={() => void send()} disabled={!message.trim()}><Send size={16} /> <span className="hidden sm:inline">Send</span></Button>
            </div>
          </> : <div className="m-auto text-[#8C92A0]">Select a fan.</div>}
        </section>
      </div>
    </MobileScreen>
  );
}

export function ReportsView({ events, orders, tickets, auditEvents, bottomNav }: { events: Event[]; orders: Order[]; tickets: TicketRecord[]; auditEvents: AuditEvent[]; bottomNav: React.ReactNode }) {
  const checkedIn = tickets.filter((ticket) => ticket.checkedIn).length;
  const issued = tickets.filter((ticket) => ticket.status !== 'revoked').length;
  return (
    <MobileScreen header={<MobileHeader title="Reports" subtitle="Sales, attendance, and operational activity" />} bottomBar={bottomNav}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Metric label="Demo revenue" value={money(orders.reduce((sum, order) => sum + order.total, 0))} icon={CircleDollarSign} />
          <Metric label="Tickets issued" value={String(issued)} icon={TicketCheck} />
          <Metric label="Checked in" value={String(checkedIn)} icon={Activity} />
          <Metric label="Attendance rate" value={`${issued ? Math.round((checkedIn / issued) * 100) : 0}%`} icon={Users} />
        </div>
        <div className="grid lg:grid-cols-[1.4fr_1fr] gap-4">
          <Card>
            <h2 className="text-[16px] font-bold mb-4">Event performance</h2>
            <div className="space-y-4">{events.filter((event) => !event.isTemplate).map((event) => {
              const capacity = event.tiers.reduce((sum, tier) => sum + tier.quantity, 0) || 1;
              const pct = Math.min(100, Math.round((event.ticketsSold / capacity) * 100));
              return <div key={event.id}><div className="flex justify-between gap-4 mb-2"><div><p className="text-[14px] font-semibold">{event.name}</p><p className="text-[12px] text-[#8C92A0]">{event.ticketsSold} sold · {event.checkedIn} scanned</p></div><span className="text-[13px] font-bold">{pct}%</span></div><div className="h-2 bg-white/[0.05] rounded-full overflow-hidden"><div className="h-full bg-[#F5A524] rounded-full" style={{ width: `${pct}%` }} /></div></div>;
            })}</div>
          </Card>
          <Card>
            <h2 className="text-[16px] font-bold mb-4">Audit trail</h2>
            <div className="space-y-3 max-h-[420px] overflow-y-auto">{auditEvents.slice(0, 12).map((entry) => <div key={entry.id} className="pb-3 border-b border-white/[0.06] last:border-0"><div className="flex items-start gap-2"><ShieldCheck size={15} className="text-[#F5A524] mt-0.5 shrink-0" /><div><p className="text-[13px] font-semibold">{entry.action}</p><p className="text-[12px] text-[#8C92A0]">{entry.subject}</p><p className="text-[11px] text-[#676C7A] mt-1">{entry.actor} · {dateTime(entry.timestamp)}</p></div></div></div>)}</div>
          </Card>
        </div>
      </div>
    </MobileScreen>
  );
}

export function SettingsView({ providerState, onResetDemo, onPreviewStore, onOpenScanner, bottomNav }: { providerState: ProviderState; onResetDemo: () => Promise<void>; onPreviewStore: () => void; onOpenScanner: () => void; bottomNav: React.ReactNode }) {
  return (
    <MobileScreen header={<MobileHeader title="Settings & Readiness" subtitle="Standalone mock environment—no production services connected" />} bottomBar={bottomNav}>
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <div className="flex items-start gap-3"><div className="w-11 h-11 rounded-xl bg-[#F5A524]/10 text-[#F5A524] flex items-center justify-center"><Database size={20} /></div><div><h2 className="font-bold text-[16px]">Provider status</h2><p className="text-[13px] text-[#8C92A0] mt-1">All integrations are intentionally isolated adapters.</p></div></div>
          <div className="mt-5 divide-y divide-white/[0.06]">
            <ProviderRow icon={Database} label="Data" value={providerState.dataMode === 'mock' ? 'IndexedDB mock' : 'Supabase'} />
            <ProviderRow icon={CircleDollarSign} label="Payments" value={providerState.payment === 'demo' ? 'Demo only' : providerState.payment} />
            <ProviderRow icon={Mail} label="Email" value={providerState.email === 'mock' ? 'Mock Resend adapter' : 'Resend'} />
            <ProviderRow icon={Smartphone} label="SMS" value={providerState.sms === 'mock' ? 'Mock Twilio adapter' : 'Twilio'} />
          </div>
        </Card>
        <div className="space-y-4">
          <Card><h2 className="font-bold text-[16px]">Experience testing</h2><p className="text-[13px] text-[#8C92A0] mt-1 mb-4">Move between isolated product surfaces without impersonating a production identity.</p><div className="flex flex-wrap gap-2"><Button onClick={onPreviewStore}>Open fan store</Button><Button variant="secondary" onClick={onOpenScanner}>Open scanner</Button></div></Card>
          <Card><h2 className="font-bold text-[16px]">Development data</h2><p className="text-[13px] text-[#8C92A0] mt-1 mb-4">Reset events, fans, orders, messages, and scan history to deterministic seeds.</p><Button variant="secondary" onClick={() => void onResetDemo()}><RefreshCcw size={16} /> Reset demo data</Button></Card>
        </div>
      </div>
    </MobileScreen>
  );
}

function Metric({ label, value, icon: Icon }: { label: string; value: string; icon: React.ComponentType<{ size?: number; className?: string }> }) {
  return <Card className="min-w-0"><Icon size={18} className="text-[#F5A524] mb-3" /><p className="text-[12px] font-semibold text-[#8C92A0]">{label}</p><p className="text-[20px] md:text-[24px] font-bold tracking-tight truncate mt-1">{value}</p></Card>;
}

function ProviderRow({ icon: Icon, label, value }: { icon: React.ComponentType<{ size?: number; className?: string }>; label: string; value: string }) {
  return <div className="flex items-center justify-between gap-3 py-3"><span className="flex items-center gap-2 text-[13px] text-[#AEB3BF]"><Icon size={15} /> {label}</span><StatusPill tone="success">{value}</StatusPill></div>;
}
