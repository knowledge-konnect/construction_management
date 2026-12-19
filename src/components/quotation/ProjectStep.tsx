import { Field, SectionCard, Select, TextArea, TextInput } from '@/components/ui/Form';
import { useAuth } from '@/context/AuthContext';
import { useBuilder } from '@/context/BuilderContext';
import { useCompany } from '@/context/CompanyContext';
import { AREA_UNITS, FLOOR_OPTIONS, INDIAN_STATES, PROJECT_TYPES, VALIDITY_OPTIONS } from '@/lib/constants';
import { defaultCustomer } from '@/lib/defaults';
import type { Quotation } from '@/lib/models';
import { quotationRepo } from '@/lib/storage';
import { calcValidUntil, isValidEmail, isValidMobile, isValidPincode } from '@/lib/utils';
import { listMasterData, type MasterItem } from '@/services/masterData.service';
import { listParties, updatePartyResult, type PartyRecord } from '@/services/party.service';
import { contactDifferences } from '@/lib/customerContact';
import { useToast } from '@/context/ToastContext';
import { UserCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

export default function ProjectStep() {
  const { quotation, setQuotation, isExisting } = useBuilder();
  const { company } = useCompany();
  const { user } = useAuth();
  const { push } = useToast();
  const [updatingContact, setUpdatingContact] = useState(false);
  const [projectTypes, setProjectTypes] = useState<MasterItem[]>([]);
  const [areaUnits, setAreaUnits] = useState<MasterItem[]>([]);
  const [availableCustomerContacts, setAvailableCustomerContacts] = useState<PartyRecord[]>([]);
  // "Custom" is only a way to reveal the text box; it is never stored as the floors value.
  const [customFloorsChosen, setCustomFloorsChosen] = useState(false);

  // Only an owner or admin may type a number; the typed number is sent when the field loses focus.
  const canOverrideNumber = company?.callerRole === 'owner' || company?.callerRole === 'admin';
  const [numberDraft, setNumberDraft] = useState('');
  useEffect(() => { setNumberDraft(quotation?.quotationNumber ?? ''); }, [quotation?.quotationNumber]);

  const storageScope = { userId: user?.id ?? 'local', companyId: company?.companyId ?? 'local-company' };

  // Look up an existing customer by mobile number so repeat customers don't need
  // to be re-typed. Only offered while creating a new quotation, and only once
  // the customer's own name/address fields are still empty (avoids clobbering
  // details the user already typed for a genuinely different person).
  // This hook must run on every render (before the early-return below) to
  // satisfy the Rules of Hooks, so it defensively handles a null quotation.
  const matchedCustomer = useMemo(() => {
    if (!quotation || isExisting || !isValidMobile(quotation.customer.mobile) || quotation.customer.name) return null;
    // The company's contacts come from the server, so a repeat customer is found on any device; the
    // browser's cached quotations are only a fallback.
    const contact = availableCustomerContacts.find((party) => party.mobile === quotation.customer.mobile);
    if (contact) return { partyId: contact.id, customer: { ...defaultCustomer(), name: contact.name, email: contact.email ?? '', mobile: contact.mobile, address: contact.address ?? '', city: contact.city ?? '', state: contact.state ?? '', pincode: contact.pincode ?? '' } };
    const match = quotationRepo
      .list(storageScope)
      .find((other) => other.id !== quotation.id && other.customer.mobile === quotation.customer.mobile && other.customer.name);
    return match ? { partyId: null, customer: match.customer } : null;
  }, [quotation?.id, quotation?.customer.mobile, quotation?.customer.name, isExisting, availableCustomerContacts]);

  useEffect(() => {
    if (!company) {
      setProjectTypes([]);
      setAreaUnits([]);
      setAvailableCustomerContacts([]);
      return;
    }

    let active = true;
    Promise.all([
      listMasterData('projectTypes'),
      listMasterData('units'),
      listParties(undefined, 'customer', '', { activeOnly: true }),
    ])
      .then(([typeRows, unitRows, parties]) => {
        if (!active) return;
        setProjectTypes(typeRows);
        setAreaUnits(unitRows);
        setAvailableCustomerContacts(parties.filter((party) => party.isCustomer && party.isActive));
      })
      .catch(() => {
        if (!active) return;
        setProjectTypes([]);
        setAreaUnits([]);
        setAvailableCustomerContacts([]);
      });

    return () => { active = false; };
  }, [company?.companyId]);

  if (!quotation) return null;
  const q = quotation;

  const update = (patch: Partial<Quotation>) => setQuotation((prev) => ({ ...prev, ...patch }));
  const updateCustomer = (patch: Partial<Quotation['customer']>) => setQuotation((prev) => ({ ...prev, customer: { ...prev.customer, ...patch } }));
  const updateProject = (patch: Partial<Quotation['project']>) => setQuotation((prev) => ({ ...prev, project: { ...prev.project, ...patch } }));

  const useMatchedCustomer = () => {
    if (!matchedCustomer) return;
    if (matchedCustomer.partyId) { applyCustomerContact(matchedCustomer.partyId); return; }
    updateCustomer({ ...matchedCustomer.customer, mobile: q.customer.mobile });
  };

  // When the quotation is linked to a contact and the typed details differ, offer to update the contact record.
  const linkedContact = q.customerPartyId ? availableCustomerContacts.find((party) => party.id === q.customerPartyId) : undefined;
  const changedFields = linkedContact ? contactDifferences(linkedContact, q.customer) : [];
  const updateLinkedContact = async () => {
    if (!linkedContact || updatingContact) return;
    setUpdatingContact(true);
    try {
      const result = await updatePartyResult(linkedContact.id, {
        name: q.customer.name, email: q.customer.email || null, mobile: q.customer.mobile || null, address: q.customer.address || null,
        city: q.customer.city || null, state: q.customer.state || null, pincode: q.customer.pincode || null,
      });
      if (!result.ok) { push('error', 'We could not update the contact. Please try again.'); return; }
      setAvailableCustomerContacts((prev) => prev.map((party) => (party.id === result.data.id ? result.data : party)));
      push('success', 'Contact updated.');
    } finally {
      setUpdatingContact(false);
    }
  };

  const onValidityChange = (validity: string) => update({ validity, validUntil: validity ? calcValidUntil(q.quotationDate, validity) : '' });
  const onDateChange = (date: string) => update({ quotationDate: date, validUntil: q.validity ? calcValidUntil(date, q.validity) : q.validUntil });
  const applyCustomerContact = (partyId: string) => {
    const selectedParty = availableCustomerContacts.find((party) => party.id === partyId);
    if (!selectedParty) return;
    setQuotation((prev) => ({
      ...prev,
      customerPartyId: partyId,
      customer: {
        ...prev.customer,
        name: selectedParty.name || prev.customer.name,
        email: selectedParty.email || prev.customer.email,
        mobile: selectedParty.mobile || prev.customer.mobile,
        address: selectedParty.address || prev.customer.address,
        city: selectedParty.city || prev.customer.city,
        state: selectedParty.state || prev.customer.state,
        pincode: selectedParty.pincode || prev.customer.pincode,
      },
    }));
  };
  const isCustomFloors = customFloorsChosen || q.project.floors === 'Custom' || (Boolean(q.project.floors) && !FLOOR_OPTIONS.includes(q.project.floors));
  const projectTypeOptions = projectTypes.length > 0 ? projectTypes : PROJECT_TYPES.map((name) => ({ id: name, name, code: name, companyId: null, isActive: true } as MasterItem));
  const areaUnitOptions = areaUnits.length > 0 ? areaUnits : AREA_UNITS.map((name) => ({ id: name, name, code: name, symbol: name, companyId: null, isActive: true } as MasterItem));

  const onProjectTypeChange = (value: string) => {
    if (!value) {
      update({ projectTypeId: null });
      updateProject({ projectType: '' });
      return;
    }
    const selected = projectTypeOptions.find((item) => item.id === value || item.name === value);
    update({ projectTypeId: selected?.id ?? null });
    updateProject({ projectType: selected?.name ?? value });
  };

  const onAreaUnitChange = (value: string) => {
    if (!value) {
      update({ areaUnitId: null });
      updateProject({ builtupAreaUnit: '' });
      return;
    }
    const selected = areaUnitOptions.find((item) => item.id === value || item.name === value || item.symbol === value);
    update({ areaUnitId: selected?.id ?? null });
    updateProject({ builtupAreaUnit: selected?.symbol || selected?.name || value });
  };

  return (
    <div className="space-y-6">
      <SectionCard title="Quotation Information">
        <div className="grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Quotation Number" required>
            {canOverrideNumber ? (
              <TextInput
                value={numberDraft}
                onChange={(e) => setNumberDraft(e.target.value)}
                onBlur={() => {
                  const typed = numberDraft.trim();
                  if (typed && typed !== q.quotationNumber) update({ numberOverride: typed });
                  else setNumberDraft(q.quotationNumber);
                }}
                maxLength={40}
                placeholder="Assigned when first saved"
              />
            ) : (
              <TextInput value={q.quotationNumber} readOnly placeholder="Assigned when first saved" />
            )}
          </Field>
          <Field label="Quotation Date" required>
            <TextInput type="date" value={q.quotationDate} onChange={(e) => onDateChange(e.target.value)} />
          </Field>
          <Field label="Validity">
            <Select value={q.validity} onChange={(e) => onValidityChange(e.target.value)}>
              <option value="">Select validity</option>
              {VALIDITY_OPTIONS.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Valid Until">
            <TextInput type="date" value={q.validUntil} onChange={(e) => update({ validUntil: e.target.value })} />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Customer Details">
        <div className="mb-4">
          <Field label="Customer Contact">
            <Select
              value={q.customerPartyId ?? ''}
              onChange={(e) => {
                const nextValue = e.target.value;
                if (nextValue === '__new_customer__') {
                  setQuotation((prev) => ({ ...prev, customerPartyId: null, customer: defaultCustomer() }));
                  return;
                }
                if (!nextValue) return;
                applyCustomerContact(nextValue);
              }}
            >
              <option value="">Select an existing customer</option>
              <option value="__new_customer__">Create new customer (clear details)</option>
              {availableCustomerContacts.map((party) => (
                <option key={party.id} value={party.id}>
                  {party.name} {party.mobile ? `• ${party.mobile}` : ''}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Customer Name" required error={!q.customer.name ? 'Required' : ''}>
            <TextInput value={q.customer.name} onChange={(e) => updateCustomer({ name: e.target.value })} placeholder="e.g. Ramesh Kumar" />
          </Field>
          <Field label="Mobile Number" required error={q.customer.mobile && !isValidMobile(q.customer.mobile) ? 'Enter valid 10-digit number' : ''}>
            <TextInput type="tel" inputMode="numeric" value={q.customer.mobile} onChange={(e) => updateCustomer({ mobile: e.target.value })} maxLength={10} placeholder="10-digit number" />
            {matchedCustomer && (
              <button
                type="button"
                onClick={useMatchedCustomer}
                className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--primary)] bg-[var(--primary-soft)] hover:bg-[var(--surface-soft)] px-2 py-1 rounded-md"
              >
                <UserCheck className="w-3.5 h-3.5" /> Existing customer found: {matchedCustomer.customer.name} — use their details
              </button>
            )}
          </Field>
          {linkedContact && changedFields.length > 0 && (
            <div className="sm:col-span-2 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span>These details differ from the saved contact ({changedFields.join(', ')}).</span>
              <button type="button" disabled={updatingContact} onClick={updateLinkedContact} className="font-semibold text-[var(--primary)] underline underline-offset-2 disabled:opacity-50">
                {updatingContact ? 'Updating…' : 'Update contact'}
              </button>
            </div>
          )}
          <Field label="Email" error={!isValidEmail(q.customer.email) ? 'Invalid email' : ''}>
            <TextInput type="email" value={q.customer.email} onChange={(e) => updateCustomer({ email: e.target.value })} />
          </Field>
          <Field label="Address" className="sm:col-span-2 xl:col-span-3">
            <TextArea rows={2} value={q.customer.address} onChange={(e) => updateCustomer({ address: e.target.value })} />
          </Field>
          <Field label="City / Town">
            <TextInput value={q.customer.city} onChange={(e) => updateCustomer({ city: e.target.value })} />
          </Field>
          <Field label="State">
            <Select value={q.customer.state} onChange={(e) => updateCustomer({ state: e.target.value })}>
              <option value="">Select state</option>
              {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </Field>
          <Field label="PIN Code" error={q.customer.pincode && !isValidPincode(q.customer.pincode) ? '6 digits' : ''}>
            <TextInput value={q.customer.pincode} onChange={(e) => updateCustomer({ pincode: e.target.value })} maxLength={6} />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Project Details">
        <div className="grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Project Name" required error={!q.project.name ? 'Required' : ''}>
            <TextInput value={q.project.name} onChange={(e) => updateProject({ name: e.target.value })} placeholder="e.g. G+1 House at Visakhapatnam" />
          </Field>
          <Field label="Project Type">
            <Select value={q.projectTypeId ?? q.project.projectType} onChange={(e) => onProjectTypeChange(e.target.value)}>
              <option value="">Select project type</option>
              {projectTypeOptions.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Floors" description="G+1 means ground floor plus 1 upper floor, G+2 means ground plus 2 upper floors, and so on.">
            <Select
              value={isCustomFloors ? 'Custom' : q.project.floors}
              onChange={(e) => {
                if (e.target.value === 'Custom') {
                  setCustomFloorsChosen(true);
                  if (FLOOR_OPTIONS.includes(q.project.floors)) updateProject({ floors: '' });
                  return;
                }
                setCustomFloorsChosen(false);
                updateProject({ floors: e.target.value });
              }}
            >
              <option value="">Select floors</option>
              {FLOOR_OPTIONS.map((f) => <option key={f} value={f}>{f}</option>)}
            </Select>
          </Field>
          {isCustomFloors && (
            <Field label="Custom Floors">
              <TextInput value={q.project.floors} onChange={(e) => updateProject({ floors: e.target.value })} placeholder="e.g. G+3 with Basement" />
            </Field>
          )}
          <Field label="Built-up Area">
            <div className="flex flex-col sm:flex-row gap-2">
              <TextInput type="number" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} onWheel={(e) => e.currentTarget.blur()} value={q.project.builtupArea} onChange={(e) => updateProject({ builtupArea: e.target.value })} />
              <Select className="sm:w-40" value={q.areaUnitId ?? q.project.builtupAreaUnit} onChange={(e) => onAreaUnitChange(e.target.value)}>
                <option value="">Select unit</option>
                {areaUnitOptions.map((u) => {
                  const label = u.symbol ? `${u.name} (${u.symbol})` : u.name;
                  return <option key={u.id} value={u.id}>{label}</option>;
                })}
              </Select>
            </div>
          </Field>
          <Field label="Project Address" className="sm:col-span-2 xl:col-span-2">
            <TextArea rows={2} value={q.project.address} onChange={(e) => updateProject({ address: e.target.value })} />
          </Field>
          <Field label="City / Town">
            <TextInput value={q.project.city} onChange={(e) => updateProject({ city: e.target.value })} />
          </Field>
          <Field label="State">
            <Select value={q.project.state} onChange={(e) => updateProject({ state: e.target.value })}>
              <option value="">Select state</option>
              {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </Field>
        </div>
      </SectionCard>
    </div>
  );
}
