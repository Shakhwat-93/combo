import { supabase } from './lib/supabase.js'

export { supabase }

/**
 * Submits a new customer order to Supabase
 * @param {Object} orderData
 */
export async function submitOrder(orderData) {
  if (!supabase) {
    console.warn('[Supabase] Supabase client is not initialized.')
    return { success: true, localOnly: true }
  }

  try {
    const { error } = await supabase
      .from('orders')
      .insert([orderData])

    if (error) {
      console.error('[Supabase] Insert error:', error)
      return { success: false, error: error.message }
    }

    // Also resolve any incomplete checkout draft for this phone/draft_key
    if (orderData?.phone) {
      try {
        await supabase
          .from('incomplete_orders')
          .delete()
          .eq('phone', orderData.phone)
      } catch {
        // Non-blocking cleanup
      }
    }

    return { success: true }
  } catch (err) {
    console.error('[Supabase] Exception:', err)
    return { success: false, error: err.message }
  }
}
