import { useAuth } from '@/context/AuthContext';
import type { CompanySettings } from '@/lib/models';
import type { CompanyRecord } from '@/services/company.service';
import {
    createCompany as createCompanyService,
    getCompanyByUserId,
    updateCompanySettings as updateCompanySettingsService,
} from '@/services/company.service';
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useState,
    type ReactNode,
} from 'react';

interface CompanyContextValue {
    company: CompanyRecord | null;
    loading: boolean;
    refreshCompany: () => Promise<void>;
    createCompany: (settings: CompanySettings) => Promise<boolean>;
    updateSettings: (settings: CompanySettings) => Promise<boolean>;
}

const CompanyContext = createContext<CompanyContextValue | null>(null);

export function CompanyProvider({ children }: { children: ReactNode }) {
    const { user } = useAuth();
    const [company, setCompany] = useState<CompanyRecord | null>(null);
    const [loading, setLoading] = useState(true);

    const userId = user?.id ?? null;

    const loadCompany = useCallback(async () => {
        if (!userId) {
            setCompany(null);
            setLoading(false);
            return;
        }
        setLoading(true);
        const companyRecord = await getCompanyByUserId(userId);
        setCompany(companyRecord);
        setLoading(false);
    }, [userId]); // stable string dependency — prevents re-fetch on every user object re-render

    useEffect(() => {
        void loadCompany();
    }, [loadCompany]);

    const createCompany = useCallback(
        async (settings: CompanySettings) => {
            if (!userId) return false;
            const created = await createCompanyService(userId, settings);
            if (created) {
                setCompany({ ...created, callerRole: created.callerRole ?? 'owner' }); // the person who creates a company owns it
                return true;
            }
            return false;
        },
        [userId],
    );

    const updateSettings = useCallback(
        async (settings: CompanySettings) => {
            if (!company) return false;
            const updated = await updateCompanySettingsService(company.companyId, settings);
            if (updated) {
                setCompany((previous) => ({ ...updated, callerRole: updated.callerRole ?? previous?.callerRole ?? null }));
                return true;
            }
            return false;
        },
        [company],
    );

    const refreshCompany = useCallback(async () => {
        await loadCompany();
    }, [loadCompany]);

    return (
        <CompanyContext.Provider value={{ company, loading, refreshCompany, createCompany, updateSettings }}>
            {children}
        </CompanyContext.Provider>
    );
}

export function useCompany() {
    const ctx = useContext(CompanyContext);
    if (!ctx) throw new Error('useCompany must be used within CompanyProvider');
    return ctx;
}
