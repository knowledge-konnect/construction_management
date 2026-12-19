-- READ-ONLY audit of existing client and investor access against the grant rules the API now enforces.
-- Run it yourself against the database you intend to check (psql -f, or the Supabase SQL editor).
-- It only contains SELECT statements. Each query returns the rows that would be refused today; none returned = clean.
-- Existing rows are NOT changed or revoked by the application: review the results, then revoke from Access Management.

-- 1. Client access whose email is not an active customer contact of the project's company.
SELECT 'client: email is not an active customer contact' AS finding, a.id, p.company_id, a.project_id, a.email, a.invitation_status
FROM project_client_access a
JOIN projects p ON p.id = a.project_id
WHERE a.invitation_status IN ('pending', 'accepted')
  AND NOT EXISTS (
    SELECT 1 FROM parties c
    WHERE c.company_id = p.company_id AND c.is_customer AND c.is_active AND NOT c.is_deleted
      AND lower(c.email) = lower(a.email));

-- 2. Client access on a non-apartment project whose customer is missing or is a different customer.
SELECT 'client: project has no customer, or a different customer' AS finding, a.id, p.company_id, a.project_id, a.email, p.customer_id AS project_customer_id
FROM project_client_access a
JOIN projects p ON p.id = a.project_id
WHERE a.invitation_status IN ('pending', 'accepted')
  AND p.business_model IS DISTINCT FROM 'property_development'
  AND (p.customer_id IS NULL
       OR NOT EXISTS (
         SELECT 1 FROM customers cu
         JOIN parties c ON c.id = cu.party_id
         WHERE cu.id = p.customer_id AND lower(c.email) = lower(a.email)));

-- 3. Client access on an apartment project where the person has no booking (matched by customer record or mobile number).
SELECT 'client: no booking on this apartment project' AS finding, a.id, p.company_id, a.project_id, a.email
FROM project_client_access a
JOIN projects p ON p.id = a.project_id
WHERE a.invitation_status IN ('pending', 'accepted')
  AND p.business_model = 'property_development'
  AND NOT EXISTS (
    SELECT 1
    FROM parties c
    JOIN customers cu ON cu.party_id = c.id AND cu.company_id = p.company_id AND NOT cu.is_deleted
    JOIN customers same ON same.company_id = p.company_id AND NOT same.is_deleted
                       AND (same.id = cu.id OR (cu.mobile IS NOT NULL AND same.mobile = cu.mobile))
    JOIN documents d ON d.customer_id = same.id AND d.company_id = p.company_id AND d.project_id = p.id
                    AND d.document_type = 'BookingReceipt' AND NOT d.is_deleted
    WHERE lower(c.email) = lower(a.email));

-- 4. Active investors with an email that is neither the linked contact's email nor an active investor contact.
SELECT 'investor: email is not from an investor contact' AS finding, i.id, i.company_id, i.project_id, i.email, i.party_id
FROM project_investors i
WHERE i.is_active AND i.email IS NOT NULL AND i.email <> ''
  AND NOT (
    CASE WHEN i.party_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM parties c WHERE c.id = i.party_id AND c.company_id = i.company_id AND lower(c.email) = lower(i.email))
      ELSE EXISTS (SELECT 1 FROM parties c WHERE c.company_id = i.company_id AND c.is_investor AND c.is_active AND NOT c.is_deleted AND lower(c.email) = lower(i.email))
    END);

-- 5. Investors linked to a user who is not an investor account, or who is a company member.
SELECT 'investor: linked user is not an external investor account' AS finding, i.id, i.company_id, i.project_id, i.user_id, u.role AS user_role
FROM project_investors i
LEFT JOIN users u ON u.id = i.user_id
WHERE i.is_active AND i.user_id IS NOT NULL
  AND (u.id IS NULL OR u.role <> 'investor' OR EXISTS (SELECT 1 FROM company_users m WHERE m.user_id = i.user_id));

-- 6. Client access rows that still hold an invitation token hash (the API no longer returns it).
SELECT 'client: invitation token hash stored' AS finding, a.id, a.project_id, a.email
FROM project_client_access a
WHERE a.invitation_token_hash IS NOT NULL;

-- 7. Company members who are inactive but still have live refresh tokens (deactivated before sessions were revoked).
SELECT 'member: inactive but has live refresh tokens' AS finding, m.company_id, m.user_id, count(*) AS live_tokens
FROM company_users m
JOIN refresh_tokens t ON t.user_id = m.user_id AND t.revoked_at IS NULL
WHERE NOT m.is_active
GROUP BY m.company_id, m.user_id;
