import { AuthBrandMessage, AuthCard, AuthShell, authFocusOutline } from '@/components/auth/AuthShell';
import { Link } from 'react-router-dom';

/** Public page: how to delete an account and what is removed. The app stores ask for its address. */
export default function DeleteAccountPage() {
  return (
    <AuthShell aside={<AuthBrandMessage compact />}>
      <AuthCard>
        <h1 className="bd-head text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-[var(--text)]">Delete your BuilderDocs account</h1>
        <ol className="mt-4 list-decimal space-y-1 pl-5 text-[15px] leading-6 text-[var(--text)]">
          <li>Sign in and open <strong>My profile</strong>. In the mobile app: More, then My profile.</li>
          <li>Choose <strong>Delete account</strong>.</li>
          <li>Enter your password.</li>
        </ol>
        <h2 className="mt-5 text-base font-semibold text-[var(--text)]">What is removed</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] leading-6 text-[var(--text-secondary)]">
          <li>Your name, email, phone number and password are removed at once.</li>
          <li>If you own the company, nobody can open it from that moment. Its projects, quotations, payments, contacts and photos are deleted after 30 days.</li>
          <li>If you are staff, a customer or an investor, the company keeps its own records, without your name and email as a user.</li>
        </ul>
        <p className="mt-6 text-sm">
          <Link to="/profile" className={`rounded font-semibold text-[var(--primary-fg)] hover:text-[var(--primary)] ${authFocusOutline}`}>Sign in and open my profile</Link>
          <Link to="/privacy" className={`ml-5 rounded font-semibold text-[var(--primary-fg)] hover:text-[var(--primary)] ${authFocusOutline}`}>Privacy policy</Link>
        </p>
      </AuthCard>
    </AuthShell>
  );
}
