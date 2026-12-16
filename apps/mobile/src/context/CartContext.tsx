import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { ACTIVE_TENANT } from '@/config/tenant';
import { useAuth } from '@/context/AuthContext';
import type { SupportedCurrency } from '@/api/public';
import { changeQuantity, convertItems, currencyFactor, makeItemKey, type AddItemInput, type CartItem } from '@/lib/cart';

export type { CartItem } from '@/lib/cart';

type StoredCart = {
  currency: SupportedCurrency;
  items: CartItem[];
};

const STORAGE_KEY = 'einfak_donation_cart_v1';

/** Ortak uygulamada her kurumun sepeti ayrıdır; kuruma özel uygulama eski dosyasını kullanır. */
const cartKey = (org: string) => (org ? `${STORAGE_KEY}_${org.replace(/[^a-z0-9_-]/gi, '')}` : STORAGE_KEY);

async function readCart(KEY: string): Promise<StoredCart | null> {
  try {
    if (Platform.OS === 'web') {
      const raw = globalThis.localStorage?.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    }
    const file = new File(Paths.document, `${KEY}.json`);
    if (!file.exists) return null;
    const raw = await file.text();
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function writeCart(KEY: string, data: StoredCart): Promise<void> {
  try {
    const serialized = JSON.stringify(data);
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(KEY, serialized);
      return;
    }
    const file = new File(Paths.document, `${KEY}.json`);
    file.write(serialized);
  } catch {}
}

type CartContextValue = {
  items: CartItem[];
  currency: SupportedCurrency;
  totalCents: number;
  totalCount: number;
  /** Başarıda null, değiştirilemezse kullanıcıya gösterilecek mesaj döner. */
  setCurrency: (next: SupportedCurrency, ratesTry?: Record<string, number>) => string | null;
  addItem: (item: AddItemInput) => void;
  updateQuantity: (key: string, delta: number) => void;
  removeItem: (key: string) => void;
  /** Kalemin adını/notunu değiştirir (anahtarı aynı kalır). */
  updateItem: (key: string, patch: Partial<Omit<CartItem, 'key'>>) => void;
  clearCart: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [currency, setCurrencyState] = useState<SupportedCurrency>('TRY');
  const { mode, site } = useAuth();
  const key = cartKey(ACTIVE_TENANT || mode !== 'donor' ? '' : site?.slug || '');
  // Hangi kurumun sepeti yüklü; yüklenmemiş sepetin üzerine yazılmaz.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoadedKey(null);
    readCart(key).then((saved) => {
      if (!alive) return;
      setItems(saved && Array.isArray(saved.items) ? saved.items : []);
      const cur = saved?.currency;
      setCurrencyState(cur === 'USD' || cur === 'EUR' ? cur : 'TRY');
      setLoadedKey(key);
    });
    return () => { alive = false; };
  }, [key]);

  useEffect(() => {
    if (loadedKey !== key) return;
    writeCart(key, { currency, items });
  }, [currency, items, loadedKey, key]);

  const setCurrency = useCallback(
    (next: SupportedCurrency, ratesTry?: Record<string, number>): string | null => {
      if (next === currency) return null;
      if (items.length === 0) {
        setCurrencyState(next);
        return null;
      }
      // Kampanyanın sabit fiyatı (ör. kurban hissesi) kurla çevrilirse backend tutarı reddeder.
      if (items.some((item) => item.locked)) {
        return 'Sepette sabit fiyatlı bağış var; para birimini değiştirmek için önce onu sepetten çıkarın.';
      }
      const factor = currencyFactor(currency, next, ratesTry);
      // Kur verisi olmadan sepetteki tutarı başka para birimine çevirmek 35x–40x yanlış tutar üretir.
      if (!factor) return 'Kur bilgisi yüklenemediği için para birimi değiştirilemedi. Tekrar deneyin.';
      setItems((prev) => convertItems(prev, factor));
      setCurrencyState(next);
      return null;
    },
    [currency, items],
  );

  const addItem = useCallback((input: AddItemInput) => {
    const key = makeItemKey(input);
    setItems((prev) => {
      const idx = prev.findIndex((x) => x.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: Math.min(input.max_quantity || 100, next[idx].quantity + Math.max(1, input.quantity)) };
        return next;
      }
      return [...prev, { ...input, key, quantity: Math.max(1, Math.min(100, input.quantity)) }];
    });
  }, []);

  const updateQuantity = useCallback((key: string, delta: number) => {
    setItems((prev) => changeQuantity(prev, key, delta));
  }, []);

  const removeItem = useCallback((key: string) => {
    setItems((prev) => prev.filter((item) => item.key !== key));
  }, []);

  const updateItem = useCallback((key: string, patch: Partial<Omit<CartItem, 'key'>>) => {
    setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const totalCents = useMemo(
    () => items.reduce((sum, item) => sum + item.unit_amount_cents * item.quantity, 0),
    [items],
  );

  const totalCount = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      currency,
      totalCents,
      totalCount,
      setCurrency,
      addItem,
      updateQuantity,
      removeItem,
      updateItem,
      clearCart,
    }),
    [items, currency, totalCents, totalCount, setCurrency, addItem, updateQuantity, removeItem, updateItem, clearCart],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart, CartProvider içinde kullanılmalı');
  return ctx;
}
