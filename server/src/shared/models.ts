// Core domain models — simplified for MVP.

export type QuotationStatus =
  | 'DRAFT'
  | 'GENERATED'
  | 'SENT'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'EXPIRED';

export type ProjectStatus = 'planned' | 'in_progress' | 'on_hold' | 'completed' | 'cancelled';
export type DevelopmentArrangement = 'self' | 'joint_development';
export type BusinessModel =
  | 'contract_construction'
  | 'property_development'
  | 'civil_works_contract'
  | 'material_supply';

export interface Customer {
  name: string;
  mobile: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
}

export interface Project {
  name: string;
  projectType: string;
  builtupArea: string;
  builtupAreaUnit: string;
  floors: string;
  address: string;
  city: string;
  state: string;
}

export interface BOQItem {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
  displayOrder: number;
  rowType?: 'item' | 'note';
}

export interface BOQSection {
  id: string;
  title: string;
  displayOrder: number;
  items: BOQItem[];
}

export interface Specification {
  id: string;
  title: string;
  description: string;
  displayOrder: number;
}

export interface AdditionalCharge {
  id: string;
  description: string;
  amount: number;
}

export interface Discount {
  type: '' | 'None' | 'Percentage' | 'Fixed Amount';
  value: number;
}

export interface Tax {
  applicable: boolean;
  name: string;
  rate: number;
}

export interface PaymentStage {
  id: string;
  name: string;
  percentage: number;
  notes: string;
  amount?: number;
  dueDate?: string | null;
  status?: string | null;
  displayOrder: number;
}

export interface Term {
  id: string;
  text: string;
  displayOrder: number;
}

export interface Questionnaire {
  // Project / Structure
  structureType: string;
  foundationType: string;
  floorsPlanned: string;
  plotSize: string;
  // Materials
  cementBrand: string;
  steelBrand: string;
  steelGrade: string;
  concreteMix: string;
  // Finishes
  flooringType: string;
  flooringBrand: string;
  wallFinish: string;
  paintBrand: string;
  paintType: string;
  // Doors & Windows
  doorsType: string;
  windowsType: string;
  // Electrical & Plumbing
  wiringBrand: string;
  switchesBrand: string;
  plumbingPipes: string;
  sanitaryBrand: string;
  // Inclusions / Exclusions (free-form additions beyond the checkbox lists)
  extraInclusions: string;
  extraExclusions: string;
}

export interface QuestionnaireRecord {
  id: string;
  title: string;
  customerName: string;
  projectName: string;
  questionnaire: Questionnaire;
  createdAt: string;
  updatedAt: string;
}

export interface Quotation {
  id: string;
  quotationNumber: string;
  customerId?: string | null;
  /** Row version from the last successful save (see migrations/0022). Undefined for a
   *  quotation that has never been saved. Sent back as expectedVersion on the next save
   *  so the server can detect and reject a stale edit instead of silently overwriting it. */
  version?: number;
  status: QuotationStatus;
  projectTypeId?: string | null;
  areaUnitId?: string | null;
  taxRateId?: string | null;
  customerPartyId?: string | null;
  quotationDate: string;
  validUntil: string;
  validity: string;
  customer: Customer;
  project: Project;
  questionnaire: Questionnaire;
  boqSections: BOQSection[];
  specifications: Specification[];
  inclusions: string[];
  exclusions: string[];
  additionalCharges: AdditionalCharge[];
  discount: Discount;
  tax: Tax;
  paymentSchedule: PaymentStage[];
  terms: Term[];
  customerNotes: string;
  internalNotes: string;
  subtotal: number;
  grandTotal: number;
  createdAt: string;
  updatedAt: string;
  generatedAt: string | null;
  /** Date the customer accepted (yyyy-mm-dd); set when the status becomes Accepted. */
  acceptedAt?: string | null;
  /** Acceptance note or rejection reason. */
  statusNote?: string;
  /** Set on a revision: the accepted quotation it replaces. */
  revisionOf?: string | null;
  /** 1 for an original quotation, 2 for its first revision, and so on. */
  revisionNumber?: number;
  /** Owner/admin only: a number typed by hand instead of the automatic one. Cleared after a save. */
  numberOverride?: string;
}

export interface CompanySettings {
  companyName: string;
  tagline: string;
  contactPerson: string;
  mobile: string;
  email: string;
  website: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  pan?: string;
  logoUrl?: string;
  signatureImage?: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  ifsc: string;
  branch: string;
  upiId: string;
  showBankOnPdf: boolean;
  prefix: string;
  defaultValidity: string;
  defaultState: string;
  defaultTaxName: string;
  defaultTaxRate: number;
  defaultTerms: Term[];
  authorizedPersonName: string;
  designation: string;
  footerText: string;
  bookingPrefix?: string;
  primaryColor?: string;
  secondaryColor?: string;
  enabledBusinessModels?: BusinessModel[];
}

export interface Template {
  id: string;
  name: string;
  description: string;
  projectType: string;
  boqSections: BOQSection[];
  specifications: Specification[];
  defaultInclusions: string[];
  defaultExclusions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRecord {
  id: string;
  companyId: string;
  customerId: string | null;
  sourceDocumentId: string | null;
  projectTypeId?: string | null;
  projectTypeSnapshot?: string | null;
  businessModel: BusinessModel | null;
  developmentArrangement: DevelopmentArrangement | null;
  totalProjectFlats: number | null;
  landownerPartyId: string | null;
  jdaAgreementReference: string | null;
  jdaAgreementDocumentUrl: string | null;
  jdaAgreementDate: string | null;
  builderShareUnits: number | null;
  landownerShareUnits: number | null;
  projectedSalesValue: number;
  landCost: number;
  projectNumber: string;
  name: string;
  description: string | null;
  siteAddress: string | null;
  contractAmount: number;
  budgetAmount: number | null;
  startDate: string | null;
  expectedEndDate: string | null;
  actualEndDate: string | null;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
  customer?: {
    id: string;
    name: string;
    email?: string | null;
    mobile?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
  } | null;
}

