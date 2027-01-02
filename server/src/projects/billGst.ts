import { supabaseAdmin } from '../auth.js';

// Turns true once migration 0062 is seen. Until then everything works without the GST of bills.
let ready = false;

export async function hasBillGst(): Promise<boolean> {
    if (!ready) {
        const { error } = await supabaseAdmin.from('project_expenses').select('gst_amount').limit(1);
        if (error && error.code !== '42703') throw error;
        ready = !error;
    }
    return ready;
}
