import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { initTracking } from '../lib/tracking';

const CmsContext = createContext(null);

export const DEFAULT_SITE_SETTINGS = {
  store_name: 'ম্যাংগো গার্ডেন',
  tagline: 'খাঁটি খেজুরের গুড় · ফ্রি হোম ডেলিভারি',
  logo_url: '/img/file_00000000bb8c8208935485c59b7b5c83.png',
  favicon_url: '/img/file_00000000bb8c8208935485c59b7b5c83.png',
  phone_1: '01318-007554',
  phone_2: '',
  whatsapp_number: '8801318007554',
  facebook_page: 'https://www.facebook.com/mangogardenbd1',
  email: 'info@mangogardenbd.com',
  address: 'ঢাকা ও সারা বাংলাদেশ',
  announcement_text: '🌴 ৫ ধরনের খাঁটি খেজুরের গুড় মাত্র ৯৯০৳ (ফ্রি ডেলিভারি) · সারা বাংলাদেশে ক্যাশ অন ডেলিভারি!',
  announcement_enabled: true,
  currency_symbol: '৳',
  free_shipping_text: 'কম্বো অফারে সারা দেশে ফ্রি ডেলিভারি',
  cod_enabled: true,
  cod_notice: 'অর্ডার করার পূর্বে অনুগ্রহ করে নিশ্চিত হয়ে অর্ডার করুন। অযথা অর্ডার করে কুরিয়ার চার্জ অপচয় করা থেকে বিরত থাকুন।',
  timer_enabled: true,
  timer_duration_hours: 2,
  pixel_enabled: true,
  tiktok_pixel_id: '',
  fb_pixel_id: '',
  gtm_id: 'GTM-MKND7838'
};

export const DEFAULT_THEME_SETTINGS = {
  primary_color: '#0a8d49',
  secondary_color: '#055e31',
  accent_color: '#f59e0b',
  bg_color: '#f8fafc',
  text_color: '#111827',
  heading_font: 'Noto Serif Bengali',
  body_font: 'Anek Bangla',
  border_radius: '12px',
  button_style: 'rounded'
};

export const DEFAULT_HOMEPAGE_SECTIONS = [
  { id: 'hero', title: 'হিরো সেকশন', sort_order: 1, is_enabled: true },
  { id: 'trust_strip', title: 'ট্রাস্ট ফিচার স্ট্রিপ', sort_order: 2, is_enabled: true },
  { id: 'symptoms', title: 'উপসর্গসমূহ (লক্ষণ)', sort_order: 3, is_enabled: true },
  { id: 'benefits', title: 'উপকারিতাসমূহ', sort_order: 4, is_enabled: true },
  { id: 'before_after', title: 'বিফোর-আফটার কম্প্যারিজন স্লাইডার', sort_order: 5, is_enabled: true },
  { id: 'packages', title: 'প্যাকেজ ও অফার মূল্য', sort_order: 6, is_enabled: false },
  { id: 'reviews', title: 'গ্রাহকদের রিভিউ', sort_order: 7, is_enabled: false },
  { id: 'order_form', title: 'অর্ডার ফর্ম', sort_order: 8, is_enabled: true },
  { id: 'lab_report', title: 'ল্যাব টেস্ট রিপোর্ট', sort_order: 9, is_enabled: true },
  { id: 'info', title: 'সেবনের নিয়ম ও তথ্য', sort_order: 10, is_enabled: true }
];

const SITE_SETTINGS_CACHE_KEY = 'mg_site_settings_cache_v1';
const SITE_SETTINGS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export function CmsProvider({ children, isAdminView = false }) {
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);
  const [themeSettings, setThemeSettings] = useState(DEFAULT_THEME_SETTINGS);
  const [homepageSections, setHomepageSections] = useState(DEFAULT_HOMEPAGE_SECTIONS);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [incompleteOrders, setIncompleteOrders] = useState([]);
  const [testimonials, setTestimonials] = useState([]);
  const [faqs, setFaqs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = useCallback((msg, type = 'success') => {
    setToastMessage({ msg, type, id: Date.now() });
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  }, []);

  // Synchronize CSS variables with theme settings
  const applyThemeToDom = useCallback((theme) => {
    if (!theme) return;
    const root = document.documentElement;
    if (theme.primary_color) {
      root.style.setProperty('--g', theme.primary_color);
      root.style.setProperty('--grad', `linear-gradient(135deg, ${theme.primary_color} 0%, ${theme.secondary_color || '#055e31'} 100%)`);
    }
    if (theme.secondary_color) root.style.setProperty('--gd', theme.secondary_color);
    if (theme.accent_color) root.style.setProperty('--gy', theme.accent_color);
    if (theme.bg_color) root.style.setProperty('--bg-page', theme.bg_color);
    if (theme.text_color) root.style.setProperty('--ink', theme.text_color);
    if (theme.border_radius) root.style.setProperty('--radius-md', theme.border_radius);
    if (theme.heading_font) root.style.setProperty('--heading-font', `"${theme.heading_font}", serif`);
    if (theme.body_font) root.style.setProperty('--body-font', `"${theme.body_font}", sans-serif`);
  }, []);

  // Fetch lightweight public site settings only (used on storefront — ~1KB, cached 5 mins to prevent Egress exhaustion)
  const fetchPublicSettings = useCallback(async ({ force = false } = {}) => {
    try {
      if (!force && typeof sessionStorage !== 'undefined') {
        const cachedRaw = sessionStorage.getItem(SITE_SETTINGS_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached?.data && Date.now() - Number(cached.ts || 0) < SITE_SETTINGS_CACHE_TTL_MS) {
            setSiteSettings(cached.data);
            if (cached.data.store_name) document.title = cached.data.store_name;
            setLoading(false);
            return;
          }
        }
      }

      const { data: sData } = await supabase
        .from('site_settings')
        .select('data')
        .eq('id', 'general')
        .maybeSingle();

      if (sData?.data) {
        const mergedSettings = { ...DEFAULT_SITE_SETTINGS, ...sData.data };
        if (!mergedSettings.phone_1 || /000000/.test(mergedSettings.phone_1)) {
          mergedSettings.phone_1 = DEFAULT_SITE_SETTINGS.phone_1;
        }
        if (!mergedSettings.whatsapp_number || /000000/.test(mergedSettings.whatsapp_number)) {
          mergedSettings.whatsapp_number = DEFAULT_SITE_SETTINGS.whatsapp_number;
        }
        if (!mergedSettings.gtm_id) {
          mergedSettings.gtm_id = DEFAULT_SITE_SETTINGS.gtm_id;
        }
        setSiteSettings(mergedSettings);
        if (mergedSettings.store_name) document.title = mergedSettings.store_name;
        try {
          sessionStorage.setItem(
            SITE_SETTINGS_CACHE_KEY,
            JSON.stringify({ ts: Date.now(), data: mergedSettings })
          );
        } catch {
          // ignore storage quota errors
        }
      }
    } catch (err) {
      console.error('Error fetching public site settings:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch full CMS & Orders data from Supabase (ADMIN PANEL ONLY — never runs for public storefront visitors)
  const fetchData = useCallback(async () => {
    if (!isAdminView) {
      await fetchPublicSettings({ force: true });
      return;
    }

    try {
      setLoading(true);

      // 1. Site Settings (fresh, bypass cache in admin)
      await fetchPublicSettings({ force: true });

      // 2. Theme Settings
      const { data: tData } = await supabase.from('theme_settings').select('*').eq('id', 'theme').maybeSingle();
      if (tData?.data) {
        setThemeSettings(tData.data);
        applyThemeToDom(tData.data);
      } else {
        applyThemeToDom(DEFAULT_THEME_SETTINGS);
      }

      // 3. Homepage Sections
      const { data: secData } = await supabase
        .from('homepage_sections')
        .select('*')
        .order('sort_order', { ascending: true });
      if (secData && secData.length > 0) {
        setHomepageSections(secData);
      }

      // 4. Products
      const { data: pData } = await supabase
        .from('products')
        .select('*')
        .order('sort_order', { ascending: true });
      if (pData) setProducts(pData);

      // 5. Categories
      const { data: cData } = await supabase
        .from('categories')
        .select('*')
        .order('sort_order', { ascending: true });
      if (cData) setCategories(cData);

      // Helper to fetch ALL rows beyond Supabase PostgREST's 1,000-row default cap
      const fetchAllRows = async (table, orderBy = 'created_at') => {
        const PAGE_SIZE = 1000;
        let allRows = [];
        let from = 0;
        while (true) {
          const { data, error } = await supabase
            .from(table)
            .select('*')
            .order(orderBy, { ascending: false })
            .range(from, from + PAGE_SIZE - 1);
          if (error) {
            if (from === 0) return { data: null, error };
            break;
          }
          if (!data || data.length === 0) break;
          allRows = allRows.concat(data);
          if (data.length < PAGE_SIZE) break;
          from += PAGE_SIZE;
        }
        return { data: allRows, error: null };
      };

      // 6. Orders (paginated to load ALL orders beyond 1,000 — Admin Only)
      const { data: oData } = await fetchAllRows('orders', 'created_at');
      if (oData) setOrders(oData);

      // 6b. Incomplete Orders (abandoned checkouts — Admin Only)
      const { data: incData } = await fetchAllRows('incomplete_orders', 'updated_at');
      if (incData) setIncompleteOrders(incData);

      // 7. Testimonials
      const { data: tmData } = await supabase
        .from('testimonials')
        .select('*')
        .order('sort_order', { ascending: true });
      if (tmData) setTestimonials(tmData);

      // 8. FAQs
      const { data: fData } = await supabase
        .from('faqs')
        .select('*')
        .order('sort_order', { ascending: true });
      if (fData) setFaqs(fData);

    } catch (err) {
      console.error('Error fetching CMS data:', err);
    } finally {
      setLoading(false);
    }
  }, [applyThemeToDom, fetchPublicSettings, isAdminView]);

  useEffect(() => {
    if (!isAdminView) {
      // Public storefront: load ONLY lightweight cached site_settings (zero orders fetch, zero Realtime WebSocket)
      fetchPublicSettings();
      return;
    }

    // Admin Panel: load full datasets & subscribe to Realtime updates
    fetchData();

    if (supabase) {
      const channel = supabase
        .channel('realtime_orders_channel')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'orders' },
          (payload) => {
            console.log('[Realtime] Orders table updated:', payload);
            fetchData();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'incomplete_orders' },
          (payload) => {
            console.log('[Realtime] Incomplete orders table updated:', payload);
            fetchData();
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [isAdminView, fetchData, fetchPublicSettings]);

  // Idempotently initialize tracking engines once settings are ready
  useEffect(() => {
    if (siteSettings?.pixel_enabled && (siteSettings.fb_pixel_id || siteSettings.tiktok_pixel_id || siteSettings.gtm_id)) {
      initTracking(siteSettings);
    }
  }, [siteSettings]);

  // MUTATION: Update Site Settings
  const updateSiteSettings = async (newData) => {
    const updated = { ...siteSettings, ...newData };
    setSiteSettings(updated);
    try {
      const { error } = await supabase.from('site_settings').upsert({
        id: 'general',
        data: updated,
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
      showToast('সেটিংস সফলভাবে সেভ হয়েছে!');
      return true;
    } catch (err) {
      console.error('Failed to update site settings:', err);
      showToast('সেটিংস আপডেট করতে ত্রুটি হয়েছে', 'error');
      return false;
    }
  };

  // MUTATION: Update Theme Settings
  const updateThemeSettings = async (newTheme) => {
    const updated = { ...themeSettings, ...newTheme };
    setThemeSettings(updated);
    applyThemeToDom(updated);
    try {
      const { error } = await supabase.from('theme_settings').upsert({
        id: 'theme',
        data: updated,
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
      showToast('থিম ও কালার সফলভাবে আপডেট হয়েছে!');
      return true;
    } catch (err) {
      console.error('Failed to update theme:', err);
      showToast('থিম আপডেট করতে ত্রুটি হয়েছে', 'error');
      return false;
    }
  };

  // MUTATION: Save Product (Create or Update)
  const saveProduct = async (productData) => {
    try {
      if (productData.id) {
        // Update
        const { error } = await supabase
          .from('products')
          .update({ ...productData, updated_at: new Date().toISOString() })
          .eq('id', productData.id);
        if (error) throw error;
        setProducts((prev) => prev.map((p) => (p.id === productData.id ? { ...p, ...productData } : p)));
        showToast('প্রোডাক্ট সফলভাবে আপডেট হয়েছে!');
      } else {
        // Create
        const { data, error } = await supabase
          .from('products')
          .insert([{ ...productData, updated_at: new Date().toISOString() }])
          .select()
          .single();
        if (error) throw error;
        if (data) setProducts((prev) => [...prev, data]);
        showToast('নতুন প্রোডাক্ট সফলভাবে তৈরি হয়েছে!');
      }
      return true;
    } catch (err) {
      console.error('Product save error:', err);
      showToast('প্রোডাক্ট সেভ করতে সমস্যা হয়েছে: ' + (err.message || ''), 'error');
      return false;
    }
  };

  // MUTATION: Delete Product
  const deleteProduct = async (productId) => {
    try {
      const { error } = await supabase.from('products').delete().eq('id', productId);
      if (error) throw error;
      setProducts((prev) => prev.filter((p) => p.id !== productId));
      showToast('প্রোডাক্ট মুছে ফেলা হয়েছে');
      return true;
    } catch (err) {
      console.error('Delete product error:', err);
      showToast('প্রোডাক্ট মুছতে সমস্যা হয়েছে', 'error');
      return false;
    }
  };

  // MUTATION: Update Order Status
  const updateOrderStatus = async (orderId, newStatus) => {
    try {
      let query = supabase.from('orders').update({ status: newStatus, updated_at: new Date().toISOString() });
      if (typeof orderId === 'number' || (!isNaN(orderId) && !String(orderId).startsWith('ORD'))) {
        query = query.eq('id', orderId);
      } else {
        query = query.eq('order_id', orderId);
      }
      const { error } = await query;
      if (error) throw error;
      setOrders((prev) =>
        prev.map((o) => (o.order_id === orderId || o.id === orderId ? { ...o, status: newStatus } : o))
      );
      showToast(`অর্ডার স্ট্যাটাস "${newStatus}" করা হয়েছে`);
      return true;
    } catch (err) {
      console.error('Update order status error:', err);
      showToast('স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে', 'error');
      return false;
    }
  };

  // MUTATION: Delete Order
  const deleteOrder = async (orderId) => {
    try {
      let query = supabase.from('orders').delete();
      if (typeof orderId === 'number' || (!isNaN(orderId) && !String(orderId).startsWith('ORD'))) {
        query = query.eq('id', orderId);
      } else {
        query = query.eq('order_id', orderId);
      }
      const { error } = await query;
      if (error) throw error;
      setOrders((prev) => prev.filter((o) => o.order_id !== orderId && o.id !== orderId));
      showToast('অর্ডার ডিলিট করা হয়েছে');
      return true;
    } catch (err) {
      console.error('Delete order error:', err);
      showToast('অর্ডার ডিলিট করতে সমস্যা হয়েছে', 'error');
      return false;
    }
  };

  // MUTATION: Update Incomplete Order Status
  const updateIncompleteOrderStatus = async (orderId, newStatus) => {
    try {
      let query = supabase
        .from('incomplete_orders')
        .update({ status: newStatus, updated_at: new Date().toISOString() });
      if (typeof orderId === 'number' || (!isNaN(orderId) && !String(orderId).startsWith('INC'))) {
        query = query.eq('id', orderId);
      } else {
        query = query.eq('order_id', orderId);
      }
      const { error } = await query;
      if (error) throw error;
      setIncompleteOrders((prev) =>
        prev.map((o) => (o.order_id === orderId || o.id === orderId ? { ...o, status: newStatus } : o))
      );
      showToast(`ইনকমপ্লিট অর্ডার স্ট্যাটাস "${newStatus}" করা হয়েছে`);
      return true;
    } catch (err) {
      console.error('Update incomplete order status error:', err);
      showToast('স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে', 'error');
      return false;
    }
  };

  // MUTATION: Delete Incomplete Order
  const deleteIncompleteOrder = async (orderId) => {
    try {
      let query = supabase.from('incomplete_orders').delete();
      if (typeof orderId === 'number' || (!isNaN(orderId) && !String(orderId).startsWith('INC'))) {
        query = query.eq('id', orderId);
      } else {
        query = query.eq('order_id', orderId);
      }
      const { error } = await query;
      if (error) throw error;
      setIncompleteOrders((prev) => prev.filter((o) => o.order_id !== orderId && o.id !== orderId));
      showToast('ইনকমপ্লিট অর্ডার ডিলিট করা হয়েছে');
      return true;
    } catch (err) {
      console.error('Delete incomplete order error:', err);
      showToast('ইনকমপ্লিট অর্ডার ডিলিট করতে সমস্যা হয়েছে', 'error');
      return false;
    }
  };

  // MUTATION: Convert an Incomplete Order into a Real Confirmed Order (and remove draft)
  const convertIncompleteToOrder = async (incOrder) => {
    if (!incOrder) return { success: false, error: 'Invalid incomplete order' };
    try {
      const realOrderId = 'MG-' + Date.now().toString(36).toUpperCase();
      const orderPayload = {
        order_id: realOrderId,
        name: incOrder.name?.trim() || 'কাস্টমার (ফোন কনফার্মড)',
        phone: incOrder.phone,
        address: incOrder.address?.trim() || 'ফোনে ঠিকানা কনফার্ম করা হবে',
        package_id: incOrder.package_id || 'gur-combo-990',
        product_name: incOrder.product_name || incOrder.package_name || '৫ ধরনের গুড়ের বিশেষ কম্বো (২.৫ কেজি)',
        package_name: incOrder.package_name || incOrder.product_name || '৫ ধরনের গুড়ের বিশেষ কম্বো (২.৫ কেজি)',
        quantity: incOrder.quantity || 1,
        unit: incOrder.unit || 'প্যাকেজ',
        unit_price: incOrder.unit_price || incOrder.total_price || 990,
        subtotal: incOrder.subtotal || incOrder.total_price || 990,
        delivery_charge: incOrder.delivery_charge || 0,
        delivery_fee: incOrder.delivery_fee || 0,
        total_price: incOrder.total_price || 990,
        items: Array.isArray(incOrder.items) ? incOrder.items : [],
        ip_address: incOrder.ip_address || null,
        notes: incOrder.notes ? `${incOrder.notes} (Converted from Incomplete)` : 'Converted from Incomplete Order',
        status: 'confirmed'
      };

      const created = await createManualOrder(orderPayload);
      if (!created.success) return created;

      // Remove the incomplete record so there is zero duplication
      await supabase
        .from('incomplete_orders')
        .delete()
        .eq('id', incOrder.id);

      setIncompleteOrders((prev) => prev.filter((o) => o.id !== incOrder.id));
      showToast('ইনকমপ্লিট অর্ডারটি রিয়েল অর্ডারে কনভার্ট হয়েছে!');
      return { success: true, order: created.order };
    } catch (err) {
      console.error('Convert incomplete order error:', err);
      showToast('কনভার্ট করতে সমস্যা হয়েছে', 'error');
      return { success: false, error: err.message };
    }
  };

  // MUTATION: Create Manual Order (Admin Panel)
  const createManualOrder = async (orderPayload) => {
    try {
      let createdRecord = {
        ...orderPayload,
        created_at: orderPayload.created_at || new Date().toISOString()
      };

      if (supabase) {
        const { data, error } = await supabase
          .from('orders')
          .insert([orderPayload])
          .select()
          .maybeSingle();

        if (error) {
          console.warn('[CmsContext] insert with select error, trying plain insert:', error);
          const { error: plainErr } = await supabase.from('orders').insert([orderPayload]);
          if (plainErr) throw plainErr;
        } else if (data) {
          createdRecord = data;
        }
      }

      // Optimistically add to top of orders list
      setOrders((prev) => [
        createdRecord,
        ...prev.filter((o) => (o.order_id || o.id) !== (createdRecord.order_id || createdRecord.id))
      ]);
      showToast('নতুন অর্ডার সফলভাবে তৈরি হয়েছে!');
      return { success: true, order: createdRecord };
    } catch (err) {
      console.error('Create manual order error:', err);
      showToast(err.message || 'অর্ডার তৈরি করতে ত্রুটি হয়েছে', 'error');
      return { success: false, error: err.message };
    }
  };

  // MUTATION: Update Homepage Section
  const updateHomepageSection = async (sectionId, updates) => {
    try {
      const current = homepageSections.find((s) => s.id === sectionId);
      if (!current) return false;
      const updatedSection = { ...current, ...updates, updated_at: new Date().toISOString() };
      
      const { error } = await supabase
        .from('homepage_sections')
        .upsert(updatedSection);
      if (error) throw error;

      setHomepageSections((prev) =>
        prev.map((s) => (s.id === sectionId ? updatedSection : s))
      );
      showToast('সেকশন আপডেট সম্পন্ন হয়েছে!');
      return true;
    } catch (err) {
      console.error('Update section error:', err);
      showToast('সেকশন আপডেট করতে ত্রুটি হয়েছে', 'error');
      return false;
    }
  };

  // MUTATION: Reorder Homepage Sections
  const reorderHomepageSections = async (newSectionsList) => {
    try {
      setHomepageSections(newSectionsList);
      for (let i = 0; i < newSectionsList.length; i++) {
        await supabase
          .from('homepage_sections')
          .update({ sort_order: i + 1 })
          .eq('id', newSectionsList[i].id);
      }
      showToast('সেকশনগুলোর ক্রম সফলভাবে সাজানো হয়েছে!');
      return true;
    } catch (err) {
      console.error('Reorder error:', err);
      showToast('ক্রম পরিবর্তন করতে সমস্যা হয়েছে', 'error');
      return false;
    }
  };

  // MUTATION: Testimonials
  const saveTestimonial = async (testimonialData) => {
    try {
      if (testimonialData.id) {
        const { error } = await supabase
          .from('testimonials')
          .update(testimonialData)
          .eq('id', testimonialData.id);
        if (error) throw error;
        setTestimonials((prev) =>
          prev.map((t) => (t.id === testimonialData.id ? { ...t, ...testimonialData } : t))
        );
      } else {
        const { data, error } = await supabase
          .from('testimonials')
          .insert([testimonialData])
          .select()
          .single();
        if (error) throw error;
        if (data) setTestimonials((prev) => [...prev, data]);
      }
      showToast('টেস্টিমোনিয়াল সংরক্ষিত হয়েছে!');
      return true;
    } catch (err) {
      console.error('Save testimonial error:', err);
      showToast('ত্রুটি হয়েছে', 'error');
      return false;
    }
  };

  const deleteTestimonial = async (id) => {
    try {
      const { error } = await supabase.from('testimonials').delete().eq('id', id);
      if (error) throw error;
      setTestimonials((prev) => prev.filter((t) => t.id !== id));
      showToast('টেস্টিমোনিয়াল মুছে ফেলা হয়েছে');
      return true;
    } catch (err) {
      console.error('Delete testimonial error:', err);
      return false;
    }
  };

  // MUTATION: FAQs
  const saveFaq = async (faqData) => {
    try {
      if (faqData.id) {
        const { error } = await supabase
          .from('faqs')
          .update(faqData)
          .eq('id', faqData.id);
        if (error) throw error;
        setFaqs((prev) => prev.map((f) => (f.id === faqData.id ? { ...f, ...faqData } : f)));
      } else {
        const { data, error } = await supabase
          .from('faqs')
          .insert([faqData])
          .select()
          .single();
        if (error) throw error;
        if (data) setFaqs((prev) => [...prev, data]);
      }
      showToast('FAQ সংরক্ষিত হয়েছে!');
      return true;
    } catch (err) {
      console.error('Save FAQ error:', err);
      return false;
    }
  };

  const deleteFaq = async (id) => {
    try {
      const { error } = await supabase.from('faqs').delete().eq('id', id);
      if (error) throw error;
      setFaqs((prev) => prev.filter((f) => f.id !== id));
      showToast('FAQ মুছে ফেলা হয়েছে');
      return true;
    } catch (err) {
      console.error('Delete FAQ error:', err);
      return false;
    }
  };

  return (
    <CmsContext.Provider
      value={{
        siteSettings,
        themeSettings,
        homepageSections,
        products,
        categories,
        orders,
        incompleteOrders,
        testimonials,
        faqs,
        loading,
        updateSiteSettings,
        updateThemeSettings,
        saveProduct,
        deleteProduct,
        updateOrderStatus,
        deleteOrder,
        updateIncompleteOrderStatus,
        deleteIncompleteOrder,
        convertIncompleteToOrder,
        createManualOrder,
        updateHomepageSection,
        reorderHomepageSections,
        saveTestimonial,
        deleteTestimonial,
        saveFaq,
        deleteFaq,
        fetchData,
        refreshAll: fetchData,
        showToast
      }}
    >
      {children}

      {/* Global Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 99999,
            background: toastMessage.type === 'error' ? '#ef4444' : '#0a8d49',
            color: '#fff',
            padding: '12px 20px',
            borderRadius: '10px',
            boxShadow: '0 10px 25px rgba(0,0,0,0.15)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '14px',
            fontWeight: 500,
            animation: 'fadeInUp 0.25s ease-out'
          }}
        >
          <span>{toastMessage.type === 'error' ? '⚠️' : '✓'}</span>
          <span>{toastMessage.msg}</span>
        </div>
      )}
    </CmsContext.Provider>
  );
}

export function useCms() {
  const context = useContext(CmsContext);
  if (!context) {
    throw new Error('useCms must be used within a CmsProvider');
  }
  return context;
}
