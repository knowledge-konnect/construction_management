// Dummy env so modules that validate config at import time (server/src/auth.ts) can load in unit tests.
// No network calls are made by the tests that import them.
process.env.SUPABASE_URL ??= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test-service-role-key';
process.env.JWT_SECRET ??= 'test-jwt-secret-test-jwt-secret-test';
