import LegalPage, { type LegalSection } from '@/components/LegalPage';
import { Link } from 'react-router-dom';

const sections: LegalSection[] = [
    { title: 'What BuilderDocs is', body: <p>A tool for builders, contractors and material suppliers to make quotations, invoices and receipts, and to keep track of projects, payments and expenses. It is not an accounting, tax or legal service.</p> },
    {
        title: 'Your account',
        body: (
            <ul>
                <li>You must be 18 or older, and allowed to act for the company you add.</li>
                <li>Keep your password to yourself. You are responsible for what is done with your account and by the people you invite.</li>
                <li>Tell us quickly if you think someone else is using it.</li>
            </ul>
        ),
    },
    { title: 'Your records are yours', body: <p>What you add belongs to you. You let us store and show it only to run BuilderDocs for you, as the <Link className="font-medium text-[var(--primary-fg)] hover:underline" to="/privacy">privacy policy</Link> says. You are responsible for having the right to add it, also the details of your customers and suppliers.</p> },
    {
        title: 'Check before you send or file',
        body: <p>Quotations, invoices, GST amounts and reports are made from what you enter. Please check them before you send them, and check tax with your accountant. Reports such as profit and GST to pay are for managing your business. They are not a tax return or audited accounts.</p>,
    },
    {
        title: 'Plans and payment',
        body: (
            <ul>
                <li>The free plan has a limit on new quotations each month. The limit is shown in BuilderDocs.</li>
                <li>A paid plan is for the time you pay for. It does not renew by itself and no money is taken without you.</li>
                <li>When it ends, you go back to the free plan. Your records stay.</li>
                <li>We may change prices for a new period, never for one that is paid already.</li>
            </ul>
        ),
    },
    {
        title: 'Please do not',
        body: (
            <ul>
                <li>add false documents, or anything that breaks the law or the rights of others</li>
                <li>try to open another company's data, or break or overload the service</li>
                <li>copy or sell BuilderDocs itself</li>
            </ul>
        ),
    },
    { title: 'When it does not work', body: <p>We work to keep BuilderDocs running and your data safe, but we cannot promise that it never stops or never has an error. Keep your own copies of important papers. You can download them as PDF or Excel.</p> },
    { title: 'Our responsibility', body: <p>As far as the law allows, we are not responsible for lost profit or other indirect loss, and our total responsibility is limited to what you paid us in the last 12 months. Nothing here takes away a right that the law gives you.</p> },
    { title: 'Ending', body: <p>You can stop and <Link className="font-medium text-[var(--primary-fg)] hover:underline" to="/delete-account">delete your account</Link> at any time. We may close an account that breaks these terms. Except when the law or safety needs it at once, we tell you first and give you time to download your records.</p> },
    { title: 'Changes and law', body: <p>When we change these terms in an important way, we tell you before they apply. Indian law applies to them.</p> },
];

export default function TermsPage() {
    return <LegalPage title="Terms of service" updated="2 January 2027" intro="These are the rules for using the BuilderDocs website and phone app. By making an account, you agree to them." sections={sections} />;
}
