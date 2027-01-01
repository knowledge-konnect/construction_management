import { useAuth } from '@/context/AuthContext';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { AutosaveController, type SaveOutcome } from '@/lib/autosaveController';
import { createEmptyQuotation, DEFAULT_SETTINGS } from '@/lib/defaults';
import type { Quotation } from '@/lib/models';
import { quotationRepo } from '@/lib/storage';
import { calcCommercial, calcValidUntil } from '@/lib/utils';
import { fetchLatestFromServer, getDocument, saveDocument } from '@/services/document.service';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { v4 as uuid } from 'uuid';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface BuilderContextValue {
  quotation: Quotation | null;
  setQuotation: (updater: (q: Quotation) => Quotation) => void;
  saveStatus: SaveStatus;
  lastSaved: string | null;
  /**
   * Saves now and resolves with the saved quotation, or null if it could not be saved. An optional
   * patch (for example the GENERATED status) is applied only if the save succeeds.
   */
  saveNow: (patch?: Partial<Quotation>) => Promise<Quotation | null>;
  retrySave: () => Promise<Quotation | null>;
  isExisting: boolean;
  /** True when the server has a newer version than this tab. Autosave is paused until resolved. */
  hasConflict: boolean;
  resolveConflict: (choice: 'reload' | 'overwrite') => Promise<void>;
  hasUnsavedChanges: boolean;
}

const BuilderContext = createContext<BuilderContextValue | null>(null);

export function useBuilder() {
  const ctx = useContext(BuilderContext);
  if (!ctx) throw new Error('useBuilder must be used within BuilderProvider');
  return ctx;
}

export function BuilderProvider({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { push } = useToast();
  const { company } = useCompany();
  const { user } = useAuth();

  const [quotation, setQuotationState] = useState<Quotation | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [hasConflict, setHasConflict] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const statusTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedRef = useRef(false);

  // The save logic runs outside React's render cycle, so it reads the current company, user and
  // toast function through refs instead of capturing the values from one particular render.
  const companyRef = useRef(company);
  const userRef = useRef(user);
  const pushRef = useRef(push);
  useEffect(() => {
    companyRef.current = company;
    userRef.current = user;
    pushRef.current = push;
  });

  const controllerRef = useRef<AutosaveController<Quotation> | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new AutosaveController<Quotation>({
      debounceMs: 2000,
      save: async (snapshot): Promise<SaveOutcome> => {
        const savingCompanyId = companyRef.current?.companyId ?? 'local-company';
        // Allow saving when a user isn't available (development/local fallback).
        const savingUserId = userRef.current?.id ?? 'local';
        const commercial = calcCommercial(snapshot);
        const updated: Quotation = {
          ...snapshot,
          subtotal: commercial.boqSubtotal,
          grandTotal: commercial.grandTotal,
          updatedAt: new Date().toISOString(),
        };
        quotationRepo.save({ userId: savingUserId, companyId: savingCompanyId }, updated);
        const result = await saveDocument(updated, savingCompanyId, savingUserId);
        if (!result.ok) return { ok: false, code: result.code, error: result.error };
        return { ok: true, version: result.version, documentNumber: result.documentNumber, savedAt: updated.updatedAt };
      },
      // The backend is the source of truth for both numbering (atomic allocation via
      // document_sequences) and the row version (optimistic concurrency).
      applySaved: (latest, outcome, patch) => ({
        ...latest,
        ...(patch ?? {}),
        quotationNumber: outcome.documentNumber ?? latest.quotationNumber,
        numberOverride: undefined, // a typed number has been applied (or refused); it is not sent again
      }),
      onStatus: (status) => {
        if (statusTimeoutRef.current) clearTimeout(statusTimeoutRef.current);
        setSaveStatus(status);
        setHasUnsavedChanges(status !== 'saved');
        if (status === 'saved') {
          statusTimeoutRef.current = setTimeout(() => setSaveStatus('idle'), 2000);
        }
      },
      onSaved: (latest, outcome) => {
        setQuotationState(latest);
        if (outcome.savedAt) setLastSaved(outcome.savedAt);
      },
      onConflict: () => {
        setHasConflict(true);
        pushRef.current(
          'error',
          'This quotation was changed elsewhere. Autosave is paused and your edits are kept in this tab. Choose how to continue.',
        );
      },
      onFailure: (outcome) => {
        if (outcome.code === 'DUPLICATE_NUMBER') {
          // Drop the refused number so the user's other edits can still be saved.
          const controller = controllerRef.current;
          const latest = controller?.getLatest();
          if (controller && latest) {
            const next = { ...latest, numberOverride: undefined };
            setQuotationState(next);
            controller.update(next);
          }
        }
        pushRef.current('error', outcome.error || 'We could not save this quotation right now. Please try again.');
      },
    });
  }

  useEffect(() => {
    const controller = controllerRef.current;
    return () => {
      if (statusTimeoutRef.current) clearTimeout(statusTimeoutRef.current);
      // Edits typed in the last moment before leaving are sent instead of being dropped.
      controller?.flushIfDirty();
      controller?.dispose();
    };
  }, []);

  // Warn before the tab is closed or reloaded while edits are not safely saved.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (controllerRef.current?.hasUnsavedChanges()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // BrowserRouter cannot use useBlocker, so warn before internal links are followed.
  useEffect(() => {
    const handleLinkClick = (event: MouseEvent) => {
      if (!controllerRef.current?.hasUnsavedChanges()) return;
      const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!target) return;
      const href = target.getAttribute('href');
      if (!href || /^https?:\/\//.test(href) || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      if (!window.confirm('You have unsaved quotation changes. Leave this page?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    document.addEventListener('click', handleLinkClick, true);
    return () => document.removeEventListener('click', handleLinkClick, true);
  }, []);

  useEffect(() => {
    if (loadedRef.current || !company) return;
    loadedRef.current = true;

    const init = async () => {
      if (id) {
        const existing = await getDocument(id, company?.companyId);
        if (existing) {
          controllerRef.current?.reset(existing);
          setQuotationState(existing);
          setLastSaved(existing.updatedAt);
        } else {
          push('error', 'Quotation not found.');
          navigate('/quotations');
        }
        return;
      }

      // New quotation — use company settings for defaults, but fall back locally.
      // Nothing is saved until the user edits something, so opening and leaving leaves no empty draft.
      // The number is allocated by the server on the first save (financial-year sequence), so none is shown yet.
      const settings = company?.settings ?? DEFAULT_SETTINGS;
      const q = createEmptyQuotation();
      q.quotationNumber = '';
      q.validity = settings.defaultValidity;
      q.validUntil = calcValidUntil(q.quotationDate, settings.defaultValidity);
      q.tax.name = settings.defaultTaxName;
      q.tax.rate = settings.defaultTaxRate;
      q.terms = settings.defaultTerms.map((t) => ({ ...t, id: uuid() }));
      controllerRef.current?.reset(q);
      setQuotationState(q);
    };

    void init();
  }, [id, company, navigate, push]);

  const setQuotation = useCallback((updater: (q: Quotation) => Quotation) => {
    const controller = controllerRef.current;
    const previous = controller?.getLatest();
    if (!controller || !previous) return;
    const next = updater(previous);
    setQuotationState(next);
    setHasUnsavedChanges(true);
    controller.update(next);
  }, []);

  const saveNow = useCallback(async (patch?: Partial<Quotation>): Promise<Quotation | null> => {
    const controller = controllerRef.current;
    if (!controller) return null;
    const outcome = await controller.flush(patch);
    return outcome.ok ? controller.getLatest() : null;
  }, []);

  const retrySave = useCallback(async (): Promise<Quotation | null> => {
    const outcome = await controllerRef.current?.flush();
    return outcome?.ok ? controllerRef.current?.getLatest() ?? null : null;
  }, []);

  const resolveConflict = useCallback(async (choice: 'reload' | 'overwrite') => {
    const controller = controllerRef.current;
    const mine = controller?.getLatest();
    if (!controller || !mine) return;

    // Whatever the user chooses, keep a copy of their edits on this device first.
    try {
      localStorage.setItem(
        `builderdocs.quotation_conflict_backup.${mine.id}`,
        JSON.stringify({ backedUpAt: new Date().toISOString(), quotation: mine }),
      );
    } catch {
      // Storage may be unavailable; the edits are still in memory.
    }

    const fresh = await fetchLatestFromServer(mine.id);
    if (!fresh || typeof fresh.version !== 'number') {
      pushRef.current('error', 'We could not load the latest version. Your edits are still in this tab.');
      return;
    }

    if (choice === 'reload') {
      controller.reset(fresh);
      setQuotationState(fresh);
      setLastSaved(fresh.updatedAt);
      setHasConflict(false);
      setSaveStatus('idle');
      pushRef.current('success', 'Loaded the latest version. Your earlier edits were backed up on this device.');
      return;
    }

    setHasConflict(false);
    const outcome = await controller.resumeAfterConflict(fresh.version);
    if (outcome.ok) pushRef.current('success', 'Your edits were saved over the latest version.');
  }, []);

  return (
    <BuilderContext.Provider
      value={{ quotation, setQuotation, saveStatus, lastSaved, saveNow, retrySave, hasUnsavedChanges, isExisting: !!id, hasConflict, resolveConflict }}
    >
      {children}
    </BuilderContext.Provider>
  );
}
