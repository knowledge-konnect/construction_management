/** Shows a price as cross marks (for example "₹ ✕✕✕") until the real price is announced. */
export function MaskedPrice({ pattern = '✕✕✕', className = '' }: { pattern?: string; className?: string }) {
  return (
    <span className={className}>
      ₹ <span aria-hidden="true" className="tracking-[0.12em]">{pattern}</span>
      <span className="sr-only">Price to be announced</span>
    </span>
  );
}
