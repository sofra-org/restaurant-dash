export type OrderStatus = 'received' | 'preparing' | 'ready' | 'picked_up' | 'cancelled' | 'rejected';

export interface OrderItem {
  name: string;
  name_ar?: string;
  price: number;
  quantity: number;
  notes?: string;
}

export interface Order {
  id: string;
  restaurant_id: string;
  customer_name?: string;
  customer_phone?: string;
  customer_address?: string;
  items: OrderItem[];
  total: number;
  status: OrderStatus;
  order_type: 'delivery' | 'pickup';
  notes?: string;
  delivery_fee?: number | null;
  estimated_time?: string | null;
  created_at: string;
}
