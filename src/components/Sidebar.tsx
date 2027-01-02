import BrandLogo from '@/components/BrandLogo';
import {
    BarChart3,
    Briefcase,
    Building2,
    ChevronDown,
    ChevronLeft,
    ClipboardList,
    Contact,
    Factory,
    FolderKanban,
    HardHat,
    IndianRupee,
    KeyRound,
    Landmark,
    LayoutDashboard,
    LogOut,
    PanelLeftOpen,
    ReceiptText,
    Settings,
    UserRound,
    Users,
    X,
} from 'lucide-react';
import { type FocusEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

type NavItem = {
    to: string;
    label: string;
    icon: typeof LayoutDashboard;
    /** Extra route prefixes that should also highlight this item. */
    match?: string[];
    /** If set, only these roles see the item. Server-side checks still apply. */
    roles?: string[];
    /** Only for companies that do this work. Others can switch it on in Settings. */
    work?: string;
    /** Makes this a dropdown parent. Each child keeps its own route, roles and matching. */
    children?: NavItem[];
};

type NavGroup = { title: string; items: NavItem[] };

// Adjust to the role values your backend really returns.
const ADMIN_ROLES = ['owner', 'admin'];
// Customers and investors with portal access. They see only the items that name them, never the company's pages.
const PORTAL_ROLES = ['client', 'investor'];

const navGroups: NavGroup[] = [
    {
        title: 'Project',
        items: [
            { to: '/client-dashboard', label: 'My project', icon: FolderKanban, roles: ['client'] },
            { to: '/investor-dashboard', label: 'My project', icon: FolderKanban, roles: ['investor'] },
        ],
    },
    {
        title: 'Overview',
        items: [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ADMIN_ROLES }],
    },
    {
        title: 'Projects',
        items: [
            { to: '/projects', label: 'Projects', icon: FolderKanban },
            { to: '/quotations', label: 'Quotations', icon: ClipboardList, roles: ADMIN_ROLES },
        ],
    },
    {
        title: 'Finance',
        items: [
            // Label matches the page title and breadcrumb (and differs from the "Finance" group name).
            { to: '/invoices', label: 'Invoices & Payments', icon: ReceiptText, match: ['/invoices', '/billing'], roles: ADMIN_ROLES },
            {
                to: '/expenses',
                label: 'Expenses',
                icon: IndianRupee,
                roles: ADMIN_ROLES,
                children: [
                    { to: '/expenses', label: 'Project Expenses', icon: HardHat },
                    { to: '/company-expenses', label: 'Office Expenses', icon: Landmark, roles: ADMIN_ROLES },
                ],
            },
        ],
    },
    {
        title: 'Operations',
        items: [
            { to: '/client-receipts', label: 'Flat Bookings', icon: Building2, match: ['/client-receipts', '/flat-billing'], roles: ADMIN_ROLES, work: 'property_development' },
            { to: '/suppliers', label: 'Suppliers', icon: Factory },
        ],
    },
    {
        title: 'People',
        items: [
            { to: '/customers', label: 'Customers', icon: UserRound },
            { to: '/investors', label: 'Investors', icon: Briefcase, roles: ADMIN_ROLES },
            { to: '/parties', label: 'Contacts', icon: Contact },
        ],
    },
    {
        title: 'Insights',
        items: [{ to: '/reports', label: 'Reports', icon: BarChart3, roles: ADMIN_ROLES }],
    },
    {
        title: 'Administration',
        items: [
            { to: '/team', label: 'Team', icon: Users, roles: ADMIN_ROLES },
            { to: '/access-management', label: 'Portal Access', icon: KeyRound, roles: ADMIN_ROLES },
            { to: '/settings', label: 'Settings', icon: Settings, roles: ADMIN_ROLES },
        ],
    },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const OPEN_PARENTS_KEY = 'builderdocs-sidebar-open-parents';

function readOpenParents(): string[] {
    try {
        const parsed = JSON.parse(window.localStorage.getItem(OPEN_PARENTS_KEY) ?? 'null');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function isRouteMatch(target: string, pathname: string) {
    return pathname === target || pathname.startsWith(`${target}/`);
}

// --ring is a 30% blue, which disappears on navy, so the sidebar uses a white ring instead.
const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80';
const iconButton = `inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-200 transition-colors hover:bg-white/10 hover:text-white ${focusRing}`;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

type SidebarProps = {
    collapsed: boolean;
    isDrawer: boolean;
    companyName: string;
    companyLogo?: string;
    role?: string;
    /** The company's business types. */
    works?: string[];
    /** Counts keyed by route, e.g. { '/projects': 3 }. Missing or 0 = no badge. */
    badges?: Record<string, number>;
    onToggleCollapse: () => void;
    onClose: () => void;
    /** Shows a Log out button in the footer when provided. */
    onLogout?: () => void;
};

export default function Sidebar({
    collapsed,
    isDrawer,
    companyName,
    companyLogo,
    role,
    works,
    badges = {},
    onToggleCollapse,
    onClose,
    onLogout,
}: SidebarProps) {
    const location = useLocation();
    const rootRef = useRef<HTMLDivElement>(null);
    const navRef = useRef<HTMLElement>(null);
    const closeButtonRef = useRef<HTMLButtonElement>(null);

    const [openParents, setOpenParents] = useState<string[]>(() => (typeof window === 'undefined' ? [] : readOpenParents()));
    const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null);
    const [moreBelow, setMoreBelow] = useState(false);

    const isAllowed = useCallback(
        (item: NavItem) => (!item.work || !works || works.includes(item.work)) && (item.roles ? item.roles.includes(role?.toLowerCase() ?? '') : !PORTAL_ROLES.includes(role?.toLowerCase() ?? '')),
        [role, works],
    );

    // Role filtering: hide restricted items, then hide groups that end up empty.
    const visibleGroups = useMemo(
        () =>
            navGroups
                .map((group) => ({ ...group, items: group.items.filter(isAllowed) }))
                .filter((group) => group.items.length > 0),
        [isAllowed],
    );

    // Remember which dropdowns are open.
    useEffect(() => {
        try {
            window.localStorage.setItem(OPEN_PARENTS_KEY, JSON.stringify(openParents));
        } catch {
            /* storage unavailable; dropdowns still work, just not remembered */
        }
    }, [openParents]);

    // A dropdown opens by itself when one of its pages is the current page.
    useEffect(() => {
        const toOpen = navGroups
            .flatMap((group) => group.items)
            .filter((item) => item.children?.some((child) => (child.match ?? [child.to]).some((p) => isRouteMatch(p, location.pathname))))
            .map((item) => item.label);
        if (toOpen.length > 0) setOpenParents((prev) => (toOpen.every((label) => prev.includes(label)) ? prev : [...new Set([...prev, ...toOpen])]));
    }, [location.pathname]);

    const toggleParent = (label: string) =>
        setOpenParents((prev) => (prev.includes(label) ? prev.filter((l) => l !== label) : [...prev, label]));

    // Drawer: move focus into it when it opens.
    useEffect(() => {
        if (isDrawer) closeButtonRef.current?.focus();
    }, [isDrawer]);

    // Clear any tooltip when the rail expands.
    useEffect(() => {
        if (!collapsed) setTip(null);
    }, [collapsed]);

    // Show a soft fade at the bottom of the list while more items are hidden below.
    const updateMoreBelow = useCallback(() => {
        const el = navRef.current;
        if (!el) return;
        setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    }, []);

    useEffect(() => {
        const el = navRef.current;
        if (!el) return undefined;
        updateMoreBelow();
        el.addEventListener('scroll', updateMoreBelow, { passive: true });
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateMoreBelow) : null;
        observer?.observe(el);
        return () => {
            el.removeEventListener('scroll', updateMoreBelow);
            observer?.disconnect();
        };
    }, [updateMoreBelow, collapsed, visibleGroups]);

    // Custom tooltip for the collapsed rail. Fixed-positioned so the nav's overflow can't clip it,
    // and placed from the sidebar's real right edge instead of a hard-coded offset.
    const showTip = (event: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>, label: string) => {
        if (!collapsed) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const rootRight = rootRef.current?.getBoundingClientRect().right ?? rect.right;
        setTip({ label, top: rect.top + rect.height / 2, left: rootRight + 8 });
    };
    const hideTip = () => setTip(null);

    const logoTile = (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.08] p-1 ring-1 ring-white/10">
            {companyLogo ? (
                <img src={companyLogo} alt={`${companyName} logo`} className="h-full w-full rounded-lg object-cover" />
            ) : (
                <BrandLogo variant="mark" size="sm" onDark className="!h-8 !w-8" />
            )}
        </div>
    );

    const renderNavLink = (item: NavItem, nested = false) => {
        const Icon = item.icon;
        const active = (item.match ?? [item.to]).some((p) => isRouteMatch(p, location.pathname));
        const count = badges[item.to] ?? 0;

        return (
            <NavLink
                key={item.to}
                to={item.to}
                onClick={onClose}
                onMouseEnter={(e) => showTip(e, item.label)}
                onMouseLeave={hideTip}
                onFocus={(e) => showTip(e, item.label)}
                onBlur={hideTip}
                aria-label={collapsed ? (count ? `${item.label}, ${count} need attention` : item.label) : undefined}
                aria-current={active ? 'page' : undefined}
                className={`group relative flex ${isDrawer ? 'min-h-[2.75rem]' : 'min-h-[2rem]'} items-center ${nested ? 'gap-2.5' : 'gap-3'} rounded-xl py-1 text-sm font-medium transition-colors duration-150 ${focusRing} ${collapsed ? 'justify-center px-0' : 'px-2.5'
                    } ${active
                        ? 'bg-[rgba(201,161,91,0.14)] font-semibold text-white'
                        : 'text-slate-300 hover:bg-white/[0.07] hover:text-white'
                    }`}
            >
                {active && (
                    <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-[var(--accent-light)]" aria-hidden />
                )}
                <Icon
                    className={`${nested ? 'h-4 w-4' : 'h-[18px] w-[18px]'} shrink-0 transition-colors ${active ? 'text-[var(--accent-light)]' : 'text-slate-300 group-hover:text-white'}`}
                    aria-hidden
                />
                {/* Kept mounted and faded, so labels don't pop in or out while the rail animates. */}
                <span
                    title={item.label}
                    className={`min-w-0 truncate whitespace-nowrap leading-tight transition-opacity duration-200 ${collapsed ? 'w-0 opacity-0' : 'opacity-100'}`}
                    aria-hidden={collapsed || undefined}
                >
                    {item.label}
                </span>

                {count > 0 &&
                    (collapsed ? (
                        <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-[var(--danger)] ring-2 ring-[var(--navy)]" aria-hidden />
                    ) : (
                        <span
                            className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold leading-none ${active
                                ? 'bg-[var(--danger-soft)] text-[var(--danger-fg)]'
                                : 'bg-[var(--danger)] text-white'
                                }`}
                        >
                            {count > 99 ? '99+' : count}
                        </span>
                    ))}
            </NavLink>
        );
    };

    const renderEntry = (item: NavItem) => {
        const children = item.children?.filter(isAllowed);
        if (!children) return renderNavLink(item);
        // Only one page the user may open: no dropdown needed, show it as a plain item.
        if (children.length === 1) return renderNavLink({ ...children[0], label: item.label, icon: item.icon });
        // Icon rail has no room for a dropdown: show the pages as their own icons.
        if (collapsed) return children.map((child) => renderNavLink(child));

        const open = openParents.includes(item.label);
        const childActive = children.some((child) => (child.match ?? [child.to]).some((p) => isRouteMatch(p, location.pathname)));
        const panelId = `nav-sub-${item.label.toLowerCase().replace(/\s+/g, '-')}`;

        return (
            <div key={item.label}>
                <button
                    type="button"
                    onClick={() => toggleParent(item.label)}
                    aria-expanded={open}
                    aria-controls={panelId}
                    className={`group flex w-full ${isDrawer ? 'min-h-[2.75rem]' : 'min-h-[2rem]'} items-center gap-3 rounded-xl px-2.5 py-1 text-left text-sm font-medium transition-colors duration-150 ${focusRing} ${childActive ? 'text-white' : 'text-slate-300 hover:bg-white/[0.07] hover:text-white'
                        }`}
                >
                    <item.icon
                        className={`h-[18px] w-[18px] shrink-0 transition-colors ${childActive ? 'text-[var(--accent-light)]' : 'text-slate-300 group-hover:text-white'}`}
                        aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate leading-tight">{item.label}</span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-white/50 transition-transform duration-200 ${open ? '' : '-rotate-90'}`} aria-hidden />
                </button>
                {open && (
                    <div id={panelId} className="ml-[1.4rem] mt-0.5 space-y-0.5 border-l border-white/10 pl-1.5">
                        {children.map((child) => renderNavLink(child, true))}
                    </div>
                )}
            </div>
        );
    };

    const showFooter = Boolean(onLogout) || (collapsed && !isDrawer);

    return (
        <div ref={rootRef} className="flex h-full min-h-0 w-full flex-col bg-[var(--navy)] text-white">
            {/* Company row: same height as the top bar so the two borders line up.
                The top bar can set --topbar-h to keep them in sync; 65px is the fallback. */}
            <div className={`flex h-[var(--topbar-h,65px)] shrink-0 items-center gap-2 border-b border-white/10 ${collapsed ? 'justify-center px-2' : 'px-3'}`}>
                {collapsed ? (
                    <button
                        type="button"
                        onClick={onToggleCollapse}
                        onMouseEnter={(e) => showTip(e, `${companyName} · Expand sidebar`)}
                        onMouseLeave={hideTip}
                        onFocus={(e) => showTip(e, `${companyName} · Expand sidebar`)}
                        onBlur={hideTip}
                        aria-label="Expand sidebar"
                        className={`rounded-lg transition-opacity hover:opacity-80 ${focusRing}`}
                    >
                        {logoTile}
                    </button>
                ) : (
                    <>
                        {logoTile}
                        <p title={companyName} className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold leading-tight text-white">
                            {companyName}
                        </p>
                        {isDrawer ? (
                            <button ref={closeButtonRef} data-dialog-close type="button" onClick={onClose} className={`${iconButton} !h-10 !w-10`} aria-label="Close navigation menu">
                                <X className="h-[18px] w-[18px]" />
                            </button>
                        ) : (
                            <button type="button" onClick={onToggleCollapse} className={iconButton} aria-label="Collapse sidebar">
                                <ChevronLeft className="h-[18px] w-[18px]" />
                            </button>
                        )}
                    </>
                )}
            </div>

            {/* Scrollable list with a bottom fade that appears only while more items are hidden */}
            <div className="relative min-h-0 flex-1">
                <nav ref={navRef} aria-label="Primary" className="no-scrollbar h-full overflow-y-auto overflow-x-hidden px-2 pb-2 pt-2">
                    {visibleGroups.map((group, groupIndex) => {
                        const headingId = `nav-group-${group.title.toLowerCase().replace(/\s+/g, '-')}`;

                        return (
                            <div key={group.title} role="group" aria-labelledby={headingId} className="mb-2 last:mb-0">
                                {collapsed ? (
                                    <>
                                        <span id={headingId} className="sr-only">{group.title}</span>
                                        {groupIndex > 0 && <div className="mx-2 mb-2 border-t border-white/10" aria-hidden />}
                                    </>
                                ) : (
                                    <p id={headingId} className="px-2.5 pb-0.5 pt-0.5 text-[11px] font-semibold uppercase tracking-wider text-white/45">
                                        {group.title}
                                    </p>
                                )}
                                <div className="space-y-0.5">{group.items.map(renderEntry)}</div>
                            </div>
                        );
                    })}
                </nav>
                <div
                    aria-hidden
                    className={`pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--navy)] to-transparent transition-opacity duration-200 ${moreBelow ? 'opacity-100' : 'opacity-0'}`}
                />
            </div>

            {/* Footer: Log out (and the expand control on the collapsed rail) stay pinned at the bottom. Settings now lives under Administration. */}
            {showFooter && (
                <div className="shrink-0 space-y-0.5 border-t border-white/10 p-2">
                    {collapsed && !isDrawer && (
                        <button
                            type="button"
                            onClick={onToggleCollapse}
                            onMouseEnter={(e) => showTip(e, 'Expand sidebar')}
                            onMouseLeave={hideTip}
                            onFocus={(e) => showTip(e, 'Expand sidebar')}
                            onBlur={hideTip}
                            aria-label="Expand sidebar"
                            className={`flex h-9 w-full items-center justify-center rounded-xl text-slate-300 transition-colors duration-150 hover:bg-white/[0.07] hover:text-white ${focusRing}`}
                        >
                            <PanelLeftOpen className="h-[18px] w-[18px]" aria-hidden />
                        </button>
                    )}
                    {onLogout && (
                        <button
                            type="button"
                            onClick={onLogout}
                            onMouseEnter={(e) => showTip(e, 'Log out')}
                            onMouseLeave={hideTip}
                            onFocus={(e) => showTip(e, 'Log out')}
                            onBlur={hideTip}
                            aria-label={collapsed ? 'Log out' : undefined}
                            className={`flex ${isDrawer ? 'h-11' : 'h-9'} w-full items-center gap-3 rounded-xl text-sm font-medium text-slate-300 transition-colors duration-150 hover:bg-white/[0.07] hover:text-white ${focusRing} ${collapsed ? 'justify-center px-0' : 'px-2.5'
                                }`}
                        >
                            <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden />
                            {!collapsed && <span>Log out</span>}
                        </button>
                    )}
                </div>
            )}

            {/* Collapsed-rail tooltip */}
            {collapsed && tip && (
                <div
                    role="tooltip"
                    style={{ top: tip.top, left: tip.left }}
                    className="pointer-events-none fixed z-[60] -translate-y-1/2 whitespace-nowrap rounded-md bg-[var(--navy-strong)] px-2.5 py-1.5 text-xs font-medium text-white shadow-lg ring-1 ring-white/10"
                >
                    {tip.label}
                </div>
            )}
        </div>
    );
}
