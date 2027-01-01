/** A WhatsApp link with the message ready. Without a number, WhatsApp asks whom to send it to. */
export function whatsAppUrl(mobile: string | null | undefined, message: string): string {
    const digits = (mobile ?? '').replace(/\D/g, '');
    return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(message)}`;
}
