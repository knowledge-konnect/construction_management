import { useCompany } from '@/context/CompanyContext';
import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';

/** Money pages that the server gives only to owners and admins. Staff go to their projects instead of an error. */
export default function RequireManagement({ children }: { children: ReactNode }) {
  const { company } = useCompany();
  return company?.callerRole === 'staff' ? <Navigate to="/projects" replace /> : <>{children}</>;
}
