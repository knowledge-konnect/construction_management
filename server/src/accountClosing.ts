import type { FastifyBaseLogger } from 'fastify';
import { supabaseAdmin } from './auth.js';
import { PHOTO_BUCKET } from './siteUpdates.js';

const KEEP_DAYS = 30;

/** Removes the person, and closes the company when they own it (see migration 0058). */
export async function closeAccount(userId: string): Promise<{ closedCompany: boolean }> {
    const { data, error } = await supabaseAdmin.rpc('close_account', { p_user_id: userId });
    if (error) throw error;
    return { closedCompany: Boolean(data) };
}

async function removePhotos(companyId: string): Promise<void> {
    const bucket = supabaseAdmin.storage.from(PHOTO_BUCKET);
    // Photos are kept as company/project/photo. Each round lists what is left, so large folders are emptied too.
    const { data: folders, error } = await bucket.list(companyId, { limit: 1000 });
    if (error) throw error;
    for (const folder of folders ?? []) {
        while (true) {
            const { data: files, error: listError } = await bucket.list(`${companyId}/${folder.name}`, { limit: 100 });
            if (listError) throw listError;
            if (!files?.length) break;
            const { data: removed, error: removeError } = await bucket.remove(files.map((file) => `${companyId}/${folder.name}/${file.name}`));
            if (removeError) throw removeError;
            if (!removed?.length) throw new Error('Photos could not be removed.');
        }
    }
}

/** Deletes the data of companies closed more than 30 days ago. Runs when the server starts. */
export async function purgeClosedCompanies(log: FastifyBaseLogger): Promise<void> {
    try {
        const before = new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
        const { data, error } = await supabaseAdmin.from('companies').select('id').lt('closed_at', before);
        if (error) throw error;
        for (const { id } of data ?? []) {
            await removePhotos(id).catch((err) => {
                // No photo was ever added, so the bucket does not exist
                if (!/not found/i.test(String(err?.message))) throw err;
            });
            const { error: purgeError } = await supabaseAdmin.rpc('purge_closed_company', { p_company_id: id });
            if (purgeError) throw purgeError;
            log.info({ companyId: id }, 'Removed the data of a closed company');
        }
    } catch (err) {
        log.error(err, 'Failed to remove closed companies');
    }
}
