import BrandLogo from '@/components/BrandLogo';
import { AppButton } from '@/components/ui/DesignSystem';
import {
  ArrowRight, BarChart3, Building2,
  Check, CheckCircle2, ChevronDown,
  FileText, Files, FolderKanban, HardHat, Home,
  IndianRupee, Mail, MapPin, Menu, MessageCircle, PackageCheck, ReceiptText,
  ShieldCheck, Truck, X
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

/* ------------------------------ Contact ------------------------------ */
/* TODO: replace these placeholders with your real details before shipping. */

const contact = {
  email: 'support@yourdomain.com',
  whatsapp: '91XXXXXXXXXX', // digits only, with country code
  location: 'Visakhapatnam, Andhra Pradesh, India',
};

/* --------------------- Shared gradient + type styles --------------------- */
/* Everything is scoped under .bd-landing so nothing leaks into the app.      */

const landingStyles = `
.bd-landing .bd-head { font-family: 'Manrope', var(--font-sans, ui-sans-serif), system-ui, sans-serif; }

/* Headline gradients */
/* background-clip:text only paints inside the element box, so a tight line-height
   cuts off descenders (the "g" in "Manage"). Padding extends the painted box and
   the equal negative margin keeps the visual spacing unchanged. */
.bd-landing .bd-text-fade,
.bd-landing .bd-text-gold {
  padding-bottom: 0.18em;
  margin-bottom: -0.18em;
  -webkit-background-clip: text; background-clip: text; color: transparent;
}
.bd-landing .bd-text-fade {
  background-image: linear-gradient(180deg, var(--text) 0%, #5B4A2C 100%);
}
.bd-landing .bd-text-gold {
  background-image: linear-gradient(180deg, #A27B42 0%, #7A5C2E 100%);
}

/* Buttons */
.bd-landing .bd-btn-gold {
  background-image: linear-gradient(180deg, #946F3A 0%, #7A5C2E 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.28), 0 10px 24px rgba(140,107,56,.28);
}
.bd-landing .bd-btn-gold:hover { filter: brightness(1.06); }
.bd-landing .bd-btn-ghost:hover { background-color: var(--primary-soft) !important; }

/* Page + section washes */
.bd-landing .bd-hero-wash {
  background:
    radial-gradient(60rem 28rem at 0% 0%, rgba(176,138,78,.22), transparent 60%),
    radial-gradient(60rem 28rem at 100% 0%, rgba(176,138,78,.18), transparent 60%),
    linear-gradient(180deg, #F3EBDD 0%, #F7F2E8 55%, #FFFFFF 100%);
}
.bd-landing .bd-grid-fade {
  -webkit-mask-image: radial-gradient(ellipse at top, #000 30%, transparent 75%);
  mask-image: radial-gradient(ellipse at top, #000 30%, transparent 75%);
}
/* Solid tinted band: crisp edges between sections */
.bd-landing .bd-band {
  background: var(--surface-soft);
  border-block: 1px solid var(--border);
}

/* Cards, tiles, steps */
.bd-landing .bd-ring-card {
  border: 1px solid transparent;
  background:
    linear-gradient(180deg, var(--primary-soft) 0%, #FFFFFF 45%) padding-box,
    linear-gradient(180deg, #B8935A 0%, #E9DCC0 100%) border-box;
  box-shadow: 0 0 0 6px rgba(140,107,56,.09), 0 28px 56px rgba(140,107,56,.20);
}
.bd-landing .bd-tile {
  background: linear-gradient(180deg, #FFFFFF 0%, var(--primary-soft) 100%);
  border: 1px solid rgba(140,107,56,.2);
}
.bd-landing .bd-step {
  background: linear-gradient(180deg, #FFFFFF 0%, var(--primary-soft) 100%);
}
.bd-landing .bd-cta-card {
  background: linear-gradient(135deg, #EFE3CC 0%, var(--primary-soft) 45%, var(--surface-soft) 100%);
}

/* Hover lift for cards */
.bd-landing .bd-card-hover {
  transition: transform .25s ease, box-shadow .25s ease, border-color .25s ease;
}
@media (hover: hover) {
  .bd-landing .bd-card-hover:hover {
    transform: translateY(-4px);
    border-color: rgba(140,107,56,.45);
    box-shadow: 0 16px 36px rgba(30,42,50,.08);
  }
}

/* Scroll reveal (applied to wrappers, never to elements that also use bd-card-hover) */
.bd-landing [data-reveal] {
  opacity: 0;
  transform: translateY(16px);
  transition: opacity .6s ease, transform .6s ease;
}
.bd-landing [data-reveal].is-visible { opacity: 1; transform: none; }

/* Accessibility */
.bd-landing :focus-visible { outline: 2px solid #8C6B38; outline-offset: 3px; border-radius: 8px; }
@media (prefers-reduced-motion: reduce) {
  .bd-landing .bd-rise { animation: none !important; opacity: 1 !important; transform: none !important; }
  .bd-landing .animate-ping { animation: none !important; }
  .bd-landing [data-reveal] { opacity: 1 !important; transform: none !important; transition: none !important; }
  .bd-landing .bd-card-hover:hover { transform: none; }
}
`;

/* ------------------------------ Content ------------------------------ */

const navItems = [
  { label: 'Features', href: '#features' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
];

const heroBenefits = ['Turn accepted quotations into projects', 'Track expenses and supplier payments', 'Separate access for your team, customers and investors'];

const workflowSteps = [
  { label: 'Quotation', detail: 'Prepare BOQ and PDF', icon: FileText },
  { label: 'Project', detail: 'Update site progress', icon: FolderKanban },
  { label: 'Expenses', detail: 'Bills and purchase orders', icon: ReceiptText },
  { label: 'Payments', detail: 'Receipts and supplier payments', icon: IndianRupee },
  { label: 'Reports', detail: 'Check pending payments', icon: BarChart3 },
];

const steps = [
  { step: '01', title: 'Add your company details', description: 'Enter your company profile and contacts, so your documents and projects start with the right details.' },
  { step: '02', title: 'Create a quotation or project', description: 'Prepare a quotation and create a project from it once accepted, or start a project directly.' },
  { step: '03', title: 'Update work and record payments', description: 'Update site progress, add expenses and purchase orders, and record customer receipts and supplier payments.' },
  { step: '04', title: 'Check pending payments', description: 'Open the dashboard or reports to see payments pending from customers and payments due to suppliers.' },
];

const freePlanFeatures = [
  '1 company',
  'Up to 3 quotations per month',
  'Up to 2 users',
  'Up to 2 active projects',
  'Essential projects and financial tracking',
];

// Paid plans are shown as waitlist-only until billing opens. Set this to false to hide their cards and prices again.
const SHOW_PAID_PLANS = true;

const paidPlans = [
  {
    name: 'Builder',
    audience: 'For individual builders and small contractors',
    monthlyPrice: '₹499',
    annualPrice: '₹4,999',
    annualEquivalent: '₹417/month',
    annualSaving: '₹989',
    includes: null,
    recommended: true,
    features: [
      'Unlimited quotations',
      '10 active projects',
      '3 team users',
      'Project stages and documents',
      'Purchase orders and material receipts',
      'Invoices and payment adjustment',
      'Supplier due tracking',
      'Project and company reports',
    ],
  },
  {
    name: 'Construction Team',
    audience: 'For builders with office staff and site teams',
    monthlyPrice: '₹999',
    annualPrice: '₹9,999',
    annualEquivalent: '₹833/month',
    annualSaving: '₹1,989',
    includes: 'Builder',
    recommended: false,
    features: [
      'Unlimited active projects',
      '8 team users',
      'Customer and investor project access',
      'Team and access controls',
      'Advanced project and financial reports',
      'Priority support',
    ],
  },
];

const faqs = [
  { question: 'Which construction businesses can use BuilderDocs?', answer: 'BuilderDocs is built for individual house contractors, apartment developers, civil contractors, material suppliers and small construction teams.' },
  { question: 'Can I convert a quotation into a project?', answer: 'Yes. An accepted quotation can be used to create a project with stages ready for execution tracking.' },
  { question: 'Can I track project costs and payments?', answer: 'Yes. You can record project expenses, supplier bills and payments, customer receipts, invoices, and pending balances.' },
  { question: 'Can customers or investors see project information?', answer: 'Yes. You can give accepted customers and active investors access to their own project. For investors, you choose whether they can see financial details and client receipts.' },
  { question: 'Can I manage apartment bookings?', answer: 'Yes. BuilderDocs supports apartment and flat projects, with units, flat bookings, agreement values and pending balances.' },
  { question: 'What does the free plan include?', answer: 'The free plan includes one company, up to three quotations per month, up to two users, and up to two active projects.' },
  { question: 'Are paid plans available now?', answer: SHOW_PAID_PLANS ? 'Not yet. Paid plans are not available for purchase. Join the waitlist to be notified when billing opens. The free plan is available now.' : 'Not yet. Paid plans are not available for purchase. The free plan is available now.' },
  { question: 'Can I move my existing data?', answer: 'There is no one-click import yet. You can enter your existing records through projects, quotations, finances and contacts.' },
];

const solutionPoints = [
  { title: 'What customers owe you', description: 'See pending payments from customers and which invoices are overdue.' },
  { title: 'What you owe suppliers', description: 'See payments due to suppliers and which bills are overdue.' },
  { title: 'Money received and paid', description: 'Track the money received and paid on your projects.' },
];

const features = [
  { icon: FolderKanban, title: 'Keep every site on track', description: 'Create projects with stages and planned dates, post progress updates and keep project documents together.' },
  { icon: FileText, title: 'Quotations and invoices', description: 'Make itemised BOQ quotations as PDFs, with taxes and discounts. Issue invoices and match receipts to them.' },
  { icon: ReceiptText, title: 'Know where your money goes', description: 'Record project expenses, supplier bills and payments, and customer receipts.' },
  { icon: PackageCheck, title: 'Purchase and receive materials', description: 'Raise purchase orders and record materials received, accepted or rejected.' },
  { icon: BarChart3, title: 'Reports when you need them', description: 'Check project value, invoiced amounts, payments received, expenses and budgets.' },
  { icon: ShieldCheck, title: 'Keep customers and investors informed', description: 'Give accepted customers and active investors access to their own project. For investors, you choose whether they see financial details and client receipts.' },
];

const businessTypes = [
  { icon: Home, title: 'Individual House Contractors', workflow: 'Make quotations, turn accepted work into projects, and track expenses and customer payments.' },
  { icon: Building2, title: 'Apartment Developers', workflow: 'Plan projects and units, track stage progress, and manage flat bookings and payments.' },
  { icon: HardHat, title: 'Civil Contractors', workflow: 'Manage several sites, supplier bills, materials and expenses in one place.' },
  { icon: Truck, title: 'Material Suppliers', workflow: 'Track quotations, purchases, customer receipts and pending payments from customers.' },
];

/* --------------------------- Small helpers --------------------------- */

function SectionHead({ title, description }: { title: ReactNode; description?: string }) {
  return (
    <div data-reveal className="mx-auto max-w-3xl text-center">
      <h2 className="bd-head text-balance text-3xl font-extrabold tracking-[-0.035em] text-[var(--text)] sm:text-4xl">{title}</h2>
      {description && <p className="mx-auto mt-3 max-w-2xl text-base leading-7 text-[var(--text-secondary)]">{description}</p>}
    </div>
  );
}

/** Icon in a soft gradient tile — one consistent treatment across the page. */
function IconTile({ icon: Icon, size = 'md' }: { icon: typeof Files; size?: 'md' | 'lg' }) {
  const box = size === 'lg' ? 'h-12 w-12 rounded-2xl' : 'h-11 w-11 rounded-xl';
  const glyph = size === 'lg' ? 'h-6 w-6' : 'h-5 w-5';
  return (
    <div className={`bd-tile flex shrink-0 items-center justify-center text-[var(--primary)] ${box}`}>
      <Icon className={glyph} strokeWidth={2} aria-hidden />
    </div>
  );
}

/* ------------------------- Dashboard mockups ------------------------- */

/** Hero preview: mirrors the real dashboard sections with one set of consistent sample figures.
 *  Customers: ₹48.2L invoiced − ₹26.4L paid = ₹21.8L (the three projects below add up to it).
 *  Suppliers: ₹21.6L billed − ₹16.8L paid = ₹4.8L.  Cash: ₹26.4L in − ₹16.8L out = ₹9.6L. */
function HeroDashboardPreview() {
  const money = [
    { label: 'Customers', value: '₹21.8L', caption: 'Pending from customers', chip: '₹8L overdue · 2 invoices', chipTone: 'danger', sum: ['₹48.2L', 'invoiced', '₹26.4L', 'paid'] },
    { label: 'Suppliers', value: '₹4.8L', caption: 'Pending to suppliers', chip: null, chipTone: 'danger', sum: ['₹21.6L', 'billed', '₹16.8L', 'paid'] },
    { label: 'Cash', value: '₹9.6L', caption: 'Cash in – cash out', chip: 'Project cash only', chipTone: 'neutral', sum: ['₹26.4L', 'received', '₹16.8L', 'paid out'] },
  ] as const;
  const attention = [
    { tone: 'bg-[var(--danger)]', lead: '2 customer invoices', rest: 'are overdue', detail: '₹8L overdue' },
    { tone: 'bg-[var(--warning)]', lead: 'Sai Residency, Block B', rest: 'is past its expected completion date', detail: null },
  ];
  const activity = [
    { kind: 'Invoice issued', title: 'Green Valley Residency', amount: '₹9L' },
    { kind: 'Payment received', title: 'Green Valley Residency', amount: '₹2.5L' },
    { kind: 'Expense bill', title: 'Lakshmi Villa', amount: '₹1.2L' },
  ];
  const projects = [
    { name: 'Green Valley Residency', percent: 62, pending: '₹12.4L', done: false },
    { name: 'Sai Residency, Block B', percent: 84, pending: '₹6.1L', done: false },
    { name: 'Lakshmi Villa', percent: 28, pending: '₹3.3L', done: false },
  ];
  const card = 'rounded-xl border border-[var(--border)] bg-white';
  const cardTitle = 'text-xs font-bold text-[var(--text)]';

  return (
    <div role="img" aria-label="BuilderDocs dashboard preview with sample data" className="relative overflow-hidden rounded-[20px] rounded-b-none border border-b-0 border-[var(--border)] bg-white shadow-[var(--shadow-pop)]">
      <div className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3">
        <BrandLogo size="sm" onDark={false} />
        <span className="ml-auto whitespace-nowrap rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]"><span className="hidden sm:inline">Dashboard · </span>Sample data</span>
      </div>

      <div className="space-y-3 bg-[var(--surface-alt)] p-3 sm:p-4">
        {/* Customers / Suppliers / Cash */}
        <div className="grid gap-3 sm:grid-cols-3">
          {money.map((m) => (
            <div key={m.label} className={`${card} p-3.5`}>
              <p className="text-[10px] font-bold uppercase tracking-[0.07em] text-[var(--text-secondary)]">{m.label}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-[var(--text)]">{m.value}</p>
              <p className="text-xs font-semibold text-[var(--text)]">{m.caption}</p>
              <p className="mt-2 flex min-h-[22px] items-center">
                {m.chip && (
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${m.chipTone === 'danger' ? 'bg-[var(--danger-soft)] text-[var(--danger-fg)]' : 'bg-[var(--surface-soft)] text-[var(--text-secondary)]'}`}>{m.chip}</span>
                )}
              </p>
              <p className="mt-1 rounded-lg bg-[var(--surface-soft)] px-2.5 py-1.5 text-[10px] text-[var(--text-secondary)]">
                <b className="font-bold tabular-nums text-[var(--text)]">{m.sum[0]}</b> {m.sum[1]} – <b className="font-bold tabular-nums text-[var(--text)]">{m.sum[2]}</b> {m.sum[3]}
              </p>
            </div>
          ))}
        </div>

        {/* Needs attention + Recent activity */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={card}>
            <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-2.5">
              <p className={cardTitle}>Needs attention</p>
              <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--warning-fg)]">{attention.length}</span>
            </div>
            <ul className="divide-y divide-[#EFEBE2]">
              {attention.map((a) => (
                <li key={a.lead} className="flex items-start gap-2.5 px-3.5 py-2.5 text-xs">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${a.tone}`} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-[var(--text-secondary)]"><b className="font-semibold text-[var(--text)]">{a.lead}</b> {a.rest}</span>
                    {a.detail && <span className="block text-[10px] text-[var(--text-secondary)]">{a.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className={`${card} hidden sm:block`}>
            <div className="border-b border-[var(--border)] px-3.5 py-2.5">
              <p className={cardTitle}>Recent activity</p>
            </div>
            <ul className="divide-y divide-[#EFEBE2]">
              {activity.map((a) => (
                <li key={a.kind + a.title} className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs">
                  <span className="min-w-0">
                    <span className="block text-[9px] font-bold uppercase tracking-[0.07em] text-[var(--text-secondary)]">{a.kind}</span>
                    <span className="block truncate font-semibold text-[var(--text)]">{a.title}</span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-[var(--text)]">{a.amount}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Projects */}
        <div className={card}>
          <div className="border-b border-[var(--border)] px-3.5 py-2.5">
            <p className={cardTitle}>Projects</p>
          </div>
          <div className="hidden grid-cols-[1fr_140px_110px] gap-3 border-b border-[#EFEBE2] bg-[var(--surface-soft)] px-3.5 py-1.5 text-[10px] font-semibold text-[var(--text-secondary)] sm:grid">
            <span>Project</span><span>Progress</span><span className="text-right">Pending before advances</span>
          </div>
          <ul className="divide-y divide-[#EFEBE2]">
            {projects.map((p) => (
              <li key={p.name} className="grid grid-cols-[1fr_auto] items-center gap-3 px-3.5 py-2.5 text-xs sm:grid-cols-[1fr_140px_110px]">
                <span className="truncate font-semibold text-[var(--text)]">{p.name}</span>
                <span className="flex items-center gap-2 sm:order-none">
                  <span className="hidden h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-muted)] sm:block" aria-hidden>
                    <span className="block h-full rounded-full bg-[linear-gradient(90deg,#B8935A,#8C6B38)]" style={{ width: `${p.percent}%` }} />
                  </span>
                  <span className="w-8 text-right text-[10px] font-bold tabular-nums text-[var(--text)]">{p.percent}%</span>
                </span>
                <span className="hidden text-right font-bold tabular-nums text-[var(--warning-fg)] sm:block">{p.pending}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** Same sample figures as the hero preview: ₹48.2L invoiced − ₹26.4L received = ₹21.8L pending from customers;
 *  ₹21.6L billed − ₹16.8L paid = ₹4.8L pending to suppliers; ₹26.4L received − ₹16.8L paid out = ₹9.6L cash. */
function FinancialDashboard() {
  const summaries = [
    { label: 'Customers', value: '₹21.8L', caption: 'Pending from customers', tone: 'text-[var(--warning-fg)]' },
    { label: 'Suppliers', value: '₹4.8L', caption: 'Pending to suppliers', tone: 'text-[var(--text)]' },
    { label: 'Cash', value: '₹9.6L', caption: 'Cash in – cash out', tone: 'text-[var(--success-fg)]' },
  ];
  const chain = [
    ['Invoiced', '₹48.2L', 'text-[var(--text)]'],
    ['Received', '₹26.4L', 'text-[var(--success-fg)]'],
    ['Pending', '₹21.8L', 'text-[var(--warning-fg)]'],
  ];
  const months = [
    ['Jul', 32, 22], ['Aug', 48, 30], ['Sep', 44, 38], ['Oct', 66, 41], ['Nov', 58, 46], ['Dec', 78, 52],
  ] as const;

  return (
    <div className="overflow-hidden rounded-[20px] border border-[var(--border)] bg-white p-3 shadow-[var(--shadow-soft)] sm:p-4">
      <div className="flex items-center justify-between rounded-xl bg-[var(--surface-soft)] px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-[var(--text)]">Dashboard</p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">All projects</p>
        </div>
        <span className="rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)]">Sample data</span>
      </div>

      <div className="grid gap-3 pt-3 sm:grid-cols-3">
        {summaries.map((m) => (
          <div key={m.label} className="rounded-xl bg-[var(--surface-soft)] p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.07em] text-[var(--text-secondary)]">{m.label}</p>
            <p className={`mt-1 text-2xl font-extrabold tabular-nums tracking-tight ${m.tone}`}>{m.value}</p>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{m.caption}</p>
          </div>
        ))}
      </div>

      {/* Invoiced − received = pending, shown as three separate amounts */}
      <div className="mt-3 flex items-stretch gap-2 rounded-xl border border-[var(--border)] p-3 text-center">
        {chain.map(([label, value, tone], index) => (
          <div key={label} className="flex flex-1 items-center gap-2">
            {index > 0 && <span className="text-sm font-bold text-[var(--text-secondary)]" aria-hidden>{index === 1 ? '−' : '='}</span>}
            <div className="flex-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.07em] text-[var(--text-secondary)]">{label}</p>
              <p className={`text-base font-extrabold tabular-nums ${tone}`}>{value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 rounded-xl bg-[var(--surface-soft)] p-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-[var(--text)]">Monthly income &amp; expenses</p>
          <p className="flex items-center gap-3 text-[10px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[var(--chart-2)]" />Income</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[var(--chart-3)]" />Expenses</span>
          </p>
        </div>
        <div className="mt-4 flex h-24 items-end gap-3" aria-hidden>
          {months.map(([month, income, expense]) => (
            <div key={month} className="flex h-full flex-1 items-end gap-0.5">
              <div className="flex-1 rounded-t-sm bg-[var(--chart-2)]" style={{ height: `${income}%` }} />
              <div className="flex-1 rounded-t-sm bg-[var(--chart-3)]" style={{ height: `${expense}%` }} />
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex gap-3 text-center text-[10px] text-[var(--text-secondary)]" aria-hidden>
          {months.map(([month]) => <span key={month} className="flex-1">{month}</span>)}
        </div>
      </div>
    </div>
  );
}

/** Sample quotation shown in the closing section. Arithmetic: 1,63,200 + 4,86,000 + 88,200 = 7,37,400; GST 18% = 1,32,732; total 8,70,132. */
function QuotationPreview({ className = '' }: { className?: string }) {
  const lines = [
    ['RCC footing, M20', '24 cum', '₹6,800', '₹1,63,200'],
    ['Brick masonry, 230 mm', '90 cum', '₹5,400', '₹4,86,000'],
    ['Plastering, 12 mm', '420 sqm', '₹210', '₹88,200'],
  ];
  return (
    <div role="img" aria-label="Sample BOQ quotation" className={`overflow-hidden rounded-[20px] border border-[var(--border)] bg-white shadow-[var(--shadow-pop)] ${className}`}>
      <div className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3">
        <BrandLogo size="sm" onDark={false} />
        <span className="ml-auto whitespace-nowrap rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]"><span className="hidden sm:inline">Quotation · </span>Sample</span>
      </div>
      <div className="bg-[var(--surface-alt)] p-3 sm:p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-[var(--text)]">Green Valley Residency</p>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Bill of quantities</p>
          </div>
          <span className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--primary)]">PDF</span>
        </div>
        <div className="mt-3 rounded-xl border border-[var(--border)] bg-white">
          <div className="grid grid-cols-[1fr_auto] gap-3 border-b border-[#EFEBE2] bg-[var(--surface-soft)] px-3.5 py-1.5 text-[10px] font-semibold text-[var(--text-secondary)] sm:grid-cols-[1fr_64px_56px_80px]">
            <span>Item</span><span className="hidden sm:block">Qty</span><span className="hidden sm:block">Rate</span><span className="text-right">Amount</span>
          </div>
          <ul className="divide-y divide-[#EFEBE2]">
            {lines.map(([item, qty, rate, amount]) => (
              <li key={item} className="grid grid-cols-[1fr_auto] items-center gap-3 px-3.5 py-2 text-xs sm:grid-cols-[1fr_64px_56px_80px]">
                <span className="truncate font-semibold text-[var(--text)]">{item}</span>
                <span className="hidden tabular-nums text-[var(--text-secondary)] sm:block">{qty}</span>
                <span className="hidden tabular-nums text-[var(--text-secondary)] sm:block">{rate}</span>
                <span className="text-right font-bold tabular-nums text-[var(--text)]">{amount}</span>
              </li>
            ))}
          </ul>
          <dl className="space-y-1 border-t border-[var(--border)] px-3.5 py-2.5 text-xs">
            <div className="flex justify-between text-[var(--text-secondary)]"><dt>Subtotal</dt><dd className="tabular-nums">₹7,37,400</dd></div>
            <div className="flex justify-between text-[var(--text-secondary)]"><dt>GST 18%</dt><dd className="tabular-nums">₹1,32,732</dd></div>
            <div className="flex justify-between border-t border-[#EFEBE2] pt-1.5 text-sm font-extrabold text-[var(--text)]"><dt>Total</dt><dd className="tabular-nums">₹8,70,132</dd></div>
          </dl>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- Page -------------------------------- */

export default function LandingPage() {
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState('');

  /* Header state, active nav item, resize + Escape handling */
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024) setMobileMenuOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();

    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) setActive(`#${e.target.id}`);
        else setActive((current) => (current === `#${e.target.id}` ? '' : current));
      }),
      { rootMargin: '-45% 0px -50% 0px' },
    );
    navItems.forEach((n) => {
      const el = document.querySelector(n.href);
      if (el) io.observe(el);
    });

    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', onScroll);
      io.disconnect();
    };
  }, []);

  /* Scroll reveal for elements marked with data-reveal */
  useEffect(() => {
    const els = document.querySelectorAll('.bd-landing [data-reveal]');
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('is-visible');
          io.unobserve(e.target);
        }
      }),
      { rootMargin: '0px 0px -10% 0px', threshold: 0.1 },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const goToSignup = () => navigate('/login?mode=register');
  const goToLogin = () => navigate('/login');
  // Only used while paid plans are shown. The sign-up page keeps the chosen plan name through to company setup.
  const joinWaitlist = (plan: string) => navigate(`/login?mode=register&plan=${encodeURIComponent(plan)}`);

  const scrollToSection = (href: string) => {
    const el = document.querySelector(href);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setMobileMenuOpen(false);
  };

  return (
    <div className="bd-landing min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <style>{landingStyles}</style>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[var(--text)] focus:shadow-lg">Skip to main content</a>

      {/* ------------------------------ Header ------------------------------ */}
      <header className={`sticky top-0 z-40 border-b bg-white/90 backdrop-blur-xl transition-shadow ${scrolled ? 'border-[var(--border)] shadow-[0_6px_24px_rgba(30,42,50,0.06)]' : 'border-transparent'}`}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
          <button type="button" onClick={() => navigate('/')} className="text-left" aria-label="BuilderDocs home">
            <BrandLogo size="sm" onDark={false} />
          </button>

          <nav className="hidden items-center gap-8 lg:flex" aria-label="Main navigation">
            {navItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => scrollToSection(item.href)}
                className={`relative py-1 text-sm font-medium transition hover:text-[var(--text)] ${active === item.href ? 'text-[var(--text)]' : 'text-[var(--text-secondary)]'}`}
              >
                {item.label}
                <span className={`absolute -bottom-1 left-0 h-0.5 rounded-full bg-[var(--primary)] transition-all duration-200 ${active === item.href ? 'w-full' : 'w-0'}`} />
              </button>
            ))}
          </nav>

          <div className="hidden items-center gap-3 lg:flex">
            <AppButton variant="secondary" onClick={goToLogin} className="bd-btn-ghost !rounded-full border-[var(--border)] px-4 py-2.5 text-sm">Sign In</AppButton>
            <AppButton onClick={goToSignup} className="bd-btn-gold !rounded-full px-4 py-2.5 text-sm">Get Started Free</AppButton>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-white text-[var(--text)] lg:hidden"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-[var(--border)] bg-white lg:hidden">
            <nav className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 sm:px-6" aria-label="Mobile navigation">
              {navItems.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => scrollToSection(item.href)}
                  className="rounded-xl px-3 py-2 text-left text-sm font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg)] hover:text-[var(--text)]"
                >
                  {item.label}
                </button>
              ))}
              <div className="mt-2 grid gap-2 pt-2">
                <AppButton variant="secondary" onClick={goToLogin} className="bd-btn-ghost w-full justify-center">Sign In</AppButton>
                <AppButton onClick={goToSignup} className="bd-btn-gold w-full justify-center">Get Started Free</AppButton>
              </div>
            </nav>
          </div>
        )}
      </header>

      <main id="main-content">
        {/* ------------------------------- Hero ------------------------------- */}
        <section className="bd-hero-wash relative isolate overflow-hidden pt-10 sm:pt-12">
          <div className="bd-grid bd-grid-fade pointer-events-none absolute inset-0 -z-10" aria-hidden />

          <div className="mx-auto max-w-4xl px-4 text-center sm:px-6">
            <div className="bd-rise inline-flex items-center gap-2 rounded-full border border-[#D8D2C4] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--primary)] shadow-sm">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--primary)] opacity-40" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--primary)]" />
              </span>
              Construction business management
            </div>

            <h1 className="bd-head bd-rise bd-d1 mt-4 text-4xl font-extrabold leading-[1.15] tracking-[-0.04em] sm:text-5xl xl:text-[3.5rem]">
              <span className="bd-text-fade block">Manage Your Construction</span>
              <span className="bd-text-gold block">Business in<br className="sm:hidden" /> One Place.</span>
            </h1>

            <p className="bd-rise bd-d2 mx-auto mt-6 max-w-xl text-base leading-7 text-[var(--text-secondary)] sm:text-lg">
              Prepare quotations, turn accepted ones into projects, update site progress, record expenses and payments, and see what customers owe you and what you owe suppliers.
            </p>

            <div className="bd-rise bd-d3 mt-5 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <AppButton onClick={goToSignup} className="bd-btn-gold group !rounded-full px-6 py-3.5 text-sm">
                Get Started Free
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </AppButton>
              <AppButton variant="secondary" onClick={() => scrollToSection('#how-it-works')} className="bd-btn-ghost !rounded-full px-6 py-3.5 text-sm">
                See How It Works
              </AppButton>
            </div>

            <p className="bd-rise bd-d3 mt-3 text-xs text-[var(--text-secondary)]">Free plan available. No credit card required.</p>

            <ul className="bd-rise bd-d3 mx-auto mt-5 flex max-w-3xl flex-col items-center gap-x-6 gap-y-2 sm:flex-row sm:flex-wrap sm:justify-center">
              {heroBenefits.map((benefit) => (
                <li key={benefit} className="flex items-center gap-2 text-sm text-[var(--text-secondary)] sm:whitespace-nowrap">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--success-fg)]" />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Dashboard floats on a blurred gold glow; cropped to flow into the next section */}
          <div className="bd-rise bd-d4 relative mx-auto mt-10 max-w-5xl px-4 sm:px-6 lg:mt-16">
            <div className="pointer-events-none absolute -inset-x-6 top-6 bottom-0 -z-10 rounded-[48px] bg-[radial-gradient(ellipse_at_center,rgba(176,138,78,0.28),transparent_70%)] blur-3xl" aria-hidden />

            <div className="max-h-[440px] overflow-hidden sm:max-h-[624px]">
              <HeroDashboardPreview />
            </div>
            <div className="pointer-events-none absolute inset-x-4 bottom-0 h-24 bg-gradient-to-t from-white to-transparent sm:inset-x-6 sm:h-16" aria-hidden />
            <p className="absolute inset-x-0 bottom-1 z-10 text-center text-[11px] text-[var(--text-secondary)]">Illustrative preview with sample data</p>
          </div>
        </section>

        {/* ------------------------ Workflow snapshot ------------------------ */}
        <section className="bg-white pb-5 pt-7 sm:pb-7">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <p className="mb-6 text-center text-xs font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">From quotation to project completion</p>
            <ol className="mx-auto grid max-w-4xl gap-5 sm:flex sm:gap-0">
              {workflowSteps.map(({ label, detail, icon: Icon }, index) => {
                const last = index === workflowSteps.length - 1;
                return (
                  <li key={label} className="relative flex items-start gap-4 sm:flex-1 sm:flex-col sm:items-center sm:gap-2.5 sm:text-center">
                    {/* connector: vertical on phones, horizontal from sm up */}
                    {!last && <span className="absolute left-[21px] top-12 h-[calc(100%-1rem)] w-px bg-[linear-gradient(180deg,#C9A15B,#E5DCC8)] sm:left-[calc(50%+30px)] sm:right-[calc(-50%+30px)] sm:top-[21px] sm:h-px sm:w-auto sm:bg-[linear-gradient(90deg,#C9A15B,#E5DCC8)]" aria-hidden />}
                    <span className="bd-step relative z-10 flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--accent-light)] text-[var(--primary)] shadow-sm">
                      <Icon className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
                      <span className="sr-only">Step {index + 1}: </span>
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-[var(--text)]">{label}</span>
                      <span className="mt-0.5 block text-xs leading-4 text-[var(--text-secondary)]">{detail}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* ------------------------------ Problem ----------------------------- */}
        <section className="bg-white py-10 sm:py-14">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHead title="Quotations, bills and payments are easier to manage when they are kept in one place." />
          </div>
        </section>

        {/* ------------------------------ Solution ---------------------------- */}
        <section className="bd-band py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHead
              title="See your business finances clearly"
              description="See what customers owe you, what you owe suppliers, and how much cash you have after payments."
            />

            <div data-reveal className="mt-12 grid items-center gap-10 lg:grid-cols-[1.05fr_.95fr]">
              <div>
                <FinancialDashboard />
                <p className="mt-3 text-center text-xs leading-5 text-[var(--text-secondary)]">Invoiced, received and pending amounts are always shown separately.</p>
              </div>

              <ul className="divide-y divide-[var(--border)]">
                {solutionPoints.map(({ title, description }) => (
                  <li key={title} className="flex items-start gap-4 py-5 first:pt-0 last:pb-0">
                    <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[var(--success-fg)]" strokeWidth={2} aria-hidden />
                    <div>
                      <h3 className="bd-head font-bold text-[var(--text)]">{title}</h3>
                      <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">{description}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <p className="mt-8 text-center text-xs leading-5 text-[var(--text-secondary)]">
              Figures come from the records you enter in BuilderDocs. They do not replace your accounts or bank statements.
            </p>
          </div>
        </section>

        {/* ------------------------------ Features ---------------------------- */}
        <section id="features" className="scroll-mt-20 bg-white py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHead
              title="Everything you need to run your construction business"
              description="Manage your work, your money and your people in one place."
            />

            <div data-reveal className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {features.map(({ icon, title, description }) => (
                <article key={title} className="bd-card-hover rounded-2xl border border-[var(--border)] bg-white p-6">
                  <IconTile icon={icon} />
                  <h3 className="bd-head mt-5 text-lg font-bold tracking-[-0.02em] text-[var(--text)]">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ----------------------------- Who it's for ------------------------- */}
        <section className="bd-band py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHead
              title="Workflows for real construction teams"
              description="BuilderDocs works for different kinds of construction businesses."
            />

            <div data-reveal className="mt-12 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
              {businessTypes.map(({ icon, title, workflow }) => (
                <div key={title}>
                  <IconTile icon={icon} size="lg" />
                  <h3 className="bd-head mt-5 font-bold text-[var(--text)]">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{workflow}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------- How it works -------------------------- */}
        <section id="how-it-works" className="scroll-mt-20 bg-white py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHead title="Get started in four simple steps" />

            <div data-reveal className="relative mt-12">
              <div className="absolute left-0 right-0 top-[22px] hidden h-px bg-[linear-gradient(90deg,transparent,#D8D2C4_10%,#D8D2C4_90%,transparent)] xl:block" aria-hidden />
              <div className="grid gap-8 md:grid-cols-2 xl:grid-cols-4">
                {steps.map(({ step, title, description }) => (
                  <div key={step} className="relative">
                    <div className="bd-step relative z-10 flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#D8D2C4] text-sm font-bold text-[var(--primary)] shadow-sm">
                      {step}
                    </div>
                    <h3 className="bd-head mt-4 text-lg font-bold leading-snug text-[var(--text)]">{title}</h3>
                    <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{description}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------ Pricing ----------------------------- */}
        <section id="pricing" className="bd-band scroll-mt-20 py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHead
              title="Simple Plans. Built for Builders."
              description={SHOW_PAID_PLANS ? 'Start free today. Paid plans are not open yet, so join the waitlist to hear when billing opens.' : 'Start free. No credit card required.'}
            />

            <div data-reveal className={SHOW_PAID_PLANS ? 'mx-auto mt-12 grid max-w-md items-stretch gap-5 lg:max-w-none lg:grid-cols-3' : 'mx-auto mt-12 grid max-w-md items-stretch gap-5'}>
              {/* Free */}
              <div className="flex flex-col rounded-3xl border border-[var(--border)] bg-white p-6 sm:p-8">
                <p className="bd-head text-sm font-bold text-[var(--primary)]">Free</p>
                <p className="mt-4 text-4xl font-extrabold text-[var(--text)]">₹0 <span className="text-base font-medium text-[var(--text-secondary)]">/ month</span></p>
                <p className="mt-3 text-sm text-[var(--text-secondary)]">For builders trying BuilderDocs.</p>
                <ul className="mt-6 flex-1 space-y-3">
                  {freePlanFeatures.map((feature) => (
                    <li key={feature} className="flex items-start gap-3 text-sm leading-6 text-[var(--text-secondary)]">
                      <Check className="mt-1 h-4 w-4 shrink-0 text-[var(--success-fg)]" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
                <AppButton variant="secondary" onClick={goToSignup} className="bd-btn-ghost mt-6 w-full justify-center !rounded-full">Get Started Free</AppButton>
                <p className="mt-3 text-center text-xs text-[var(--text-secondary)]">No credit card required.</p>
              </div>

              {/* Paid plans */}
              {SHOW_PAID_PLANS && paidPlans.map((plan) => (
                <div
                  key={plan.name}
                  className={`flex flex-col rounded-3xl p-6 sm:p-8 ${plan.recommended ? 'bd-ring-card lg:-my-3 lg:py-11' : 'bd-card-hover border border-[var(--border)] bg-white'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="bd-head text-sm font-bold text-[var(--primary)]">{plan.name}</p>
                    {plan.recommended && <span className="rounded-full bg-[var(--primary)] px-3 py-1 text-xs font-semibold text-white">Most popular</span>}
                  </div>
                  <p className="mt-4 text-4xl font-extrabold text-[var(--text)]">{plan.monthlyPrice} <span className="text-base font-medium text-[var(--text-secondary)]">/ month</span></p>
                  <p className="mt-2 text-sm font-semibold text-[var(--text)]">or {plan.annualPrice} / year</p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">Equivalent to {plan.annualEquivalent}</p>
                  <p className="mt-1 text-xs font-semibold text-[var(--success-fg)]">Save {plan.annualSaving} a year</p>
                  <p className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">{plan.audience}</p>
                  {plan.includes && <p className="mt-6 text-sm font-semibold text-[var(--text)]">Everything in {plan.includes}, plus:</p>}
                  <ul className={`${plan.includes ? 'mt-3' : 'mt-6'} flex-1 space-y-3`}>
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-3 text-sm leading-6 text-[var(--text-secondary)]">
                        <Check className="mt-1 h-4 w-4 shrink-0 text-[var(--success-fg)]" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                  {plan.recommended ? (
                    <AppButton onClick={() => joinWaitlist(plan.name)} className="bd-btn-gold mt-6 w-full justify-center !rounded-full">Join waitlist</AppButton>
                  ) : (
                    <AppButton variant="secondary" onClick={() => joinWaitlist(plan.name)} className="bd-btn-ghost mt-6 w-full justify-center !rounded-full">Join waitlist</AppButton>
                  )}
                  <p className="mt-3 text-center text-xs text-[var(--text-secondary)]">Get notified when billing opens.</p>
                </div>
              ))}
            </div>

            <p className="mt-8 text-center text-xs leading-5 text-[var(--text-secondary)]">
              {SHOW_PAID_PLANS ? 'Annual savings compare the yearly price with 12 months at the monthly price. Paid plans are not available yet, and billing has not opened.' : 'Paid plans are not available yet.'}
            </p>
          </div>
        </section>

        {/* -------------------------------- FAQ ------------------------------- */}
        <section id="faq" className="scroll-mt-20 bg-white py-14 sm:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
            <SectionHead title="Everything you need to know" />

            <div data-reveal className="mt-10 divide-y divide-[var(--border)] border-y border-[var(--border)]">
              {faqs.map(({ question, answer }, index) => {
                const isOpen = openFaq === index;

                return (
                  <div key={question}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : index)}
                      className="-mx-3 flex w-[calc(100%+1.5rem)] items-center justify-between gap-4 rounded-lg px-3 py-4 text-left transition-colors hover:bg-[var(--surface-soft)]"
                      aria-expanded={isOpen}
                      aria-controls={`faq-panel-${index}`}
                    >
                      <span className="text-base font-medium text-[var(--text)]">{question}</span>
                      <ChevronDown className={`h-5 w-5 shrink-0 text-[var(--text-secondary)] transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
                    </button>

                    <div
                      id={`faq-panel-${index}`}
                      role="region"
                      className={`grid transition-[grid-template-rows] duration-300 ease-out ${isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
                    >
                      <div className="overflow-hidden">
                        <p className="pb-5 pr-8 text-sm leading-6 text-[var(--text-secondary)]">{answer}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ----------------------------- Closing CTA -------------------------- */}
        <section className="bg-white pb-14 sm:pb-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div data-reveal className="bd-cta-card relative overflow-hidden rounded-[28px] border border-[var(--border)]">
              <div className="pointer-events-none absolute -right-10 bottom-0 h-72 w-[32rem] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(176,138,78,0.35),transparent_70%)] blur-3xl" aria-hidden />

              <div className="relative grid items-center gap-8 px-6 pt-8 sm:px-10 sm:pt-10 lg:grid-cols-[1fr_1.1fr] lg:pr-0">
                <div className="pb-2 lg:pb-10">
                  <h2 className="bd-head text-balance text-3xl font-extrabold tracking-[-0.035em] text-[var(--text)] sm:text-4xl">
                    Ready to try it on your next project?
                  </h2>
                  <p className="mt-4 max-w-md text-base leading-7 text-[var(--text-secondary)]">
                    Create a free account, add your first project and see what customers owe you. No credit card required.
                  </p>
                  <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                    <AppButton onClick={goToSignup} className="bd-btn-gold group !rounded-full px-6 py-3.5 text-sm">
                      Get Started Free
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                    </AppButton>
                    <AppButton variant="secondary" onClick={() => scrollToSection('#features')} className="bd-btn-ghost !rounded-full px-6 py-3.5 text-sm">
                      Explore Features
                    </AppButton>
                  </div>
                </div>

                {/* Mock runs off the card edge — no extra frame */}
                <div className="self-end">
                  <QuotationPreview className="rounded-b-none border-b-0 lg:rounded-r-none lg:border-r-0" />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ------------------------------ Footer ------------------------------ */}
      <footer className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.3fr] lg:px-8">
          <div>
            <BrandLogo size="sm" onDark={false} />
            <p className="mt-3 max-w-xs text-sm leading-6 text-[var(--text-secondary)]">
              Construction business management for quotations, projects, expenses, and payments.
            </p>
          </div>

          <div>
            <p className="bd-head text-sm font-bold text-[var(--text)]">Product</p>
            <ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
              {navItems.map((item) => (
                <li key={item.label}>
                  <button type="button" onClick={() => scrollToSection(item.href)} className="inline-flex min-h-[40px] items-center transition hover:text-[var(--text)] sm:min-h-0">{item.label}</button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="bd-head text-sm font-bold text-[var(--text)]">Account</p>
            <ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
              <li><button type="button" onClick={goToLogin} className="inline-flex min-h-[40px] items-center transition hover:text-[var(--text)] sm:min-h-0">Sign In</button></li>
              <li><button type="button" onClick={goToSignup} className="inline-flex min-h-[40px] items-center transition hover:text-[var(--text)] sm:min-h-0">Get Started Free</button></li>
            </ul>
          </div>

          <div>
            <p className="bd-head text-sm font-bold text-[var(--text)]">Get in touch</p>
            <ul className="mt-3 space-y-2.5 text-sm text-[var(--text-secondary)]">
              <li>
                <a href={`mailto:${contact.email}`} className="inline-flex min-h-[40px] items-center gap-2 transition hover:text-[var(--text)] sm:min-h-0">
                  <Mail className="h-4 w-4 shrink-0" aria-hidden /> {contact.email}
                </a>
              </li>
              <li>
                <a href={`https://wa.me/${contact.whatsapp}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[40px] items-center gap-2 transition hover:text-[var(--text)] sm:min-h-0">
                  <MessageCircle className="h-4 w-4 shrink-0" aria-hidden /> WhatsApp us
                </a>
              </li>
              <li className="inline-flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {contact.location}
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-[var(--border)]">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-4 text-xs text-[var(--text-secondary)] sm:flex-row sm:px-6 lg:px-8">
            <p>© {new Date().getFullYear()} BuilderDocs. All rights reserved.</p>
            <div className="flex items-center gap-5">
              <Link to="/privacy" className="inline-flex min-h-[40px] items-center transition hover:text-[var(--text)] sm:min-h-0">Privacy Policy</Link>
              <Link to="/terms" className="inline-flex min-h-[40px] items-center transition hover:text-[var(--text)] sm:min-h-0">Terms of Service</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
