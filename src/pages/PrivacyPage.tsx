import LegalPage, { type LegalSection } from '@/components/LegalPage';
import { Link } from 'react-router-dom';

// What is written here must stay true. Change it together with what the website, the app or the server keeps or shares.
const sections: LegalSection[] = [
    {
        title: 'What we keep',
        body: (
            <ul>
                <li><strong>Your account:</strong> name, email, phone number if you add it, and your password in a form that nobody can read back.</li>
                <li><strong>Your company:</strong> name, address, GST and PAN numbers, bank and UPI details, logo and signature, if you add them. They are for your own quotations, invoices and receipts.</li>
                <li><strong>Your work:</strong> projects, quotations, invoices, payments, expenses, bookings, documents and site photos that you and your team add.</li>
                <li><strong>People you work with:</strong> names, phone numbers, addresses, tax numbers and identity numbers of customers, suppliers and investors that you type in.</li>
                <li><strong>Sign-ins:</strong> the time, the type of browser or phone and the internet address, to keep accounts safe.</li>
                <li><strong>Problem reports:</strong> when a page breaks, the error and the page's address, without names, emails or amounts.</li>
            </ul>
        ),
    },
    {
        title: 'Why we keep it',
        body: <p>To run BuilderDocs for you: to show your records, make your PDFs and reports, let your team and customers see what you allow, keep accounts safe, and take payment for a paid plan. We do not show advertisements, and we do not sell or rent your information to anyone.</p>,
    },
    {
        title: 'The people you add',
        body: <p>You decide which customers, suppliers and investors to add and what to write about them. Please add only what your work needs, and tell them if they ask. We keep it only for your company, and use it for nothing else.</p>,
    },
    {
        title: 'What the phone app asks for',
        body: (
            <ul>
                <li><strong>Camera and photos:</strong> only when you take or choose a picture. Only that picture is sent.</li>
                <li><strong>Contacts:</strong> only when you press "Choose from contacts". The app gets the one name and number you choose, and cannot read the others.</li>
            </ul>
        ),
    },
    {
        title: 'Who helps us run it',
        body: (
            <>
                <p>These companies store or carry the information for us, and only to run BuilderDocs:</p>
                <ul>
                    <li>Supabase: database, documents and photos, in Australia</li>
                    <li>Render: our server, in the United States</li>
                    <li>Vercel: the website</li>
                    <li>Brevo: emails, such as a new password</li>
                    <li>Razorpay: payment for a paid plan. Your card and bank details go to Razorpay, and we never see them.</li>
                </ul>
                <p>So information is kept outside India too. We give information to an authority only when the law requires it.</p>
            </>
        ),
    },
    {
        title: 'Who in your company sees what',
        body: <p>Owners and admins see everything in their company. Staff see projects, photos, and the names and numbers of customers and suppliers, and not your payments, costs or profit. A customer or investor sees only the projects you open for them. Another company never sees yours.</p>,
    },
    {
        title: 'How long we keep it',
        body: <p>As long as you have an account. When you delete your account, your name, email, phone number and password are removed at once. If you own the company, its data and photos are deleted after 30 days. Copies kept for safety may stay a little longer before they are overwritten. <Link className="font-medium text-[var(--primary-fg)] hover:underline" to="/delete-account">How to delete your account</Link></p>,
    },
    {
        title: 'How we protect it',
        body: <p>Everything travels encrypted, passwords are stored so that nobody can read them, and each request is checked for the company it belongs to. No system is perfectly safe. If something happens to your information, we will tell you and the authorities as the law requires.</p>,
    },
    {
        title: 'Your rights',
        body: <p>You can see and correct your information in the app at any time, download reports as PDF or Excel, and delete your account. You can also ask us what we keep, ask us to correct or remove it, or complain. We answer within 30 days. If you are not satisfied, you can go to the Data Protection Board of India.</p>,
    },
    {
        title: 'On your device',
        body: <p>The website and the app keep your sign-in and some recent records on your device, so they open faster and you stay signed in. We use no advertising or tracking cookies. Sign out on a device that others use.</p>,
    },
    { title: 'Children', body: <p>BuilderDocs is for businesses. It is not meant for anyone under 18.</p> },
    { title: 'Changes', body: <p>When we change this page in an important way, we tell you in BuilderDocs or by email before it applies.</p> },
];

export default function PrivacyPage() {
    return <LegalPage title="Privacy policy" updated="2 January 2027" intro="This page says in plain words what BuilderDocs keeps about you and your business, why, and what you can do about it. It is for the website and the phone app." sections={sections} />;
}
