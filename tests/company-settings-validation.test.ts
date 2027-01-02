import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../src/lib/defaults.ts';
import { changeCompanySettings, missingPdfDetails } from '../src/lib/companySettings.ts';
import { validateCompanySettings, validateCompanySetup } from '../src/lib/utils.ts';

const base = { ...DEFAULT_SETTINGS, companyName: 'Acme Builders', state: 'Andhra Pradesh' };
const GSTIN = '37ABCDE1234F1Z5';

test('PAN and GSTIN are optional', () => {
    assert.deepEqual(validateCompanySettings({ ...base, pan: '', gstin: '' }), {});
    assert.deepEqual(validateCompanySettings({ ...base, pan: 'ABCDE1234F', gstin: '' }), {});
    assert.equal(validateCompanySettings({ ...base, pan: '', gstin: GSTIN }).gstin, undefined);
});

test('matching PAN and GSTIN pass', () => {
    assert.equal(validateCompanySettings({ ...base, pan: 'ABCDE1234F', gstin: GSTIN }).gstin, undefined);
});

test('PAN that differs from the PAN inside GSTIN is rejected', () => {
    const errors = validateCompanySettings({ ...base, pan: 'ZZZZZ9999Z', gstin: GSTIN });
    assert.equal(errors.gstin, 'GSTIN does not match the PAN entered.');
    assert.equal(errors.pan, undefined);
});

test('PAN comparison ignores case and whitespace', () => {
    assert.equal(validateCompanySettings({ ...base, pan: ' abcde1234f ', gstin: GSTIN.toLowerCase() }).gstin, undefined);
});

test('an invalid PAN reports only its own error', () => {
    const errors = validateCompanySettings({ ...base, pan: 'XX', gstin: GSTIN });
    assert.ok(errors.pan);
    assert.equal(errors.gstin, undefined);
});

test('state/GSTIN prefix error still takes precedence', () => {
    const errors = validateCompanySettings({ ...base, state: 'Karnataka', pan: 'ZZZZZ9999Z', gstin: GSTIN });
    assert.match(errors.gstin ?? '', /should start with/);
});

const ready = { ...base, city: 'Hyderabad', mobile: '9876543210' };

test('setup requires company name, city and a phone or email', () => {
    assert.deepEqual(validateCompanySetup(ready), {});
    assert.deepEqual(validateCompanySetup({ ...ready, mobile: '', email: 'a@b.co' }), {});
    const errors = validateCompanySetup({ ...base, city: '', mobile: '', email: '' });
    assert.ok(errors.city);
    assert.ok(errors.contact);
});

test('setup leaves address, PIN, GSTIN, PAN, website and UPI optional', () => {
    assert.deepEqual(validateCompanySetup({ ...ready, address: '', pincode: '', gstin: '', pan: '', website: '', upiId: '' }), {});
});

test('bank details are all-or-nothing', () => {
    assert.deepEqual(validateCompanySetup({ ...ready, bankName: '', accountNumber: '', ifsc: '', accountName: '', branch: '', upiId: 'me@upi' }), {});
    const partial = validateCompanySetup({ ...ready, bankName: 'HDFC Bank', accountNumber: '', ifsc: '' });
    assert.ok(partial.accountNumber);
    assert.ok(partial.ifsc);
    assert.equal(partial.bankName, undefined);
    assert.deepEqual(validateCompanySetup({ ...ready, bankName: 'HDFC Bank', accountNumber: '123456789012', ifsc: 'HDFC0001234' }), {});
});

test('format errors are not replaced by required-bank messages', () => {
    const errors = validateCompanySetup({ ...ready, bankName: 'HDFC', accountNumber: '12', ifsc: 'bad' });
    assert.match(errors.accountNumber, /valid bank account/);
    assert.match(errors.ifsc, /IFSC must be 11/);
});

test('the shared Settings validation is unchanged by setup rules', () => {
    assert.deepEqual(validateCompanySettings({ ...base, city: '', mobile: '', email: '' }), {});
});

test('setup asks for the state and the kind of work', () => {
    const errors = validateCompanySetup({ ...ready, state: '', enabledBusinessModels: [] });
    assert.ok(errors.state);
    assert.ok(errors.enabledBusinessModels);
});

test('the first bank or UPI detail is shown on PDFs, and a choice made later is kept', () => {
    const first = changeCompanySettings(ready, { upiId: 'me@upi' });
    assert.equal(first.showBankOnPdf, true);
    const hidden = changeCompanySettings(first, { showBankOnPdf: false });
    assert.equal(changeCompanySettings(hidden, { bankName: 'HDFC Bank' }).showBankOnPdf, false);
    assert.equal(changeCompanySettings(ready, { city: 'Vizag' }).showBankOnPdf, false);
});

test('missing PDF details', () => {
    assert.deepEqual(missingPdfDetails(ready), ['logo', 'gstin', 'address', 'payment', 'signature']);
    const full = { ...ready, logoUrl: 'x', gstin: GSTIN, address: 'Main road', upiId: 'me@upi', signatureImage: 'x' };
    assert.deepEqual(missingPdfDetails(full), ['showPayment']);
    assert.deepEqual(missingPdfDetails({ ...full, showBankOnPdf: true }), []);
});
