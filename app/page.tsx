'use client';

/**
 * STEP 1 — bare minimum:
 * Supabase Realtime only. No polling. No reconnection logic.
 * Goal: reproduce the "stops receiving orders when tab is in background" bug.
 */

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Order, OrderStatus } from '@/lib/types';

const STATUS_LABEL: Record<OrderStatus, string> = {
  received:  'جديد',
  preparing: 'جاري التحضير',
  ready:     'جاهز',
  picked_up: 'تم التسليم',
  cancelled: 'ملغي',
  rejected:  'مرفوض',
};

const STATUS_COLOR: Record<OrderStatus, string> = {
  received:  '#3b82f6',
  preparing: '#f59e0b',
  ready:     '#10b981',
  picked_up: '#6b7280',
  cancelled: '#ef4444',
  rejected:  '#dc2626',
};

// ─── login ───────────────────────────────────────────────────────────────────

function Login({ onLogin }: { onLogin: (rid: string) => void }) {
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr]           = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) { setErr('بيانات خاطئة'); return; }
    const { data: owner } = await supabase
      .from('restaurant_owners').select('restaurant_id').eq('id', data.user.id).single();
    if (!owner?.restaurant_id) { setErr('مفيش مطعم مرتبط'); return; }
    onLogin(owner.restaurant_id);
  }

  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center">
      <form onSubmit={submit} className="bg-gray-900 rounded-2xl p-10 w-80 flex flex-col gap-4">
        <h1 className="text-white text-xl font-bold text-center">🍽️ دخول</h1>
        {err && <p className="text-red-400 text-sm text-center">{err}</p>}
        <input type="email" placeholder="إيميل" value={email} onChange={e => setEmail(e.target.value)}
          required className="bg-gray-800 text-white rounded-lg px-3 py-2 text-sm outline-none" dir="ltr" />
        <input type="password" placeholder="كلمة المرور" value={password} onChange={e => setPassword(e.target.value)}
          required className="bg-gray-800 text-white rounded-lg px-3 py-2 text-sm outline-none" dir="ltr" />
        <button className="bg-blue-600 text-white rounded-lg py-2 font-semibold">دخول</button>
      </form>
    </div>
  );
}

// ─── order card ──────────────────────────────────────────────────────────────

function OrderCard({ order, onStatus }: { order: Order; onStatus: (id: string, s: OrderStatus) => void }) {
  const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
    received:  { to: 'preparing', label: 'ابدأ التحضير' },
    preparing: { to: 'ready',     label: 'جاهز' },
    ready:     { to: 'picked_up', label: 'تم التسليم' },
  };
  const next = NEXT[order.status];
  const color = STATUS_COLOR[order.status];

  return (
    <div className="bg-gray-900 rounded-xl p-4 flex flex-col gap-3" style={{ borderTop: `3px solid ${color}` }}>
      <div className="flex justify-between items-center">
        <span className="text-gray-400 text-xs font-mono">#{order.id.slice(-6).toUpperCase()}</span>
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ color, background: color + '22' }}>
          {STATUS_LABEL[order.status]}
        </span>
      </div>

      <div>
        <p className="text-white font-semibold">{order.customer_name || 'عميل'} {order.order_type === 'delivery' ? '🛵' : '🏃'}</p>
        {order.customer_phone && <p className="text-gray-500 text-sm">{order.customer_phone}</p>}
        {order.customer_address && <p className="text-gray-500 text-xs mt-1">📍 {order.customer_address}</p>}
      </div>

      <div className="border-t border-gray-800 pt-2 flex flex-col gap-1">
        {order.items.map((item, i) => (
          <div key={i} className="flex justify-between text-sm text-gray-300">
            <span>{item.quantity}× {item.name_ar || item.name}</span>
            <span>{(item.price * item.quantity).toFixed(0)} ج</span>
          </div>
        ))}
        {order.notes && <p className="text-yellow-400 text-xs mt-1">📝 {order.notes}</p>}
      </div>

      <div className="flex justify-between items-center">
        <span className="text-gray-500 text-xs">{new Date(order.created_at).toLocaleTimeString('ar-EG')}</span>
        <span className="text-white font-bold">{order.total.toFixed(0)} ج</span>
      </div>

      {next && (
        <div className="flex gap-2">
          <button onClick={() => onStatus(order.id, next.to)}
            className="flex-1 py-2 rounded-lg text-white text-sm font-semibold"
            style={{ background: color }}>
            {next.label}
          </button>
          {order.status === 'received' && (
            <button onClick={() => onStatus(order.id, 'rejected')}
              className="px-3 py-2 rounded-lg text-red-400 text-sm border border-red-800">
              رفض
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── debug log ───────────────────────────────────────────────────────────────

function DebugLog({ events }: { events: string[] }) {
  return (
    <div className="fixed bottom-0 left-0 right-0 bg-gray-950 border-t border-gray-800 p-3 max-h-36 overflow-y-auto font-mono text-xs text-gray-400">
      <p className="text-gray-600 mb-1">— debug log (step 1: no reconnection logic) —</p>
      {[...events].reverse().map((e, i) => <p key={i}>{e}</p>)}
    </div>
  );
}

// ─── main ────────────────────────────────────────────────────────────────────

export default function Dashboard() {
  const [restaurantId, setRestaurantId] = useState<string | null>(null);
  const [orders, setOrders]             = useState<Order[]>([]);
  const [status, setStatus]             = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [events, setEvents]             = useState<string[]>([]);
  const knownIds = useRef<Set<string>>(new Set());

  function log(msg: string) {
    const t = new Date().toLocaleTimeString('ar-EG');
    setEvents(prev => [...prev.slice(-30), `[${t}] ${msg}`]);
  }

  // restore session
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const { data: owner } = await supabase
        .from('restaurant_owners').select('restaurant_id').eq('id', data.session.user.id).single();
      if (owner?.restaurant_id) setRestaurantId(owner.restaurant_id);
    });
  }, []);

  // initial fetch + realtime — STEP 1: nothing else
  useEffect(() => {
    if (!restaurantId) return;

    log('جاري تحميل الطلبات...');
    supabase
      .from('orders').select('*')
      .eq('restaurant_id', restaurantId)
      .in('status', ['received', 'preparing', 'ready', 'picked_up', 'cancelled', 'rejected'])
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data }) => {
        if (data) {
          setOrders(data as Order[]);
          data.forEach(o => knownIds.current.add(o.id));
          log(`✓ تم تحميل ${data.length} طلب`);
        }
      });

    const ch = supabase
      .channel(`orders-step1-${restaurantId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'orders',
        filter: `restaurant_id=eq.${restaurantId}`,
      }, payload => {
        log(`📨 حدث realtime: ${payload.eventType}`);
        if (payload.eventType === 'INSERT') {
          const order = payload.new as Order;
          if (!knownIds.current.has(order.id)) {
            knownIds.current.add(order.id);
            setOrders(prev => [order, ...prev]);
            log(`🆕 طلب جديد #${order.id.slice(-6).toUpperCase()}`);
          }
        } else if (payload.eventType === 'UPDATE') {
          setOrders(prev => prev.map(o => o.id === (payload.new as Order).id ? payload.new as Order : o));
        }
      })
      .subscribe(s => {
        log(`channel status: ${s}`);
        setStatus(s === 'SUBSCRIBED' ? 'connected' : s === 'CLOSED' || s === 'CHANNEL_ERROR' ? 'disconnected' : 'connecting');
      });

    return () => { supabase.removeChannel(ch); };
  }, [restaurantId]);

  async function handleStatus(id: string, newStatus: OrderStatus) {
    log(`تغيير الطلب ${id.slice(-6)} → ${newStatus}`);
    await supabase.from('orders').update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', id);
  }

  if (!restaurantId) return <Login onLogin={setRestaurantId} />;

  const active = orders.filter(o => ['received', 'preparing', 'ready'].includes(o.status));
  const done   = orders.filter(o => ['picked_up', 'cancelled', 'rejected'].includes(o.status));

  const statusColor = { connecting: '#f59e0b', connected: '#10b981', disconnected: '#ef4444' }[status];
  const statusText  = { connecting: 'جاري الاتصال...', connected: 'متصل', disconnected: 'انقطع الاتصال!' }[status];

  return (
    <div className="min-h-screen bg-gray-950 text-white" dir="rtl">
      {/* topbar */}
      <div className="bg-gray-900 border-b border-gray-800 px-6 py-3 flex justify-between items-center sticky top-0 z-10">
        <span className="font-bold text-lg">🍽️ طلبات (step 1)</span>
        <span className="flex items-center gap-2 text-sm" style={{ color: statusColor }}>
          <span className="w-2 h-2 rounded-full inline-block" style={{ background: statusColor }} />
          {statusText}
        </span>
      </div>

      {/* orders grid */}
      <div className="p-6 pb-44">
        <p className="text-gray-500 text-sm mb-4">{active.length} نشط · {done.length} منتهي</p>
        {active.length === 0 && (
          <p className="text-gray-600 text-center py-16 text-4xl">📭</p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {active.map(o => <OrderCard key={o.id} order={o} onStatus={handleStatus} />)}
        </div>
        {done.length > 0 && (
          <>
            <p className="text-gray-600 text-sm mt-8 mb-4 border-t border-gray-800 pt-6">منتهية</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 opacity-50">
              {done.slice(0, 10).map(o => <OrderCard key={o.id} order={o} onStatus={handleStatus} />)}
            </div>
          </>
        )}
      </div>

      <DebugLog events={events} />
    </div>
  );
}
