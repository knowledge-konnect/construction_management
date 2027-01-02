/** The GST inside an amount that has it already: 180 in a bill of 1,180 at 18%. */
export const gstInside = (amount: number, rate: number) => Math.round(((amount * rate) / (100 + rate) + Number.EPSILON) * 100) / 100;

export type GstChoice = '0' | '5' | '18' | 'other';

/** The choice that a saved bill opens with. */
export function gstChoiceOf(amount: number, gst: number): GstChoice {
    if (!gst) return '0';
    return gst === gstInside(amount, 5) ? '5' : gst === gstInside(amount, 18) ? '18' : 'other';
}
