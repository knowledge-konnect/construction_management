import BrandLogo from '@/components/BrandLogo';
import { contact } from '@/lib/contact';
import { type ReactNode, useEffect } from 'react';
import { Link } from 'react-router-dom';

export type LegalSection = { title: string; body: ReactNode };

/** A public page with plain text, like Privacy and Terms. */
export default function LegalPage({ title, updated, intro, sections }: { title: string; updated: string; intro: string; sections: LegalSection[] }) {
    useEffect(() => {
        document.title = `${title} · BuilderDocs`;
        window.scrollTo(0, 0);
    }, [title]);

    return (
        <div className="min-h-screen bg-[var(--background)]">
            <header className="border-b border-[var(--border)] bg-[var(--surface)]">
                <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-4">
                    <Link to="/" aria-label="BuilderDocs, home"><BrandLogo /></Link>
                    <nav aria-label="Legal" className="flex gap-5 text-sm font-medium text-[var(--text-secondary)]">
                        <Link to="/privacy" className="inline-flex min-h-11 items-center hover:text-[var(--text)]">Privacy</Link>
                        <Link to="/terms" className="inline-flex min-h-11 items-center hover:text-[var(--text)]">Terms</Link>
                    </nav>
                </div>
            </header>
            <main className="mx-auto max-w-3xl px-5 py-10">
                <h1 className="text-3xl font-bold tracking-tight text-[var(--text)]">{title}</h1>
                <p className="mt-2 text-sm text-[var(--text-muted)]">Last changed on {updated}</p>
                <p className="mt-6 leading-7 text-[var(--text-secondary)]">{intro}</p>
                {sections.map((section) => (
                    <section key={section.title} className="mt-8">
                        <h2 className="text-lg font-semibold text-[var(--text)]">{section.title}</h2>
                        <div className="mt-2 space-y-3 leading-7 text-[var(--text-secondary)] [&_li]:mt-1 [&_strong]:font-semibold [&_strong]:text-[var(--text)] [&_ul]:list-disc [&_ul]:pl-5">{section.body}</div>
                    </section>
                ))}
                <section className="mt-8">
                    <h2 className="text-lg font-semibold text-[var(--text)]">Write to us</h2>
                    <ul className="mt-2 space-y-1 leading-7 text-[var(--text-secondary)]">
                        <li>{contact.business}, {contact.location}</li>
                        {contact.email && <li>Email: <a className="font-medium text-[var(--primary-fg)] hover:underline" href={`mailto:${contact.email}`}>{contact.email}</a></li>}
                        {contact.whatsapp && <li>WhatsApp: <a className="font-medium text-[var(--primary-fg)] hover:underline" href={`https://wa.me/${contact.whatsapp}`} target="_blank" rel="noopener noreferrer">+{contact.whatsapp}</a></li>}
                    </ul>
                </section>
            </main>
        </div>
    );
}
