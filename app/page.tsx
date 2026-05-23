'use client';

/**
 * STEP 2 — Realtime + polling كـ backup
 * هنشوف: هل الـ polling بيشتغل؟ وهل الـ Realtime بيوصل events؟
 * الـ debug log هيفرق بين الاتنين.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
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

const NEXT_STATUS: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  received:  { to: 'preparing', label: 'ابدأ التحضير' },
  preparing: { to: 'ready',     label: 'جاهز للتسليم' },
  ready:     { to: 'picked_up', label: 'تم التسليم' },
};

// ─── login ───────────────────────────────────────────────────────────────────

function Login({ onLogin }: { onLogin: (rid: string) => void }) {
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr]           = useState('');
  const [loading, setLoading]   = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setLoading(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) { setErr('بيانات خاطئة'); setLoading(false); return; }
    const { data: owner } = await supabase
      .from('restaurant_owners').select('restaurant_id').eq('id', data.user.id).single();
    if (!owner?.restaurant_id) { setErr('مفيش مطعم مرتبط بالحساب'); setLoading(false); return; }
    onLogin(owner.restaurant_id);
  }

  return (
    <div style={{ minHeight: '100vh', background: '#030712', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <form onSubmit={submit} style={{ background: '#111827', borderRadius: 16, padding: 36, width: 320, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 style={{ color: '#fff', fontSize: 20, fontWeight: 700, textAlign: 'center', margin: 0 }}>🍽️ دخول</h1>
        {err && <p style={{ color: '#f87171', fontSize: 13, textAlign: 'center', margin: 0 }}>{err}</p>}
        <input type="email" placeholder="إيميل" value={email} onChange={e => setEmail(e.target.value)}
          required style={{ background: '#1f2937', color: '#fff', border: '1px solid #374151', borderRadius: 8, padding: '10px 12px', fontSize: 14, outline: 'none' }} dir="ltr" />
        <input type="password" placeholder="كلمة المرور" value={password} onChange={e => setPassword(e.target.value)}
          required style={{ background: '#1f2937', color: '#fff', border: '1px solid #374151', borderRadius: 8, padding: '10px 12px', fontSize: 14, outline: 'none' }} dir="ltr" />
        <button type="submit" disabled={loading}
          style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8, padding: '11px', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
          {loading ? '...' : 'دخول'}
        </button>
      </form>
    </div>
  );
}

// ─── order card ──────────────────────────────────────────────────────────────

function OrderCard({ order, onStatus }: { order: Order; onStatus: (id: string, s: OrderStatus) => void }) {
  const next  = NEXT_STATUS[order.status];
  const color = STATUS_COLOR[order.status];

  return (
    <div style={{ background: '#111827', borderRadius: 12, padding: 16, borderTop: `3px solid ${color}`, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: '#6b7280', fontSize: 12, fontFamily: 'monospace' }}>#{order.id.slice(-6).toUpperCase()}</span>
        <span style={{ color, background: color + '22', borderRadius: 20, padding: '2px 10px', fontSize: 12, fontWeight: 600 }}>
          {STATUS_LABEL[order.status]}
        </span>
      </div>

      <div>
        <p style={{ color: '#f9fafb', fontWeight: 600, margin: '0 0 4px' }}>
          {order.customer_name || 'عميل'} {order.order_type === 'delivery' ? '🛵' : '🏃'}
        </p>
        {order.customer_phone && <p style={{ color: '#9ca3af', fontSize: 13, margin: 0 }}>{order.customer_phone}</p>}
        {order.customer_address && <p style={{ color: '#9ca3af', fontSize: 12, margin: '4px 0 0' }}>📍 {order.customer_address}</p>}
      </div>

      <div style={{ borderTop: '1px solid #1f2937', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {order.items.map((item, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', color: '#d1d5db', fontSize: 13 }}>
            <span>{item.quantity}× {item.name_ar || item.name}</span>
            <span>{(item.price * item.quantity).toFixed(0)} ج</span>
          </div>
        ))}
        {order.notes && <p style={{ color: '#fbbf24', fontSize: 12, margin: '6px 0 0' }}>📝 {order.notes}</p>}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: '#6b7280', fontSize: 12 }}>{new Date(order.created_at).toLocaleTimeString('ar-EG')}</span>
        <span style={{ color: '#fff', fontWeight: 700, fontSize: 15 }}>{order.total.toFixed(0)} ج</span>
      </div>

      {next && (
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => onStatus(order.id, next.to)}
            style={{ flex: 1, padding: '9px', background: color, color: '#fff', border: 'none', borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
            {next.label}
          </button>
          {order.status === 'received' && (
            <button onClick={() => onStatus(order.id, 'rejected')}
              style={{ padding: '9px 14px', background: 'transparent', color: '#ef4444', border: '1px solid #7f1d1d', borderRadius: 8, fontSize: 13, cursor: 'pointer' }}>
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
  const ref = useRef<HTMLDivElement>(null);

  return (
    <div style={{
      position: 'fixed', bottom: 0, left: 0, right: 0,
      background: '#020617', borderTop: '2px solid #1e3a5f',
      padding: '8px 16px', height: 160, overflowY: 'auto',
      fontFamily: 'monospace', fontSize: 12, zIndex: 999,
    }} ref={ref}>
      <p style={{ color: '#1e40af', margin: '0 0 6px', fontWeight: 600 }}>
        🔍 Debug Log — Step 2 (Realtime + Polling كل 5 ثواني)
      </p>
      {events.length === 0 && (
        <p style={{ color: '#374151' }}>في انتظار الأحداث...</p>
      )}
      {[...events].reverse().map((e, i) => (
        <p key={i} style={{
          margin: '1px 0',
          color: e.includes('🆕') ? '#10b981'
            : e.includes('❌') || e.includes('CLOSED') || e.includes('ERROR') ? '#ef4444'
            : e.includes('✓') ? '#22c55e'
            : e.includes('📨') ? '#a78bfa'
            : '#64748b',
        }}>
          {e}
        </p>
      ))}
    </div>
  );
}

// ─── main ────────────────────────────────────────────────────────────────────

const ACTIVE_STATUSES = ['received', 'preparing', 'ready'];
const DONE_STATUSES   = ['picked_up', 'cancelled', 'rejected'];

export default function Dashboard() {
  const [restaurantId, setRestaurantId] = useState<string | null>(null);
  const [orders, setOrders]             = useState<Order[]>([]);
  const [chanStatus, setChanStatus]     = useState('connecting');
  const [events, setEvents]             = useState<string[]>([]);
  const knownIds = useRef<Set<string>>(new Set());

  function log(msg: string) {
    const t = new Date().toLocaleTimeString('ar-EG');
    setEvents(prev => [...prev.slice(-50), `[${t}] ${msg}`]);
  }

  // restore session on load
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const { data: owner } = await supabase
        .from('restaurant_owners').select('restaurant_id').eq('id', data.session.user.id).single();
      if (owner?.restaurant_id) setRestaurantId(owner.restaurant_id);
    });
  }, []);

  // fetch helper
  const fetchOrders = useCallback(async (source: string) => {
    const { data, error } = await supabase
      .from('orders').select('*')
      .eq('restaurant_id', restaurantId!)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) { log(`❌ خطأ في الفيتش (${source}): ${error.message}`); return; }
    if (data) {
      const newOrders = data as Order[];
      const newIds = newOrders.filter(o => !knownIds.current.has(o.id));
      newOrders.forEach(o => knownIds.current.add(o.id));
      setOrders(newOrders);
      if (newIds.length > 0) log(`🔄 polling وجد ${newIds.length} طلب جديد (${source})`);
    }
  }, [restaurantId]);

  // initial fetch + polling كل 5 ثواني + realtime
  useEffect(() => {
    if (!restaurantId) return;

    log('جاري تحميل الطلبات...');
    supabase
      .from('orders').select('*')
      .eq('restaurant_id', restaurantId)
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (error) { log(`❌ خطأ: ${error.message}`); return; }
        if (data) {
          setOrders(data as Order[]);
          data.forEach(o => knownIds.current.add(o.id));
          log(`✓ تم تحميل ${data.length} طلب`);
        }
      });

    // polling كل 5 ثواني
    log('✓ بدأ polling كل 5 ثواني...');
    const poll = setInterval(() => fetchOrders('poll-5s'), 5_000);

    log('جاري الاتصال بـ Supabase Realtime...');
    const ch = supabase
      .channel(`orders-step2-${restaurantId}-${Date.now()}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'orders',
        filter: `restaurant_id=eq.${restaurantId}`,
      }, payload => {
        log(`📨 حدث realtime وصل: ${payload.eventType}`);
        if (payload.eventType === 'INSERT') {
          const order = payload.new as Order;
          if (!knownIds.current.has(order.id)) {
            knownIds.current.add(order.id);
            setOrders(prev => [order, ...prev]);
            log(`🆕 طلب جديد! #${order.id.slice(-6).toUpperCase()}`);
          }
        } else if (payload.eventType === 'UPDATE') {
          setOrders(prev => prev.map(o => o.id === (payload.new as Order).id ? payload.new as Order : o));
          log(`↻ طلب اتحدث #${(payload.new as Order).id.slice(-6).toUpperCase()} → ${(payload.new as Order).status}`);
        }
      })
      .subscribe(s => {
        log(`channel status: ${s}`);
        setChanStatus(s);
      });

    return () => { clearInterval(poll); supabase.removeChannel(ch); };
  }, [restaurantId, fetchOrders]);

  async function handleStatus(id: string, newStatus: OrderStatus) {
    log(`تغيير طلب ${id.slice(-6)} → ${newStatus}`);
    const { error } = await supabase.from('orders').update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) log(`❌ فشل التحديث: ${error.message}`);
  }

  if (!restaurantId) return <Login onLogin={setRestaurantId} />;

  const active = orders.filter(o => ACTIVE_STATUSES.includes(o.status));
  const done   = orders.filter(o => DONE_STATUSES.includes(o.status));

  const statusColor = chanStatus === 'SUBSCRIBED' ? '#10b981' : chanStatus === 'CLOSED' || chanStatus === 'CHANNEL_ERROR' ? '#ef4444' : '#f59e0b';

  return (
    <div style={{ minHeight: '100vh', background: '#030712', color: '#f9fafb', fontFamily: 'system-ui, sans-serif', direction: 'rtl' }}>

      {/* topbar */}
      <div style={{ background: '#111827', borderBottom: '1px solid #1f2937', padding: '12px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, zIndex: 10 }}>
        <span style={{ fontWeight: 700, fontSize: 17 }}>🍽️ طلبات — Step 2</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: statusColor, display: 'inline-block' }} />
          <span style={{ color: statusColor }}>{chanStatus}</span>
          <span style={{ color: '#4b5563', marginRight: 8 }}>{active.length} نشط</span>
          <button onClick={async () => { await supabase.auth.signOut(); setRestaurantId(null); setOrders([]); }}
            style={{ background: 'transparent', border: '1px solid #374151', color: '#9ca3af', padding: '4px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
            خروج
          </button>
        </div>
      </div>

      {/* orders */}
      <div style={{ padding: '20px 20px 180px' }}>
        {active.length === 0 && (
          <div style={{ textAlign: 'center', padding: '60px 0', color: '#374151' }}>
            <div style={{ fontSize: 48 }}>📭</div>
            <p>مفيش طلبات نشطة</p>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
          {active.map(o => <OrderCard key={o.id} order={o} onStatus={handleStatus} />)}
        </div>

        {done.length > 0 && (
          <>
            <p style={{ color: '#374151', fontSize: 13, margin: '32px 0 12px', borderTop: '1px solid #1f2937', paddingTop: 20 }}>منتهية ({done.length})</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16, opacity: 0.5 }}>
              {done.slice(0, 8).map(o => <OrderCard key={o.id} order={o} onStatus={handleStatus} />)}
            </div>
          </>
        )}
      </div>

      <DebugLog events={events} />
    </div>
  );
}
