import BrandLogo from '@/components/BrandLogo';
import { AppButton } from '@/components/ui/DesignSystem';
import {
  ArrowRight, BarChart3, BellRing, Building2,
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
@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@600;700;800&display=swap');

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

const heroBenefits = ['Convert approved quotations into projects', 'Track project expenses and supplier balances', 'Separate views for owners, staff, customers, and investors'];

const workflowSteps = [
  { label: 'Quotation' },
  { label: 'Project' },
  { label: 'Expenses' },
  { label: 'Collections' },
  { label: 'Reports' },
];

const steps = [
  { step: '01', title: 'Set up your company and business information', description: 'Configure company profile details and base records so your quotation and project workflows start with clean data.' },
  { step: '02', title: 'Create quotations and projects', description: 'Prepare project quotations, then create projects directly from accepted opportunities or start projects directly.' },
  { step: '03', title: 'Track progress, expenses, and payments', description: 'Monitor stage progress, log project expenses, raise purchase orders, and record customer and supplier payment activity.' },
  { step: '04', title: 'Review financial reports and outstanding balances', description: 'Use dashboard and reports to review collections, expenses, and unpaid balances for informed decisions.' },
];

const freePlanFeatures = [
  '1 company',
  '3 quotations per month',
  '1–2 users',
  '2 active projects',
  'Essential projects and financial tracking',
];

const paidPlans = [
  {
    name: 'Builder',
    audience: 'For individual builders and small contractors',
    monthlyPrice: '₹499',
    annualPrice: '₹4,999',
    annualEquivalent: '₹417/month',
    recommended: true,
    features: [
      'Unlimited quotations',
      '10 active projects',
      '3 team users',
      'Project stages and documents',
      'Purchase orders and material receipts',
      'Invoices and receipt allocation',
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
    recommended: false,
    features: [
      'Unlimited projects and quotations',
      '8 team users',
      'Customer and investor project access',
      'Team and access controls',
      'Advanced project and financial reports',
      'Priority support',
    ],
  },
];

const faqs = [
  { question: 'Which construction businesses can use BuilderDocs?', answer: 'BuilderDocs is built for individual house contractors, apartment developers, civil contractors, and small construction teams.' },
  { question: 'Can I convert a quotation into a project?', answer: 'Yes. An accepted quotation can be used to create a project with stages ready for execution tracking.' },
  { question: 'Can I track project costs and payments?', answer: 'Yes. You can record project expenses, supplier bills and payments, customer receipts, invoices, and outstanding balances.' },
  { question: 'Can customers or investors see project information?', answer: 'Yes. Project owners can share project-scoped access with accepted customers and active investors, subject to available visibility controls.' },
  { question: 'Can I manage apartment bookings?', answer: 'Yes. BuilderDocs supports property-development project units and booking receipt workflows, including agreement values and outstanding balances.' },
  { question: 'What does the free plan include?', answer: 'The free plan includes one company, up to three quotations per month, up to two users, and up to two active projects.' },
  { question: 'Are paid plans available now?', answer: 'Paid plans are not available for purchase yet. Join the waitlist and we will let you know when billing opens.' },
  { question: 'Can I migrate existing data?', answer: 'There is no one-click migration wizard currently. Existing records can be entered through the project, quotation, finance, and contact workflows.' },
];

const solutionPoints = [
  { title: 'Turn quotations into projects', description: 'Convert approved quotations into projects with stages ready to track.' },
  { title: 'Record every expense and payment', description: 'Log project costs, supplier bills, customer receipts, and payment activity.' },
  { title: 'Order and receive materials', description: 'Raise purchase orders and record accepted or rejected material quantities.' },
  { title: 'Share the right project view', description: 'Give customers and investors project-scoped access without exposing unrelated work.' },
];

const features = [
  { icon: FolderKanban, title: 'Projects and stages', description: 'Create projects, track stage progress, planned dates, progress updates, documents, and project status.' },
  { icon: FileText, title: 'Quotations and invoices', description: 'Create itemized BOQ quotations, generate PDFs, manage taxes and discounts, issue invoices, and allocate receipts.' },
  { icon: ReceiptText, title: 'Expenses and payments', description: 'Record project expenses, supplier bills, payment history, customer receipts, and supplier dues.' },
  { icon: PackageCheck, title: 'Purchasing and materials', description: 'Create project purchase orders and track ordered, received, accepted, and rejected material quantities.' },
  { icon: BarChart3, title: 'Dashboards and reports', description: 'Review project value, billed amounts, collections, expenses, supplier dues, budgets, and financial reports.' },
  { icon: ShieldCheck, title: 'Customer and investor access', description: 'Share the correct project information with accepted customers and active investors.' },
];

const businessTypes = [
  { icon: Home, title: 'Individual House Contractors', workflow: 'Create quotations, convert accepted work into projects, track expenses and customer receipts, and review outstanding balances.' },
  { icon: Building2, title: 'Apartment Developers', workflow: 'Manage project planning, project units, stage progress, booking receipts, and payment tracking.' },
  { icon: HardHat, title: 'Civil Contractors', workflow: 'Handle multiple site projects, supplier bills, material records, and expense-heavy execution cycles.' },
  { icon: Truck, title: 'Material Suppliers', workflow: 'Track quotations, customer receipts, party records, purchase activity, and collection balances.' },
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

function WorkspaceOverview({ variant = 'full', className = '' }: { variant?: 'full' | 'compact'; className?: string }) {
  const full = variant === 'full';
  const stageRows = [
    ['Foundation', '100'],
    ['Structure', '82'],
    ['Finishing', '38'],
  ];
  const kpis = full
    ? [['Project value', '₹48.2L'], ['Collected', '₹26.4L'], ['Outstanding', '₹21.8L'], ['Supplier dues', '₹4.8L']]
    : [['Collected', '₹26.4L'], ['Outstanding', '₹21.8L']];

  return (
    <div role="img" aria-label="BuilderDocs project dashboard preview" className={`relative overflow-hidden rounded-[20px] border border-[var(--border)] bg-white shadow-[var(--shadow-pop)] ${className}`}>
      <div className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3">
        <BrandLogo size="sm" onDark={false} />
        <span className="ml-auto rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">Project workspace</span>
      </div>

      <div className={`grid gap-3 bg-[var(--surface-alt)] p-3 sm:p-4 ${full ? 'sm:grid-cols-[56px_1fr]' : ''}`}>
        {full && (
          <aside className="hidden flex-col gap-1.5 self-start rounded-xl border border-[var(--border)] bg-white p-1.5 sm:flex" aria-hidden>
            {[FolderKanban, IndianRupee, ReceiptText, BarChart3].map((Icon, index) => (
              <div key={index} className={`flex h-9 items-center justify-center rounded-lg ${index === 0 ? 'bd-tile text-[var(--primary)]' : 'text-[var(--text-secondary)]'}`}>
                <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
              </div>
            ))}
          </aside>
        )}

        <div className="min-w-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[var(--text)]">Green Valley Residency</p>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Project overview</p>
            </div>
            <span className="shrink-0 rounded-full bg-[var(--success-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--success-fg)]">In progress</span>
          </div>

          <div className={`mt-3 grid grid-cols-2 gap-2 ${full ? 'lg:grid-cols-4' : ''}`}>
            {kpis.map(([label, value]) => (
              <div key={label} className="rounded-xl border border-[var(--border)] bg-white p-3">
                <p className="text-xs text-[var(--text-secondary)]">{label}</p>
                <p className="mt-1 text-base font-bold tabular-nums text-[var(--text)]">{value}</p>
              </div>
            ))}
          </div>

          <div className={`mt-3 grid gap-2 ${full ? 'sm:grid-cols-[1.1fr_1.1fr_.9fr]' : ''}`}>
            <div className="rounded-xl border border-[var(--border)] bg-white p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[var(--text)]">Stage progress</p>
                <p className="text-xs font-bold text-[var(--primary)]">72%</p>
              </div>
              <div className="mt-3 space-y-2">
                {stageRows.map(([stage, percent]) => (
                  <div key={stage}>
                    <div className="mb-1 flex justify-between text-[10px] text-[var(--text-secondary)]">
                      <span>{stage}</span><span>{percent}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                      <div className="h-full rounded-full bg-[linear-gradient(90deg,#B8935A,#8C6B38)]" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {full && (
              <>
                <div className="hidden rounded-xl border border-[var(--border)] bg-white p-3 sm:block">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[var(--text)]">Collections</p>
                    <p className="text-[10px] text-[var(--text-secondary)]">Monthly trend</p>
                  </div>
                  <div className="mt-3 flex h-24 items-end gap-1.5" aria-hidden>
                    {[38, 62, 50, 78, 58, 86, 70, 96].map((height, index) => (
                      <div
                        key={index}
                        className={`flex-1 rounded-t-sm ${index === 7 ? 'bg-[linear-gradient(180deg,var(--success),var(--success-fg))]' : 'bg-[linear-gradient(180deg,#D9C39A,var(--primary-soft))]'}`}
                        style={{ height: `${height}%` }}
                      />
                    ))}
                  </div>
                </div>

                <div className="hidden rounded-xl border border-[var(--border)] bg-white p-3 sm:block">
                  <p className="text-xs font-semibold text-[var(--text)]">Budget used</p>
                  <div className="mt-3 flex items-center gap-3">
                    <svg viewBox="0 0 64 64" className="h-16 w-16 shrink-0 -rotate-90" aria-hidden>
                      <circle cx="32" cy="32" r="26" fill="none" stroke="var(--surface-muted)" strokeWidth="8" />
                      <circle cx="32" cy="32" r="26" fill="none" stroke="var(--primary)" strokeWidth="8" strokeLinecap="round" strokeDasharray="73.5 163.4" />
                    </svg>
                    <div>
                      <p className="text-base font-bold tabular-nums text-[var(--text)]">45%</p>
                      <p className="text-[10px] leading-4 text-[var(--text-secondary)]">₹21.6L of ₹48.2L</p>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function FinancialDashboard() {
  return (
    <div className="overflow-hidden rounded-[20px] border border-[var(--border)] bg-white p-3 shadow-[var(--shadow-soft)] sm:p-4">
      <div className="flex items-center justify-between rounded-xl bg-[var(--surface-soft)] px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-[var(--text)]">Financial dashboard</p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">All active projects</p>
        </div>
        <span className="rounded-full bg-[var(--success-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--success-fg)]">Up to date</span>
      </div>
      <div className="grid grid-cols-2 gap-3 pt-3">
        {[
          ['Billed', '₹48.2L'],
          ['Collected', '₹26.4L'],
          ['Expenses', '₹21.6L'],
          ['Supplier dues', '₹4.8L'],
        ].map(([label, value], index) => (
          <div key={label} className="rounded-xl bg-[var(--surface-soft)] p-4">
            <p className="text-xs text-[var(--text-secondary)]">{label}</p>
            <p className={`mt-2 text-lg font-bold tabular-nums ${index === 3 ? 'text-[var(--primary)]' : 'text-[var(--text)]'}`}>{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-xl bg-[var(--surface-soft)] p-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-[var(--text)]">Monthly collections</p>
          <p className="text-xs text-[var(--success-fg)]">Recorded cash flow</p>
        </div>
        <div className="mt-4 flex h-24 items-end gap-2" aria-hidden>
          {[32, 48, 44, 66, 58, 78, 69, 88].map((height, index) => (
            <div
              key={index}
              className={`flex-1 rounded-t-sm ${index === 7 ? 'bg-[linear-gradient(180deg,var(--success),var(--success-fg))]' : 'bg-[linear-gradient(180deg,#D9C39A,var(--primary-soft))]'}`}
              style={{ height: `${height}%` }}
            />
          ))}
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
  // The register page should read `plan` and save it, otherwise waitlist interest is lost.
  const joinWaitlist = (plan: string) => navigate(`/login?mode=register&plan=${encodeURIComponent(plan)}`);

  const scrollToSection = (href: string) => {
    const el = document.querySelector(href);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setMobileMenuOpen(false);
  };

  return (
    <div className="bd-landing min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <style>{landingStyles}</style>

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

      <main>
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
              <span className="bd-text-fade block">Build Better.</span>
              <span className="bd-text-gold block">Manage Smarter.</span>
            </h1>

            <p className="bd-rise bd-d2 mx-auto mt-6 max-w-xl text-base leading-7 text-[var(--text-secondary)] sm:text-lg">
              Create quotations, convert accepted quotes into projects, track stages and supplier bills, record payments, and know what remains outstanding.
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

            <div className="max-h-[340px] overflow-hidden sm:max-h-[470px]">
              <WorkspaceOverview className="rounded-b-none border-b-0" />
            </div>
            <div className="pointer-events-none absolute inset-x-4 bottom-0 h-24 bg-gradient-to-t from-white to-transparent sm:inset-x-6" aria-hidden />
            <p className="absolute inset-x-0 bottom-1 z-10 text-center text-[11px] text-[var(--text-secondary)]">Illustrative preview</p>

            {/* Sample floating notification: sits half outside the frame so it never covers a card */}
            <div
              className="absolute left-1/2 top-0 z-10 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-3 rounded-2xl border border-[var(--border)] bg-white px-4 py-3 shadow-[0_14px_32px_rgba(30,42,50,0.12)] lg:flex"
              aria-hidden
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--success-soft)] text-[var(--success-fg)]">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-[var(--text)]">Payment received</p>
                <p className="text-[11px] text-[var(--text-secondary)]">₹2.5L · Green Valley Residency</p>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------ Workflow snapshot ------------------------ */}
        <section className="bg-white pb-5 pt-7 sm:pb-7">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <p className="mb-4 text-center text-xs font-semibold text-[var(--text-secondary)]">The complete project lifecycle</p>
            <ol className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {workflowSteps.map(({ label }, index) => (
                <li key={label} className="relative flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-3 text-sm font-semibold text-[var(--text)]">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-xs text-[var(--primary)] shadow-sm">{index + 1}</span>
                  <span>{label}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ------------------------------ Problem ----------------------------- */}
        <section className="bg-white py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHead
              title="Scattered records delay every construction decision"
              description="Approved work, balances, and project performance become harder to follow when each record lives in a different place."
            />
            <div data-reveal className="mt-12 grid gap-10 md:grid-cols-3">
              <div>
                <IconTile icon={Files} size="lg" />
                <h3 className="bd-head mt-5 text-lg font-bold text-[var(--text)]">Approved work does not reach the project</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Quotations, stages, budgets, and site work can remain disconnected.</p>
              </div>
              <div>
                <IconTile icon={IndianRupee} size="lg" />
                <h3 className="bd-head mt-5 text-lg font-bold text-[var(--text)]">Customer and supplier balances are unclear</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Pending customer payments and supplier bills need separate records and manual follow-up.</p>
              </div>
              <div>
                <IconTile icon={BellRing} size="lg" />
                <h3 className="bd-head mt-5 text-lg font-bold text-[var(--text)]">Project performance is hard to understand</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Progress, expenses, collections, budgets, and pending dues take effort to combine.</p>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------ Solution ---------------------------- */}
        <section className="bd-band py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHead
              title="One Record from the First Quote to the Final Collection"
              description="Review project stages, expenses, supplier dues, collections, and financial reports in one connected workspace."
            />

            <div data-reveal className="mt-12 grid items-center gap-10 lg:grid-cols-[1.05fr_.95fr]">
              <FinancialDashboard />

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
              Reports reflect the records entered in BuilderDocs and do not replace bookkeeping or bank reconciliation.
            </p>
          </div>
        </section>

        {/* ------------------------------ Features ---------------------------- */}
        <section id="features" className="scroll-mt-20 bg-white py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHead
              title="Everything you need to run your construction business"
              description="Projects, finance, purchasing, and access in one connected workspace."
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
              description="Pick the way you work. The same workspace adapts to each type of business."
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
            <SectionHead title="From quotation to project completion" />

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
              description="Start free and choose a plan that fits the way you manage your construction business."
            />

            <div data-reveal className="mt-12 grid items-stretch gap-5 lg:grid-cols-3">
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
              {paidPlans.map((plan) => (
                <div
                  key={plan.name}
                  className={`flex flex-col rounded-3xl p-6 sm:p-8 ${plan.recommended ? 'bd-ring-card lg:-my-3 lg:py-11' : 'bd-card-hover border border-[var(--border)] bg-white'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="bd-head text-sm font-bold text-[var(--primary)]">{plan.name}</p>
                    {plan.recommended && <span className="rounded-full bg-[var(--primary)] px-3 py-1 text-xs font-semibold text-white">Most popular</span>}
                  </div>
                  <p className="mt-4 text-4xl font-extrabold text-[var(--text)]">{plan.monthlyPrice} <span className="text-base font-medium text-[var(--text-secondary)]">/ month</span></p>
                  <p className="mt-2 text-sm font-semibold text-[var(--text)]">{plan.annualPrice} / year</p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">Equivalent to {plan.annualEquivalent}</p>
                  <p className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">{plan.audience}</p>
                  <ul className="mt-6 flex-1 space-y-3">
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
              Annual plans provide approximately two months of savings. Paid checkout is not available yet.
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
                    Bring your quotations, projects, and payments into one place.
                  </h2>
                  <p className="mt-4 max-w-md text-base leading-7 text-[var(--text-secondary)]">
                    Start by creating your company and adding your first project.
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
                <div className="max-h-[300px] self-end overflow-hidden">
                  <WorkspaceOverview variant="compact" className="rounded-b-none border-b-0 lg:rounded-r-none lg:border-r-0" />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ------------------------------ Footer ------------------------------ */}
      <footer className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1.3fr] lg:px-8">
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
                  <button type="button" onClick={() => scrollToSection(item.href)} className="transition hover:text-[var(--text)]">{item.label}</button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="bd-head text-sm font-bold text-[var(--text)]">Built for</p>
            <ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
              {businessTypes.map(({ title }) => (
                <li key={title}>{title}</li>
              ))}
            </ul>
          </div>

          <div>
            <p className="bd-head text-sm font-bold text-[var(--text)]">Account</p>
            <ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
              <li><button type="button" onClick={goToLogin} className="transition hover:text-[var(--text)]">Sign In</button></li>
              <li><button type="button" onClick={goToSignup} className="transition hover:text-[var(--text)]">Get Started Free</button></li>
            </ul>
          </div>

          <div>
            <p className="bd-head text-sm font-bold text-[var(--text)]">Get in touch</p>
            <ul className="mt-3 space-y-2.5 text-sm text-[var(--text-secondary)]">
              <li>
                <a href={`mailto:${contact.email}`} className="inline-flex items-center gap-2 transition hover:text-[var(--text)]">
                  <Mail className="h-4 w-4 shrink-0" aria-hidden /> {contact.email}
                </a>
              </li>
              <li>
                <a href={`https://wa.me/${contact.whatsapp}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 transition hover:text-[var(--text)]">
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
              <Link to="/privacy" className="transition hover:text-[var(--text)]">Privacy Policy</Link>
              <Link to="/terms" className="transition hover:text-[var(--text)]">Terms of Service</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
