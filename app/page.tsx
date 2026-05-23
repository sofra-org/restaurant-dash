'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Order, OrderStatus } from '@/lib/types';

// ─── helpers ────────────────────────────────────────────────────────────────

const STATUS: Record<OrderStatus, { label: string; color: string; next?: OrderStatus; nextLabel?: string }> = {
  received:  { label: 'جديد',          color: '#3B82F6', next: 'preparing', nextLabel: 'ابدأ التحضير' },
  preparing: { label: 'جاري التحضير',  color: '#F59E0B', next: 'ready',     nextLabel: 'جاهز للتسليم' },
  ready:     { label: 'جاهز',          color: '#10B981', next: 'picked_up', nextLabel: 'تم التسليم' },
  picked_up: { label: 'تم التسليم',    color: '#6B7280' },
  cancelled: { label: 'ملغي',          color: '#EF4444' },
  rejected:  { label: 'مرفوض',         color: '#DC2626' },
};

function timeAgo(iso: string) {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return `منذ ${diff} ث`;
  if (diff < 3600) return `منذ ${Math.floor(diff / 60)} د`;
  return `منذ ${Math.floor(diff / 3600)} س`;
}

// ─── login form ──────────────────────────────────────────────────────────────

function LoginScreen({ onLogin }: { onLogin: (restaurantId: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password });
    if (authError || !data.user) {
      setError('بيانات خاطئة، حاول تاني');
      setLoading(false);
      return;
    }
    const { data: owner } = await supabase
      .from('restaurant_owners')
      .select('restaurant_id')
      .eq('id', data.user.id)
      .single();
    if (!owner?.restaurant_id) {
      setError('مش لقيناش مطعم مرتبط بالحساب ده');
      setLoading(false);
      return;
    }
    onLogin(owner.restaurant_id);
  }

  return (
    <div style={{ minHeight: '100vh', background: '#0f172a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <form onSubmit={handleSubmit} style={{
        background: '#1e293b', borderRadius: 16, padding: 40, width: 340,
        boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
      }}>
        <h1 style={{ color: '#f8fafc', fontSize: 22, fontWeight: 700, textAlign: 'center', marginBottom: 8 }}>
          🍽️ داشبورد المطعم
        </h1>
        <p style={{ color: '#94a3b8', textAlign: 'center', marginBottom: 28, fontSize: 14 }}>سجّل دخولك لاستقبال الطلبات</p>

        {error && (
          <div style={{ background: '#450a0a', border: '1px solid #ef4444', borderRadius: 8, padding: '10px 14px', color: '#fca5a5', marginBottom: 16, fontSize: 14 }}>
            {error}
          </div>
        )}

        <label style={labelStyle}>البريد الإلكتروني</label>
        <input type="email" value={email} onChange={e => setEmail(e.target.value)}
          required style={inputStyle} placeholder="example@email.com" dir="ltr" />

        <label style={labelStyle}>كلمة المرور</label>
        <input type="password" value={password} onChange={e => setPassword(e.target.value)}
          required style={inputStyle} placeholder="••••••••" dir="ltr" />

        <button type="submit" disabled={loading} style={{
          width: '100%', padding: '12px', background: loading ? '#334155' : '#3b82f6',
          color: '#fff', border: 'none', borderRadius: 10, fontSize: 16, fontWeight: 600,
          cursor: loading ? 'not-allowed' : 'pointer', marginTop: 8, transition: 'background .2s',
        }}>
          {loading ? '...' : 'دخول'}
        </button>
      </form>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: 'block', color: '#94a3b8', fontSize: 13, marginBottom: 6, marginTop: 16 };
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', background: '#0f172a', border: '1px solid #334155',
  borderRadius: 8, color: '#f8fafc', fontSize: 15, outline: 'none', boxSizing: 'border-box',
};

// ─── order card ──────────────────────────────────────────────────────────────

function OrderCard({ order, onStatusChange }: { order: Order; onStatusChange: (id: string, status: OrderStatus) => void }) {
  const [loading, setLoading] = useState(false);
  const info = STATUS[order.status];
  const isActive = order.status === 'received' || order.status === 'preparing' || order.status === 'ready';

  async function advance() {
    if (!info.next) return;
    setLoading(true);
    await onStatusChange(order.id, info.next);
    setLoading(false);
  }

  async function reject() {
    setLoading(true);
    await onStatusChange(order.id, 'rejected');
    setLoading(false);
  }

  return (
    <div style={{
      background: '#1e293b', borderRadius: 14, padding: 20,
      border: `2px solid ${isActive ? info.color + '44' : '#1e293b'}`,
      boxShadow: order.status === 'received' ? `0 0 20px ${info.color}33` : 'none',
      transition: 'all .3s',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <span style={{ color: '#94a3b8', fontSize: 13 }}>#{order.id.slice(-6).toUpperCase()}</span>
        <span style={{
          background: info.color + '22', color: info.color,
          borderRadius: 20, padding: '3px 12px', fontSize: 12, fontWeight: 600,
        }}>
          {info.label}
        </span>
      </div>

      <div style={{ marginBottom: 12 }}>
        <p style={{ color: '#f1f5f9', fontWeight: 600, fontSize: 15, margin: '0 0 4px' }}>
          {order.customer_name || 'عميل'}
          {order.order_type === 'delivery' ? ' 🛵' : ' 🏃'}
        </p>
        {order.customer_phone && (
          <p style={{ color: '#64748b', fontSize: 13, margin: 0 }}>{order.customer_phone}</p>
        )}
        {order.customer_address && (
          <p style={{ color: '#64748b', fontSize: 12, margin: '4px 0 0', lineHeight: 1.4 }}>📍 {order.customer_address}</p>
        )}
      </div>

      <div style={{ borderTop: '1px solid #334155', borderBottom: '1px solid #334155', padding: '10px 0', margin: '0 0 12px' }}>
        {order.items.map((item, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', color: '#cbd5e1', fontSize: 14, marginBottom: 4 }}>
            <span>{item.quantity}× {item.name_ar || item.name}</span>
            <span>{(item.price * item.quantity).toFixed(0)} ج</span>
          </div>
        ))}
        {order.notes && (
          <p style={{ color: '#f59e0b', fontSize: 12, margin: '8px 0 0' }}>📝 {order.notes}</p>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <span style={{ color: '#94a3b8', fontSize: 13 }}>{timeAgo(order.created_at)}</span>
        <span style={{ color: '#f8fafc', fontWeight: 700, fontSize: 16 }}>
          {order.total.toFixed(0)} ج
          {order.delivery_fee ? ` + ${order.delivery_fee} توصيل` : ''}
        </span>
      </div>

      {isActive && (
        <div style={{ display: 'flex', gap: 8 }}>
          {info.next && (
            <button onClick={advance} disabled={loading} style={{
              flex: 1, padding: '10px', background: info.color, color: '#fff',
              border: 'none', borderRadius: 9, fontWeight: 600, fontSize: 14,
              cursor: 'pointer', opacity: loading ? .6 : 1,
            }}>
              {loading ? '...' : info.nextLabel}
            </button>
          )}
          {order.status === 'received' && (
            <button onClick={reject} disabled={loading} style={{
              padding: '10px 14px', background: '#450a0a', color: '#ef4444',
              border: '1px solid #ef4444', borderRadius: 9, fontWeight: 600, fontSize: 14,
              cursor: 'pointer', opacity: loading ? .6 : 1,
            }}>
              رفض
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── main dashboard ──────────────────────────────────────────────────────────

const ACTIVE = ['received', 'preparing', 'ready'] as const;
const DONE   = ['picked_up', 'cancelled', 'rejected'] as const;

export default function Dashboard() {
  const [restaurantId, setRestaurantId] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useState<'active' | 'done'>('active');
  const [connected, setConnected] = useState(false);
  const knownIds = useRef<Set<string>>(new Set());
  const audioCtx = useRef<AudioContext | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const { data: owner } = await supabase
        .from('restaurant_owners')
        .select('restaurant_id')
        .eq('id', data.session.user.id)
        .single();
      if (owner?.restaurant_id) setRestaurantId(owner.restaurant_id);
    });
  }, []);

  function playBeep() {
    try {
      if (!audioCtx.current) audioCtx.current = new AudioContext();
      const ctx = audioCtx.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.4, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.6);
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.frequency.value = 1100;
      gain2.gain.setValueAtTime(0.4, ctx.currentTime + 0.7);
      gain2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.3);
      osc2.start(ctx.currentTime + 0.7);
      osc2.stop(ctx.currentTime + 1.3);
    } catch { /* browser blocked audio */ }
  }

  useEffect(() => {
    if (!restaurantId) return;

    supabase
      .from('orders')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .in('status', [...ACTIVE, ...DONE])
      .order('created_at', { ascending: false })
      .limit(80)
      .then(({ data }) => {
        if (data) {
          setOrders(data as Order[]);
          data.forEach(o => knownIds.current.add(o.id));
        }
      });

    const channel = supabase
      .channel('orders-live')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `restaurant_id=eq.${restaurantId}`,
      }, payload => {
        if (payload.eventType === 'INSERT') {
          const order = payload.new as Order;
          if (!knownIds.current.has(order.id)) {
            knownIds.current.add(order.id);
            setOrders(prev => [order, ...prev]);
            playBeep();
          }
        } else if (payload.eventType === 'UPDATE') {
          const updated = payload.new as Order;
          setOrders(prev => prev.map(o => o.id === updated.id ? updated : o));
        } else if (payload.eventType === 'DELETE') {
          setOrders(prev => prev.filter(o => o.id !== (payload.old as Order).id));
        }
      })
      .subscribe(status => setConnected(status === 'SUBSCRIBED'));

    return () => { supabase.removeChannel(channel); };
  }, [restaurantId]);

  async function handleStatusChange(id: string, status: OrderStatus) {
    await supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    setRestaurantId(null);
    setOrders([]);
    knownIds.current.clear();
  }

  if (!restaurantId) return <LoginScreen onLogin={setRestaurantId} />;

  const activeOrders = orders.filter(o => (ACTIVE as readonly string[]).includes(o.status));
  const doneOrders   = orders.filter(o => (DONE as readonly string[]).includes(o.status));
  const shown = tab === 'active' ? activeOrders : doneOrders;

  return (
    <div style={{ minHeight: '100vh', background: '#0f172a', fontFamily: 'system-ui, sans-serif', direction: 'rtl' }}>
      <div style={{
        background: '#1e293b', borderBottom: '1px solid #334155',
        padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        position: 'sticky', top: 0, zIndex: 10,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 22 }}>🍽️</span>
          <span style={{ color: '#f8fafc', fontWeight: 700, fontSize: 18 }}>داشبورد الطلبات</span>
          <span style={{
            width: 8, height: 8, borderRadius: '50%', display: 'inline-block',
            background: connected ? '#10b981' : '#ef4444',
            boxShadow: connected ? '0 0 8px #10b981' : 'none',
          }} title={connected ? 'متصل' : 'غير متصل'} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <span style={{ color: '#64748b', fontSize: 14 }}>
            {activeOrders.length} طلب نشط
          </span>
          <button onClick={handleLogout} style={{
            background: 'transparent', border: '1px solid #334155', color: '#94a3b8',
            padding: '6px 14px', borderRadius: 8, cursor: 'pointer', fontSize: 13,
          }}>
            خروج
          </button>
        </div>
      </div>

      <div style={{ padding: '16px 24px 0', display: 'flex', gap: 8 }}>
        {(['active', 'done'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)} style={{
            padding: '8px 20px', borderRadius: 10, border: 'none', cursor: 'pointer',
            fontWeight: 600, fontSize: 14,
            background: tab === t ? '#3b82f6' : '#1e293b',
            color: tab === t ? '#fff' : '#64748b',
          }}>
            {t === 'active' ? `نشطة (${activeOrders.length})` : `منتهية (${doneOrders.length})`}
          </button>
        ))}
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
        gap: 16, padding: 24,
      }}>
        {shown.length === 0 && (
          <div style={{ gridColumn: '1/-1', textAlign: 'center', padding: 60, color: '#475569' }}>
            <div style={{ fontSize: 48, marginBottom: 12 }}>📭</div>
            <p style={{ margin: 0 }}>{tab === 'active' ? 'مفيش طلبات نشطة دلوقتي' : 'مفيش طلبات منتهية'}</p>
          </div>
        )}
        {shown.map(order => (
          <OrderCard key={order.id} order={order} onStatusChange={handleStatusChange} />
        ))}
      </div>
    </div>
  );
}
