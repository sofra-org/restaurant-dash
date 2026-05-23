'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Order, OrderStatus, DeliveryAgent, Message } from '@/lib/types';

// ─── constants ───────────────────────────────────────────────────────────────

const STATUS_INFO: Record<OrderStatus, { label: string; color: string; bg: string }> = {
  received:  { label: 'جديد',           color: '#3B82F6', bg: '#EFF6FF' },
  preparing: { label: 'جاري التحضير',   color: '#F59E0B', bg: '#FFFBEB' },
  ready:     { label: 'جاهز',           color: '#10B981', bg: '#ECFDF5' },
  picked_up: { label: 'تم التسليم',     color: '#6B7280', bg: '#F9FAFB' },
  cancelled: { label: 'ملغي',           color: '#EF4444', bg: '#FEF2F2' },
  rejected:  { label: 'مرفوض',          color: '#DC2626', bg: '#FEF2F2' },
};

const NEXT_STATUS: Partial<Record<OrderStatus, { to: OrderStatus; label: string; color: string }>> = {
  received:  { to: 'preparing', label: 'تم الاستلام — بدء التحضير', color: '#F59E0B' },
  preparing: { to: 'ready',     label: 'تم التحضير',                 color: '#10B981' },
  ready:     { to: 'picked_up', label: 'تم التسليم',                 color: '#6B7280' },
};

type Filter = 'received' | 'preparing' | 'ready' | 'picked_up' | 'cancelled';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'received',  label: 'جديد' },
  { key: 'preparing', label: 'جاري التحضير' },
  { key: 'ready',     label: 'جاهز' },
  { key: 'picked_up', label: 'مكتمل' },
  { key: 'cancelled', label: 'ملغي/مرفوض' },
];

const ORDER_TIMEOUT_MS = 5 * 60 * 1000;

// ─── sound ───────────────────────────────────────────────────────────────────

function playBeep() {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const beep = (freq: number, start: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = freq;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.4, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + dur);
    };
    beep(880, 0, 0.12);
    beep(1100, 0.15, 0.12);
    beep(1320, 0.30, 0.20);
  } catch {}
}

// ─── print invoice ────────────────────────────────────────────────────────────

function printInvoice(order: Order, restaurantName: string) {
  const itemsTotal = order.items.reduce((s, it) => s + it.price * it.quantity, 0);
  const deliveryFee = order.order_type === 'delivery'
    ? (order.delivery_fee != null ? order.delivery_fee : Math.max(0, Number(order.total) - itemsTotal))
    : 0;
  const orderDate = new Date(order.created_at).toLocaleString('ar-SA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const printDate = new Date().toLocaleString('ar-SA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const itemsHtml = order.items.map(item =>
    `<tr>
      <td class="item-name">${item.name_ar || item.name}${item.notes ? `<span class="item-note">${item.notes}</span>` : ''}</td>
      <td class="item-qty">${item.quantity}×</td>
      <td class="item-price">${(item.price * item.quantity).toFixed(0)} ج.م</td>
    </tr>`
  ).join('');
  const html = `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>فاتورة #${order.id.slice(-6).toUpperCase()}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 12px; color: #1a1a1a; padding: 14px; max-width: 420px; margin: auto; direction: rtl; }
  .header { display: flex; justify-content: space-between; align-items: center; padding-bottom: 10px; border-bottom: 2px solid #E8530E; margin-bottom: 12px; }
  .header-text { text-align: right; }
  .invoice-title { font-size: 11px; color: #888; }
  .order-id { font-size: 17px; font-weight: 800; color: #1a1a1a; margin: 2px 0; }
  .order-type { font-size: 11px; font-weight: 700; color: #E8530E; }
  .logo { width: 44px; height: 44px; object-fit: contain; }
  .two-col { display: flex; gap: 0; margin-bottom: 12px; }
  .col-items { flex: 3; padding-left: 10px; border-left: 1px solid #eee; }
  .col-info { flex: 2; }
  .section-title { font-size: 10px; font-weight: 700; color: #E8530E; letter-spacing: 0.8px; margin-bottom: 6px; padding-bottom: 3px; border-bottom: 1px solid #f0f0f0; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; table-layout: fixed; }
  td { padding: 5px 2px; border-bottom: 1px solid #f5f5f5; vertical-align: top; word-wrap: break-word; word-break: break-word; }
  .item-name { font-weight: 600; }
  .item-note { display: block; font-size: 9px; color: #888; font-weight: 400; margin-top: 1px; }
  .item-qty { text-align: center; color: #666; width: 24px; }
  .item-price { text-align: left; font-weight: 700; width: 60px; white-space: nowrap; }
  .info-row { font-size: 11px; margin-bottom: 5px; }
  .info-label { color: #888; font-size: 10px; display: block; }
  .info-value { font-weight: 600; word-wrap: break-word; word-break: break-word; }
  .totals-section { border-top: 1px dashed #ddd; padding-top: 10px; margin-bottom: 10px; }
  .total-row { display: flex; justify-content: space-between; font-size: 12px; font-weight: 600; margin-bottom: 4px; }
  .grand-total { display: flex; justify-content: space-between; font-size: 15px; font-weight: 800; color: #E8530E; margin-top: 8px; padding-top: 8px; border-top: 2px solid #E8530E; }
  .notes-section { margin-bottom: 10px; }
  .notes-text { font-size: 11px; color: #444; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
  .footer { text-align: center; font-size: 10px; color: #bbb; padding-top: 10px; border-top: 1px solid #f0f0f0; }
  @media print { body { padding: 0; max-width: 100%; } .two-col { page-break-inside: avoid; } }
</style></head><body>
  <div class="header">
    <div class="header-text">
      <div class="invoice-title">فاتورة طلب</div>
      <div class="order-id">#${order.id.slice(-6).toUpperCase()}</div>
      <div class="order-type">${order.order_type === 'delivery' ? '🚚 توصيل' : '🏪 استلام'}</div>
    </div>
    <img class="logo" src="${window.location.origin}/logo.png" onerror="this.style.display='none'" />
  </div>
  <div class="two-col">
    <div class="col-items">
      <div class="section-title">الأصناف</div>
      <table>${itemsHtml}</table>
    </div>
    <div class="col-info">
      <div class="section-title">معلومات الطلب</div>
      <div class="info-row"><span class="info-label">وقت الطلب</span><span class="info-value">${orderDate}</span></div>
      <div class="info-row"><span class="info-label">وقت الطباعة</span><span class="info-value">${printDate}</span></div>
      ${order.customer_name ? `<div class="info-row"><span class="info-label">العميل</span><span class="info-value">${order.customer_name}</span></div>` : ''}
      ${order.customer_phone ? `<div class="info-row"><span class="info-label">الهاتف</span><span class="info-value">${order.customer_phone}</span></div>` : ''}
      ${order.customer_address ? `<div class="info-row"><span class="info-label">العنوان</span><span class="info-value">${order.customer_address}</span></div>` : ''}
      ${order.estimated_time ? `<div class="info-row"><span class="info-label">وقت التحضير</span><span class="info-value">${order.estimated_time} دقيقة</span></div>` : ''}
      ${order.delivery_agent_name ? `<div class="info-row"><span class="info-label">المندوب</span><span class="info-value">${order.delivery_agent_name}</span></div>` : ''}
    </div>
  </div>
  <div class="totals-section">
    <div class="total-row"><span>المجموع الفرعي</span><span>${itemsTotal.toFixed(0)} ج.م</span></div>
    ${deliveryFee > 0 ? `<div class="total-row"><span>رسوم التوصيل</span><span>${deliveryFee.toFixed(0)} ج.م</span></div>` : ''}
    <div class="grand-total"><span>الإجمالي</span><span>${order.total} ج.م</span></div>
  </div>
  ${order.notes ? `<div class="notes-section"><div class="section-title">ملاحظات العميل</div><p class="notes-text">${order.notes}</p></div>` : ''}
  <div class="footer">شكراً لطلبك من ${restaurantName || 'سفرة'} 🧡</div>
</body></html>`;
  const win = window.open('', '_blank');
  if (win) { win.document.write(html); win.document.close(); win.focus(); setTimeout(() => win.print(), 500); }
}

// ─── countdown banner ─────────────────────────────────────────────────────────

function useCountdownTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
}

function CountdownBanner({ createdAt }: { createdAt: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  useCountdownTick();
  if (!mounted) return null;
  const elapsed = Date.now() - new Date(createdAt).getTime();
  const remaining = ORDER_TIMEOUT_MS - elapsed;
  const expired = remaining <= 0;
  const mins = Math.floor(Math.max(0, remaining) / 60000);
  const secs = Math.floor((Math.max(0, remaining) % 60000) / 1000);
  const urgent = expired || mins < 1;
  return (
    <div style={{ padding: '6px 16px', borderTop: `1px solid ${urgent ? '#FECACA' : '#FDE68A'}`, background: urgent ? '#FEF2F2' : '#FFFBEB', display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ fontSize: 11 }}>⏰</span>
      <span style={{ fontSize: 12, fontWeight: 700, color: urgent ? '#DC2626' : '#D97706' }}>
        {expired ? 'انتهى وقت القبول' : `متبقي: ${mins}:${String(secs).padStart(2, '0')}`}
      </span>
    </div>
  );
}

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
    <div style={{ minHeight: '100vh', background: '#F9FAFB', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <form onSubmit={submit} style={{ background: '#fff', borderRadius: 20, padding: 36, width: 320, display: 'flex', flexDirection: 'column', gap: 14, boxShadow: '0 4px 24px rgba(0,0,0,0.08)' }}>
        <div style={{ textAlign: 'center', marginBottom: 4 }}>
          <img src="/logo.png" onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} style={{ width: 64, height: 64, objectFit: 'contain', margin: '0 auto 10px', display: 'block' }} />
          <h1 style={{ color: '#111827', fontSize: 20, fontWeight: 700, margin: 0 }}>لوحة التحكم</h1>
        </div>
        {err && <p style={{ color: '#EF4444', fontSize: 13, textAlign: 'center', margin: 0 }}>{err}</p>}
        <input type="email" placeholder="البريد الإلكتروني" value={email} onChange={e => setEmail(e.target.value)}
          required style={{ background: '#F9FAFB', color: '#111827', border: '1px solid #E5E7EB', borderRadius: 10, padding: '11px 14px', fontSize: 14, outline: 'none', direction: 'ltr' }} />
        <input type="password" placeholder="كلمة المرور" value={password} onChange={e => setPassword(e.target.value)}
          required style={{ background: '#F9FAFB', color: '#111827', border: '1px solid #E5E7EB', borderRadius: 10, padding: '11px 14px', fontSize: 14, outline: 'none', direction: 'ltr' }} />
        <button type="submit" disabled={loading}
          style={{ background: '#E8530E', color: '#fff', border: 'none', borderRadius: 10, padding: '12px', fontSize: 15, fontWeight: 600, cursor: 'pointer', opacity: loading ? 0.7 : 1 }}>
          {loading ? '...' : 'دخول'}
        </button>
      </form>
    </div>
  );
}

// ─── reject confirmation ──────────────────────────────────────────────────────

function RejectConfirm({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 20, padding: 28, width: 300, textAlign: 'center', boxShadow: '0 8px 40px rgba(0,0,0,0.15)' }}>
        <div style={{ width: 52, height: 52, borderRadius: '50%', background: '#FEF2F2', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: 22 }}>🚫</div>
        <p style={{ fontWeight: 700, fontSize: 16, color: '#111827', margin: '0 0 8px' }}>رفض الطلب</p>
        <p style={{ fontSize: 13, color: '#6B7280', margin: '0 0 24px' }}>هل أنت متأكد من رفض هذا الطلب؟</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onCancel} style={{ flex: 1, padding: '11px', borderRadius: 12, border: '1px solid #E5E7EB', background: '#F9FAFB', color: '#374151', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>إلغاء</button>
          <button onClick={onConfirm} style={{ flex: 1, padding: '11px', borderRadius: 12, border: 'none', background: '#EF4444', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>رفض</button>
        </div>
      </div>
    </div>
  );
}

// ─── estimated time modal ─────────────────────────────────────────────────────

const TIME_PRESETS = ['15', '20', '30', '40', '45', '60', '75', '90'];

function EstimatedTimeModal({ onSave, onClose }: { onSave: (time: string) => void; onClose: () => void }) {
  const [time, setTime] = useState('30');
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 90, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 20, width: '100%', maxWidth: 340, boxShadow: '0 8px 40px rgba(0,0,0,0.15)' }}>
        <div style={{ padding: '18px 20px 14px', borderBottom: '1px solid #F3F4F6', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>⏱️</span>
            <span style={{ fontWeight: 700, fontSize: 15, color: '#111827' }}>وقت التحضير المتوقع</span>
          </div>
          <button onClick={onClose} style={{ background: '#F3F4F6', border: 'none', borderRadius: '50%', width: 30, height: 30, cursor: 'pointer', color: '#6B7280', fontSize: 14 }}>✕</button>
        </div>
        <div style={{ padding: '16px 20px' }}>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: '#6B7280' }}>اختر أو أدخل الوقت بالدقائق</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 14 }}>
            {TIME_PRESETS.map(p => (
              <button key={p} onClick={() => setTime(p)}
                style={{ padding: '10px 4px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', background: time === p ? '#E8530E' : '#F9FAFB', color: time === p ? '#fff' : '#374151', border: time === p ? 'none' : '1px solid #E5E7EB' }}>
                {p} د
              </button>
            ))}
          </div>
          <input type="number" min="1" max="300" value={time} onChange={e => setTime(e.target.value)}
            style={{ width: '100%', border: '1px solid #E5E7EB', borderRadius: 10, padding: '11px', textAlign: 'center', fontSize: 18, fontWeight: 700, color: '#111827', outline: 'none', boxSizing: 'border-box' }} />
        </div>
        <div style={{ padding: '0 20px 20px', display: 'flex', gap: 10 }}>
          <button onClick={onClose} style={{ flex: 1, padding: '12px', borderRadius: 12, border: '1px solid #E5E7EB', background: '#F9FAFB', color: '#374151', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>إلغاء</button>
          <button onClick={() => { if (time && parseInt(time) > 0) onSave(time); }}
            style={{ flex: 1, padding: '12px', borderRadius: 12, border: 'none', background: '#E8530E', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>تأكيد</button>
        </div>
      </div>
    </div>
  );
}

// ─── delivery fee modal ───────────────────────────────────────────────────────

const FEE_PRESETS = [0, 5, 10, 15, 20, 25, 30, 50];

function DeliveryFeeModal({ defaultFee, onSave, onClose }: { defaultFee: number; onSave: (fee: number) => void; onClose: () => void }) {
  const [fee, setFee] = useState(defaultFee.toString());
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 90, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 20, width: '100%', maxWidth: 340, boxShadow: '0 8px 40px rgba(0,0,0,0.15)' }}>
        <div style={{ padding: '18px 20px 14px', borderBottom: '1px solid #F3F4F6', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>🛵</span>
            <span style={{ fontWeight: 700, fontSize: 15, color: '#111827' }}>رسوم التوصيل</span>
          </div>
          <button onClick={onClose} style={{ background: '#F3F4F6', border: 'none', borderRadius: '50%', width: 30, height: 30, cursor: 'pointer', color: '#6B7280', fontSize: 14 }}>✕</button>
        </div>
        <div style={{ padding: '16px 20px' }}>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: '#6B7280' }}>اختر أو أدخل رسوم التوصيل (ج.م)</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 14 }}>
            {FEE_PRESETS.map(p => (
              <button key={p} onClick={() => setFee(p.toString())}
                style={{ padding: '10px 4px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', background: fee === p.toString() ? '#6366F1' : '#F9FAFB', color: fee === p.toString() ? '#fff' : '#374151', border: fee === p.toString() ? 'none' : '1px solid #E5E7EB' }}>
                {p === 0 ? 'مجاني' : p}
              </button>
            ))}
          </div>
          <input type="number" min="0" max="999" value={fee} onChange={e => setFee(e.target.value)}
            style={{ width: '100%', border: '1px solid #E5E7EB', borderRadius: 10, padding: '11px', textAlign: 'center', fontSize: 18, fontWeight: 700, color: '#111827', outline: 'none', boxSizing: 'border-box' }} />
        </div>
        <div style={{ padding: '0 20px 20px', display: 'flex', gap: 10 }}>
          <button onClick={onClose} style={{ flex: 1, padding: '12px', borderRadius: 12, border: '1px solid #E5E7EB', background: '#F9FAFB', color: '#374151', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>إلغاء</button>
          <button onClick={() => { const v = parseFloat(fee); if (!isNaN(v) && v >= 0) onSave(v); }}
            style={{ flex: 1, padding: '12px', borderRadius: 12, border: 'none', background: '#6366F1', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>تأكيد</button>
        </div>
      </div>
    </div>
  );
}

// ─── delivery agent modal ─────────────────────────────────────────────────────

function DeliveryAgentModal({ savedAgents, onAssign, onNewAgent, onClose }: {
  savedAgents: DeliveryAgent[];
  onAssign: (agent: DeliveryAgent) => void;
  onNewAgent: (name: string, phone: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'saved' | 'new'>(savedAgents.length > 0 ? 'saved' : 'new');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 90, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 20, width: '100%', maxWidth: 340, boxShadow: '0 8px 40px rgba(0,0,0,0.15)' }}>
        <div style={{ padding: '18px 20px 14px', borderBottom: '1px solid #F3F4F6', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>🧑‍💼</span>
            <span style={{ fontWeight: 700, fontSize: 15, color: '#111827' }}>تعيين مندوب توصيل</span>
          </div>
          <button onClick={onClose} style={{ background: '#F3F4F6', border: 'none', borderRadius: '50%', width: 30, height: 30, cursor: 'pointer', color: '#6B7280', fontSize: 14 }}>✕</button>
        </div>
        <div style={{ display: 'flex', gap: 8, padding: '12px 20px 0' }}>
          {(['saved', 'new'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              style={{ flex: 1, padding: '8px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', background: tab === t ? '#6366F1' : '#F9FAFB', color: tab === t ? '#fff' : '#374151', border: tab === t ? 'none' : '1px solid #E5E7EB' }}>
              {t === 'saved' ? 'المحفوظون' : 'مندوب جديد'}
            </button>
          ))}
        </div>
        <div style={{ padding: '12px 20px', maxHeight: 240, overflowY: 'auto' }}>
          {tab === 'saved' ? (
            savedAgents.length === 0 ? (
              <p style={{ textAlign: 'center', color: '#9CA3AF', fontSize: 13, padding: '20px 0' }}>لا يوجد مندوبون محفوظون</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {savedAgents.map(agent => (
                  <button key={agent.id} onClick={() => onAssign(agent)}
                    style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 12, border: '1px solid #E5E7EB', background: '#fff', cursor: 'pointer', textAlign: 'right', width: '100%' }}>
                    <div style={{ width: 36, height: 36, borderRadius: '50%', background: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>👤</div>
                    <div>
                      <p style={{ margin: 0, fontWeight: 600, fontSize: 14, color: '#111827' }}>{agent.name}</p>
                      <p style={{ margin: 0, fontSize: 12, color: '#9CA3AF' }} dir="ltr">{agent.phone}</p>
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 600, color: '#374151' }}>اسم المندوب</p>
                <input value={name} onChange={e => setName(e.target.value)} placeholder="محمد أحمد"
                  style={{ width: '100%', border: '1px solid #E5E7EB', borderRadius: 10, padding: '10px 12px', fontSize: 14, outline: 'none', boxSizing: 'border-box' }} />
              </div>
              <div>
                <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 600, color: '#374151' }}>رقم الهاتف</p>
                <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="01XXXXXXXXX" dir="ltr"
                  style={{ width: '100%', border: '1px solid #E5E7EB', borderRadius: 10, padding: '10px 12px', fontSize: 14, outline: 'none', boxSizing: 'border-box' }} />
              </div>
            </div>
          )}
        </div>
        {tab === 'new' && (
          <div style={{ padding: '0 20px 20px', display: 'flex', gap: 10 }}>
            <button onClick={onClose} style={{ flex: 1, padding: '12px', borderRadius: 12, border: '1px solid #E5E7EB', background: '#F9FAFB', color: '#374151', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>إلغاء</button>
            <button onClick={() => { if (name.trim() && phone.trim()) onNewAgent(name.trim(), phone.trim()); }}
              style={{ flex: 1, padding: '12px', borderRadius: 12, border: 'none', background: '#6366F1', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>تعيين</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── chat modal ───────────────────────────────────────────────────────────────

function ChatModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText]         = useState('');
  const [sending, setSending]   = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(async () => {
    const { data } = await supabase.from('messages').select('*').eq('order_id', order.id).order('created_at', { ascending: true });
    if (data) setMessages(data as Message[]);
  }, [order.id]);

  useEffect(() => {
    loadMessages();
    const poll = setInterval(loadMessages, 5000);
    return () => clearInterval(poll);
  }, [loadMessages]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  async function send() {
    if (!text.trim() || sending) return;
    setSending(true);
    const msg = text.trim();
    setText('');
    const optimistic: Message = { id: `opt-${Date.now()}`, order_id: order.id, sender_type: 'restaurant', message: msg, created_at: new Date().toISOString() };
    setMessages(prev => [...prev, optimistic]);
    await supabase.from('messages').insert({ order_id: order.id, sender_type: 'restaurant', message: msg });
    await loadMessages();
    setSending(false);
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 90, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div style={{ background: '#fff', borderRadius: '20px 20px 0 0', width: '100%', maxWidth: 520, height: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 -4px 40px rgba(0,0,0,0.15)' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #F3F4F6', display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
          <div style={{ width: 36, height: 36, borderRadius: '50%', background: '#FFF3EE', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}>👤</div>
          <div style={{ flex: 1 }}>
            <p style={{ margin: 0, fontWeight: 600, fontSize: 14, color: '#111827' }}>{order.customer_phone || order.customer_name || 'العميل'}</p>
            <p style={{ margin: 0, fontSize: 12, color: '#9CA3AF' }}>طلب #{order.id.slice(-6).toUpperCase()}</p>
          </div>
          {order.customer_phone && (
            <a href={`tel:${order.customer_phone}`} style={{ width: 34, height: 34, borderRadius: 10, background: '#ECFDF5', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, textDecoration: 'none' }}>📞</a>
          )}
          <button onClick={onClose} style={{ background: '#F3F4F6', border: 'none', borderRadius: '50%', width: 32, height: 32, cursor: 'pointer', color: '#6B7280', fontSize: 14 }}>✕</button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {messages.length === 0 && (
            <div style={{ textAlign: 'center', padding: '40px 0', color: '#9CA3AF' }}>
              <p style={{ fontSize: 32, marginBottom: 8 }}>💬</p>
              <p style={{ fontSize: 13 }}>لا توجد رسائل بعد</p>
            </div>
          )}
          {messages.map(msg => {
            const isRest = msg.sender_type === 'restaurant';
            return (
              <div key={msg.id} style={{ display: 'flex', justifyContent: isRest ? 'flex-end' : 'flex-start' }}>
                <div style={{ maxWidth: '75%', borderRadius: 16, padding: '10px 14px', background: isRest ? '#E8530E' : '#F3F4F6', color: isRest ? '#fff' : '#111827' }}>
                  <p style={{ margin: 0, fontSize: 14 }}>{msg.message}</p>
                  <p style={{ margin: '4px 0 0', fontSize: 10, opacity: 0.7, textAlign: isRest ? 'left' : 'right' }} suppressHydrationWarning>
                    {new Date(msg.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        <div style={{ padding: '12px 16px', borderTop: '1px solid #F3F4F6', display: 'flex', gap: 8, flexShrink: 0 }}>
          <input value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder="اكتب رسالة للعميل..."
            style={{ flex: 1, border: '1px solid #E5E7EB', borderRadius: 12, padding: '10px 14px', fontSize: 14, outline: 'none' }} />
          <button onClick={send} disabled={sending || !text.trim()}
            style={{ width: 42, height: 42, borderRadius: 12, border: 'none', background: '#E8530E', color: '#fff', fontSize: 18, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: sending || !text.trim() ? 0.5 : 1 }}>
            ➤
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── order detail modal ───────────────────────────────────────────────────────

function OrderDetailModal({ order, onClose, onStatus, onPrint, onSetTime, onSetFee, onAssignAgent, onChat, loading }: {
  order: Order;
  onClose: () => void;
  onStatus: (id: string, s: OrderStatus) => void;
  onPrint: () => void;
  onSetTime: () => void;
  onSetFee: () => void;
  onAssignAgent: () => void;
  onChat: () => void;
  loading: boolean;
}) {
  const si   = STATUS_INFO[order.status];
  const next = NEXT_STATUS[order.status];
  const isTerminal = ['picked_up', 'cancelled', 'rejected'].includes(order.status);
  const itemsTotal = order.items.reduce((s, it) => s + it.price * it.quantity, 0);
  const deliveryFee = order.order_type === 'delivery'
    ? (order.delivery_fee != null ? order.delivery_fee : Math.max(0, Number(order.total) - itemsTotal))
    : 0;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 50, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: '20px 20px 0 0', width: '100%', maxWidth: 520, maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 -4px 40px rgba(0,0,0,0.15)' }} onClick={e => e.stopPropagation()}>

        {/* header */}
        <div style={{ padding: '18px 20px 14px', borderBottom: '1px solid #F3F4F6', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexShrink: 0 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: 17, color: '#111827' }}>#{order.id.slice(-6).toUpperCase()}</span>
              <span style={{ color: si.color, background: si.bg, borderRadius: 20, padding: '2px 10px', fontSize: 12, fontWeight: 600 }}>{si.label}</span>
              <span style={{ borderRadius: 20, padding: '2px 10px', fontSize: 12, fontWeight: 600, color: order.order_type === 'delivery' ? '#6366F1' : '#10B981', background: order.order_type === 'delivery' ? '#EEF2FF' : '#ECFDF5' }}>
                {order.order_type === 'delivery' ? '🛵 توصيل' : '🏪 استلام'}
              </span>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: '#9CA3AF' }} suppressHydrationWarning>{new Date(order.created_at).toLocaleString('ar-EG')}</p>
          </div>
          <button onClick={onClose} style={{ background: '#F3F4F6', border: 'none', borderRadius: '50%', width: 32, height: 32, fontSize: 16, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6B7280', flexShrink: 0 }}>✕</button>
        </div>

        {/* scrollable body */}
        <div style={{ overflowY: 'auto', flex: 1, padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>

          {/* customer */}
          <div>
            <p style={{ margin: '0 0 8px', fontSize: 11, fontWeight: 700, color: '#9CA3AF', letterSpacing: 1 }}>معلومات العميل</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {order.customer_name && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                  <span style={{ color: '#E8530E' }}>👤</span>
                  <span style={{ fontWeight: 600, color: '#111827' }}>{order.customer_name}</span>
                </div>
              )}
              {order.customer_phone && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                  <span>📞</span>
                  <a href={`tel:${order.customer_phone}`} style={{ color: '#4B5563', textDecoration: 'none' }} dir="ltr">{order.customer_phone}</a>
                </div>
              )}
              {order.customer_address && (
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, background: '#FFF3EE', borderRadius: 10, padding: '8px 12px' }}>
                  <span style={{ marginTop: 1, flexShrink: 0 }}>📍</span>
                  <span style={{ color: '#374151' }}>{order.customer_address}</span>
                </div>
              )}
            </div>
          </div>

          {/* estimated time */}
          {order.estimated_time ? (
            <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 10, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>⏱️</span>
              <span style={{ fontSize: 14, fontWeight: 600, color: '#92400E' }}>وقت التحضير: {order.estimated_time} دقيقة</span>
            </div>
          ) : !isTerminal ? (
            <button onClick={onSetTime}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 10, border: '1px dashed #FDE68A', background: '#FFFBEB', color: '#D97706', fontSize: 13, fontWeight: 600, cursor: 'pointer', width: '100%' }}>
              ⏱️ تحديد وقت التحضير
            </button>
          ) : null}

          {/* delivery agent */}
          {order.delivery_agent_name ? (
            <div style={{ background: '#EEF2FF', border: '1px solid #C7D2FE', borderRadius: 10, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>🧑‍💼</span>
              <div>
                <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#3730A3' }}>{order.delivery_agent_name}</p>
                {order.delivery_agent_phone && <p style={{ margin: 0, fontSize: 12, color: '#6366F1' }} dir="ltr">{order.delivery_agent_phone}</p>}
              </div>
            </div>
          ) : order.order_type === 'delivery' && order.status === 'ready' ? (
            <button onClick={onAssignAgent}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 10, border: '1px dashed #C7D2FE', background: '#EEF2FF', color: '#6366F1', fontSize: 13, fontWeight: 600, cursor: 'pointer', width: '100%' }}>
              🧑‍💼 تعيين مندوب توصيل
            </button>
          ) : null}

          {/* delivery fee (editable for received delivery orders) */}
          {order.order_type === 'delivery' && order.status === 'received' && (
            <button onClick={onSetFee}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 10, border: '1px dashed #C7D2FE', background: '#EEF2FF', color: '#6366F1', fontSize: 13, fontWeight: 600, cursor: 'pointer', width: '100%' }}>
              🛵 {deliveryFee > 0 ? `تعديل رسوم التوصيل (${deliveryFee.toFixed(0)} ج.م)` : 'تحديد رسوم التوصيل'}
            </button>
          )}

          {/* items */}
          <div>
            <p style={{ margin: '0 0 8px', fontSize: 11, fontWeight: 700, color: '#9CA3AF', letterSpacing: 1 }}>الأصناف ({order.items.length})</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {order.items.map((item, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <span style={{ background: '#E8530E', color: '#fff', borderRadius: 8, padding: '2px 8px', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{item.quantity}×</span>
                  <div style={{ flex: 1 }}>
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#111827' }}>{item.name_ar || item.name}</p>
                    {item.notes && <p style={{ margin: '2px 0 0', fontSize: 12, color: '#9CA3AF' }}>{item.notes}</p>}
                  </div>
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#374151', flexShrink: 0 }}>{(item.price * item.quantity).toFixed(0)} ج.م</span>
                </div>
              ))}
            </div>
          </div>

          {/* notes */}
          {order.notes && (
            <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 10, padding: '10px 14px' }}>
              <p style={{ margin: '0 0 4px', fontSize: 11, fontWeight: 700, color: '#92400E' }}>ملاحظات العميل</p>
              <p style={{ margin: 0, fontSize: 13, color: '#78350F' }}>{order.notes}</p>
            </div>
          )}

          {/* totals */}
          <div style={{ borderTop: '1px solid #F3F4F6', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#6B7280' }}>
              <span>المجموع الفرعي</span><span>{itemsTotal.toFixed(0)} ج.م</span>
            </div>
            {deliveryFee > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#6B7280' }}>
                <span>رسوم التوصيل</span><span>{deliveryFee.toFixed(0)} ج.م</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: '#E8530E', borderTop: '1px solid #F3F4F6', paddingTop: 8, marginTop: 4 }}>
              <span>الإجمالي</span><span>{order.total} ج.م</span>
            </div>
          </div>
        </div>

        {/* footer */}
        <div style={{ padding: '12px 16px 20px', borderTop: '1px solid #F3F4F6', display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
          {!isTerminal && next && (
            <button onClick={() => { onStatus(order.id, next.to); onClose(); }} disabled={loading}
              style={{ padding: '13px', borderRadius: 12, border: 'none', background: next.color, color: '#fff', fontSize: 14, fontWeight: 700, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1 }}>
              {loading ? '...' : next.label}
            </button>
          )}
          {!isTerminal && order.status === 'received' && (
            <button onClick={() => { onStatus(order.id, 'rejected'); onClose(); }} disabled={loading}
              style={{ padding: '11px', borderRadius: 12, border: '1px solid #FECACA', background: '#FEF2F2', color: '#EF4444', fontSize: 14, fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1 }}>
              رفض الطلب
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={onChat}
              style={{ flex: 1, padding: '11px', borderRadius: 12, border: '1px solid #DBEAFE', background: '#EFF6FF', color: '#3B82F6', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              💬 محادثة
            </button>
            <button onClick={onPrint}
              style={{ flex: 1, padding: '11px', borderRadius: 12, border: '1px solid #E5E7EB', background: '#F9FAFB', color: '#374151', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              🖨️ فاتورة
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── order card ──────────────────────────────────────────────────────────────

function OrderCard({ order, onStatus, onRejectRequest, onOpen, loading }: {
  order: Order;
  onStatus: (id: string, s: OrderStatus) => void;
  onRejectRequest: (id: string) => void;
  onOpen: () => void;
  loading: boolean;
}) {
  const next = NEXT_STATUS[order.status];
  const si   = STATUS_INFO[order.status];

  return (
    <div style={{ background: '#fff', borderRadius: 16, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', border: '1px solid #F3F4F6' }}>
      <div onClick={onOpen} style={{ padding: '14px 16px 12px', display: 'flex', flexDirection: 'column', gap: 10, cursor: 'pointer' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: '#6B7280', fontSize: 12, fontFamily: 'monospace', fontWeight: 600 }}>#{order.id.slice(-6).toUpperCase()}</span>
            <span style={{ borderRadius: 20, padding: '2px 8px', fontSize: 11, fontWeight: 600, color: order.order_type === 'delivery' ? '#6366F1' : '#10B981', background: order.order_type === 'delivery' ? '#EEF2FF' : '#ECFDF5' }}>
              {order.order_type === 'delivery' ? '🛵' : '🏪'}
            </span>
          </div>
          <span style={{ color: si.color, background: si.bg, borderRadius: 20, padding: '3px 10px', fontSize: 12, fontWeight: 600 }}>{si.label}</span>
        </div>

        <div>
          <p style={{ color: '#111827', fontWeight: 600, margin: '0 0 3px', fontSize: 14 }}>{order.customer_name || 'عميل'}</p>
          {order.customer_phone && <p style={{ color: '#9CA3AF', fontSize: 12, margin: 0 }} dir="ltr">{order.customer_phone}</p>}
          {order.customer_address && <p style={{ color: '#9CA3AF', fontSize: 12, margin: '3px 0 0' }}>📍 {order.customer_address}</p>}
        </div>

        <div style={{ borderTop: '1px solid #F3F4F6', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 3 }}>
          {order.items.slice(0, 3).map((item, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', color: '#4B5563', fontSize: 13 }}>
              <span>{item.quantity}× {item.name_ar || item.name}</span>
              <span style={{ fontWeight: 600 }}>{(item.price * item.quantity).toFixed(0)} ج.م</span>
            </div>
          ))}
          {order.items.length > 3 && <p style={{ color: '#9CA3AF', fontSize: 12, margin: '2px 0 0' }}>+{order.items.length - 3} أصناف أخرى</p>}
          {order.notes && <p style={{ color: '#D97706', fontSize: 12, margin: '4px 0 0', background: '#FFFBEB', borderRadius: 6, padding: '4px 8px' }}>📝 {order.notes}</p>}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ color: '#9CA3AF', fontSize: 12 }} suppressHydrationWarning>{new Date(order.created_at).toLocaleTimeString('ar-EG')}</span>
            {order.estimated_time && <span style={{ background: '#FFFBEB', color: '#D97706', borderRadius: 8, padding: '2px 7px', fontSize: 11, fontWeight: 600 }}>⏱️ {order.estimated_time} د</span>}
            {order.delivery_agent_name && <span style={{ background: '#EEF2FF', color: '#6366F1', borderRadius: 8, padding: '2px 7px', fontSize: 11, fontWeight: 600 }}>🧑‍💼 {order.delivery_agent_name}</span>}
          </div>
          <span style={{ color: '#E8530E', fontWeight: 700, fontSize: 15 }}>{order.total} ج.م</span>
        </div>
      </div>

      {order.status === 'received' && <CountdownBanner createdAt={order.created_at} />}

      {next && (
        <div style={{ padding: '0 12px 12px', display: 'flex', gap: 8 }}>
          <button onClick={e => { e.stopPropagation(); onStatus(order.id, next.to); }} disabled={loading}
            style={{ flex: 1, padding: '9px', background: next.color, color: '#fff', border: 'none', borderRadius: 10, fontWeight: 600, fontSize: 13, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1 }}>
            {loading ? '...' : next.label}
          </button>
          {order.status === 'received' && (
            <button onClick={e => { e.stopPropagation(); onRejectRequest(order.id); }} disabled={loading}
              style={{ padding: '9px 14px', background: '#FEF2F2', color: '#EF4444', border: '1px solid #FECACA', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1 }}>
              رفض
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── debug log ───────────────────────────────────────────────────────────────

function DebugLog({ events, onHide }: { events: string[]; onHide: () => void }) {
  return (
    <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#020617', borderTop: '2px solid #1e3a5f', padding: '8px 16px', height: 150, overflowY: 'auto', fontFamily: 'monospace', fontSize: 12, zIndex: 40 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
        <p style={{ color: '#1e40af', margin: 0, fontWeight: 600 }}>🔍 Debug Log</p>
        <button onClick={onHide} style={{ background: 'transparent', border: 'none', color: '#4b5563', cursor: 'pointer', fontSize: 12 }}>إخفاء</button>
      </div>
      {events.length === 0 && <p style={{ color: '#374151' }}>في انتظار الأحداث...</p>}
      {[...events].reverse().map((e, i) => (
        <p key={i} style={{ margin: '1px 0', color: e.includes('🆕') ? '#10b981' : e.includes('❌') || e.includes('CLOSED') || e.includes('ERROR') ? '#ef4444' : e.includes('✓') ? '#22c55e' : e.includes('📨') ? '#a78bfa' : '#64748b' }}>{e}</p>
      ))}
    </div>
  );
}

// ─── main ────────────────────────────────────────────────────────────────────

export default function Dashboard() {
  const [restaurantId, setRestaurantId]     = useState<string | null>(null);
  const [restaurantName, setRestaurantName] = useState('');
  const [orders, setOrders]                 = useState<Order[]>([]);
  const [chanStatus, setChanStatus]         = useState('connecting');
  const [events, setEvents]                 = useState<string[]>([]);
  const [filter, setFilter]                 = useState<Filter>('received');
  const [sortDesc, setSortDesc]             = useState(true);
  const [actionInFlight, setActionInFlight] = useState<Set<string>>(new Set());
  const [selectedOrder, setSelectedOrder]   = useState<Order | null>(null);
  const [rejectId, setRejectId]             = useState<string | null>(null);
  const [etOrderId, setEtOrderId]           = useState<string | null>(null);
  const [feeOrder, setFeeOrder]             = useState<Order | null>(null);
  const [agentOrder, setAgentOrder]         = useState<Order | null>(null);
  const [chatOrder, setChatOrder]           = useState<Order | null>(null);
  const [savedAgents, setSavedAgents]       = useState<DeliveryAgent[]>([]);
  const [showDebug, setShowDebug]           = useState(false);
  const knownIds  = useRef<Set<string>>(new Set());
  const ordersRef = useRef<Order[]>([]);
  useEffect(() => { ordersRef.current = orders; }, [orders]);

  useEffect(() => {
    if (!selectedOrder) return;
    const updated = ordersRef.current.find(o => o.id === selectedOrder.id);
    if (updated) setSelectedOrder(updated);
  }, [orders]); // eslint-disable-line react-hooks/exhaustive-deps

  function log(msg: string) {
    const t = new Date().toLocaleTimeString('ar-EG');
    setEvents(prev => [...prev.slice(-50), `[${t}] ${msg}`]);
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const { data: owner } = await supabase
        .from('restaurant_owners').select('restaurant_id').eq('id', data.session.user.id).single();
      if (owner?.restaurant_id) setRestaurantId(owner.restaurant_id);
    });
  }, []);

  useEffect(() => {
    if (!restaurantId) return;
    supabase.from('restaurants').select('name_ar, name').eq('id', restaurantId).single()
      .then(({ data }) => { if (data) setRestaurantName(data.name_ar || data.name || ''); });
    supabase.from('delivery_agents').select('*').eq('restaurant_id', restaurantId)
      .then(({ data }) => { if (data) setSavedAgents(data as DeliveryAgent[]); });
  }, [restaurantId]);

  // *** fetch helper — direct supabase, NO HTTP API, NO refetch() ***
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

  // *** initial fetch + polling every 5s + realtime ***
  useEffect(() => {
    if (!restaurantId) return;
    log('جاري تحميل الطلبات...');
    supabase.from('orders').select('*')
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
    log('✓ بدأ polling كل 5 ثواني...');
    const poll = setInterval(() => fetchOrders('poll-5s'), 5_000);
    log('جاري الاتصال بـ Supabase Realtime...');
    const ch = supabase
      .channel(`orders-dash-${restaurantId}-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurantId}` }, payload => {
        log(`📨 حدث realtime وصل: ${payload.eventType}`);
        // *** CRITICAL: update state directly from payload — NEVER call fetchOrders/refetch here ***
        if (payload.eventType === 'INSERT') {
          const order = payload.new as Order;
          if (!knownIds.current.has(order.id)) {
            knownIds.current.add(order.id);
            setOrders(prev => [order, ...prev]);
            playBeep();
            log(`🆕 طلب جديد! #${order.id.slice(-6).toUpperCase()}`);
          }
        } else if (payload.eventType === 'UPDATE') {
          setOrders(prev => prev.map(o => o.id === (payload.new as Order).id ? payload.new as Order : o));
          log(`↻ طلب اتحدث #${(payload.new as Order).id.slice(-6).toUpperCase()} → ${(payload.new as Order).status}`);
        }
      })
      .subscribe(s => { log(`channel status: ${s}`); setChanStatus(s); });
    return () => { clearInterval(poll); supabase.removeChannel(ch); };
  }, [restaurantId, fetchOrders]);

  // ─── optimistic mutation helper ───────────────────────────────────────────
  async function mutate(id: string, patch: Partial<Order>, exec: () => Promise<void>) {
    const snapshot = ordersRef.current.find(o => o.id === id);
    if (!snapshot) return;
    setOrders(prev => prev.map(o => o.id === id ? { ...o, ...patch } : o));
    setActionInFlight(prev => new Set(prev).add(id));
    try {
      await exec();
    } catch {
      setOrders(prev => prev.map(o => o.id === id ? snapshot : o));
      log(`❌ فشل التحديث — تم الرجوع`);
    } finally {
      setActionInFlight(prev => { const s = new Set(prev); s.delete(id); return s; });
    }
  }

  async function handleStatus(id: string, newStatus: OrderStatus) {
    if (actionInFlight.has(id)) return;
    const snapshot = ordersRef.current.find(o => o.id === id);
    if (!snapshot) return;
    if (newStatus === 'preparing' && !snapshot.estimated_time) { setEtOrderId(id); return; }
    log(`تغيير طلب ${id.slice(-6)} → ${newStatus}`);
    mutate(id, { status: newStatus }, async () => {
      const { error } = await supabase.from('orders').update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
    });
  }

  async function confirmTime(time: string) {
    const id = etOrderId;
    setEtOrderId(null);
    if (!id) return;
    log(`⏱️ وقت التحضير: ${time} دقيقة`);
    mutate(id, { estimated_time: time, status: 'preparing' }, async () => {
      const { error } = await supabase.from('orders').update({ estimated_time: time, status: 'preparing', updated_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
    });
  }

  async function handleSaveFee(fee: number) {
    if (!feeOrder) return;
    const order = feeOrder;
    setFeeOrder(null);
    const itemsTotal = order.items.reduce((s, it) => s + it.price * it.quantity, 0);
    const newTotal = Math.max(0, itemsTotal + fee);
    log(`🛵 رسوم التوصيل: ${fee} ج.م`);
    mutate(order.id, { delivery_fee: fee, total: newTotal }, async () => {
      const { error } = await supabase.from('orders').update({ delivery_fee: fee, total: newTotal, updated_at: new Date().toISOString() }).eq('id', order.id);
      if (error) throw error;
    });
  }

  async function handleAssignAgent(agent: DeliveryAgent) {
    if (!agentOrder) return;
    const order = agentOrder;
    setAgentOrder(null);
    log(`🧑‍💼 تعيين مندوب: ${agent.name}`);
    mutate(order.id, { delivery_agent_name: agent.name, delivery_agent_phone: agent.phone }, async () => {
      const { error } = await supabase.from('orders').update({ delivery_agent_name: agent.name, delivery_agent_phone: agent.phone, updated_at: new Date().toISOString() }).eq('id', order.id);
      if (error) throw error;
    });
  }

  async function handleNewAgent(name: string, phone: string) {
    if (!agentOrder || !restaurantId) return;
    const order = agentOrder;
    setAgentOrder(null);
    log(`🧑‍💼 مندوب جديد: ${name}`);
    mutate(order.id, { delivery_agent_name: name, delivery_agent_phone: phone }, async () => {
      const { error } = await supabase.from('orders').update({ delivery_agent_name: name, delivery_agent_phone: phone, updated_at: new Date().toISOString() }).eq('id', order.id);
      if (error) throw error;
      const alreadySaved = savedAgents.some(a => a.phone === phone);
      if (!alreadySaved) {
        const { data } = await supabase.from('delivery_agents').insert({ restaurant_id: restaurantId, name, phone }).select().single();
        if (data) setSavedAgents(prev => [data as DeliveryAgent, ...prev]);
      }
    });
  }

  function handleRejectRequest(id: string) {
    if (actionInFlight.has(id)) return;
    setRejectId(id);
  }

  function confirmReject() {
    if (!rejectId) return;
    const id = rejectId;
    setRejectId(null);
    setSelectedOrder(null);
    handleStatus(id, 'rejected');
  }

  if (!restaurantId) return <Login onLogin={setRestaurantId} />;

  const counts: Record<string, number> = {
    received:  orders.filter(o => o.status === 'received').length,
    preparing: orders.filter(o => o.status === 'preparing').length,
    ready:     orders.filter(o => o.status === 'ready').length,
    picked_up: orders.filter(o => o.status === 'picked_up').length,
    cancelled: orders.filter(o => o.status === 'cancelled' || o.status === 'rejected').length,
  };

  const filtered = orders
    .filter(o => filter === 'cancelled' ? (o.status === 'cancelled' || o.status === 'rejected') : o.status === filter)
    .sort((a, b) => {
      const diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return sortDesc ? -diff : diff;
    });

  const statusColor = chanStatus === 'SUBSCRIBED' ? '#10B981' : chanStatus === 'CLOSED' || chanStatus === 'CHANNEL_ERROR' ? '#EF4444' : '#F59E0B';

  return (
    <div style={{ minHeight: '100vh', background: '#F9FAFB', fontFamily: 'system-ui, sans-serif', direction: 'rtl' }}>

      {/* topbar */}
      <div style={{ background: '#fff', borderBottom: '1px solid #E5E7EB', padding: '10px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, zIndex: 30 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/logo.png" onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} style={{ width: 36, height: 36, objectFit: 'contain', borderRadius: 8 }} />
          <div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 15, color: '#111827' }}>{restaurantName || 'لوحة التحكم'}</p>
            <p style={{ margin: 0, fontSize: 11, color: '#9CA3AF' }}>إدارة الطلبات</p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button onClick={() => setShowDebug(v => !v)}
            style={{ background: 'transparent', border: '1px solid #E5E7EB', color: '#9CA3AF', padding: '4px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 11 }}>
            {showDebug ? 'إخفاء Log' : 'Log'}
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: 20, padding: '4px 10px' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: statusColor, display: 'inline-block' }} />
            <span style={{ color: statusColor, fontSize: 11, fontWeight: 600 }}>{chanStatus}</span>
          </div>
          <button onClick={async () => { await supabase.auth.signOut(); setRestaurantId(null); setOrders([]); }}
            style={{ background: 'transparent', border: '1px solid #E5E7EB', color: '#6B7280', padding: '5px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12, fontWeight: 500 }}>
            خروج
          </button>
        </div>
      </div>

      {/* content */}
      <div style={{ padding: '20px 20px', paddingBottom: showDebug ? 170 : 40 }}>

        {/* header row */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: '#111827' }}>الطلبات</h1>
            <p style={{ margin: 0, fontSize: 12, color: '#9CA3AF' }}>يتحدث تلقائياً</p>
          </div>
          <button onClick={() => setSortDesc(v => !v)}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 10, border: '1px solid #E5E7EB', background: '#fff', color: '#374151', fontSize: 12, fontWeight: 500, cursor: 'pointer' }}>
            ↕ {sortDesc ? 'الأحدث أولاً' : 'الأقدم أولاً'}
          </button>
        </div>

        {/* filter tabs */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
          {FILTERS.map(f => {
            const active = filter === f.key;
            const count  = counts[f.key] || 0;
            return (
              <button key={f.key} onClick={() => setFilter(f.key)}
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 12, fontSize: 13, fontWeight: 500, cursor: 'pointer', background: active ? '#E8530E' : '#fff', color: active ? '#fff' : '#57534E', border: active ? 'none' : '1px solid #E5E7EB' }}>
                {f.label}
                {count > 0 && (
                  <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 20, fontWeight: 700, background: active ? 'rgba(255,255,255,0.25)' : '#E8530E', color: '#fff' }}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* grid */}
        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '60px 0', color: '#9CA3AF' }}>
            <div style={{ fontSize: 48, marginBottom: 12 }}>📭</div>
            <p style={{ fontWeight: 500 }}>لا توجد طلبات في هذا القسم</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 16 }}>
            {filtered.map(o => (
              <OrderCard key={o.id} order={o} onStatus={handleStatus} onRejectRequest={handleRejectRequest} onOpen={() => setSelectedOrder(o)} loading={actionInFlight.has(o.id)} />
            ))}
          </div>
        )}
      </div>

      {/* modals */}
      {selectedOrder && (
        <OrderDetailModal
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          onStatus={(id, s) => { if (s === 'rejected') handleRejectRequest(id); else handleStatus(id, s); }}
          onPrint={() => printInvoice(selectedOrder, restaurantName)}
          onSetTime={() => setEtOrderId(selectedOrder.id)}
          onSetFee={() => setFeeOrder(selectedOrder)}
          onAssignAgent={() => setAgentOrder(selectedOrder)}
          onChat={() => { setSelectedOrder(null); setChatOrder(selectedOrder); }}
          loading={actionInFlight.has(selectedOrder.id)}
        />
      )}
      {rejectId && <RejectConfirm onConfirm={confirmReject} onCancel={() => setRejectId(null)} />}
      {etOrderId && <EstimatedTimeModal onSave={confirmTime} onClose={() => setEtOrderId(null)} />}
      {feeOrder && <DeliveryFeeModal defaultFee={feeOrder.delivery_fee ?? 0} onSave={handleSaveFee} onClose={() => setFeeOrder(null)} />}
      {agentOrder && <DeliveryAgentModal savedAgents={savedAgents} onAssign={handleAssignAgent} onNewAgent={handleNewAgent} onClose={() => setAgentOrder(null)} />}
      {chatOrder && <ChatModal order={chatOrder} onClose={() => setChatOrder(null)} />}
      {showDebug && <DebugLog events={events} onHide={() => setShowDebug(false)} />}
    </div>
  );
}
