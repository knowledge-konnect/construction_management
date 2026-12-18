/** Returns the link only when it is an absolute http or https URL, otherwise null. Used before putting stored links in an `href`. */
export function safeHttpUrl(value: string | null | undefined): string | null {
    const text = String(value ?? '').trim();
    if (!text) return null;
    try {
        const parsed = new URL(text);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
        return null;
    }
}
