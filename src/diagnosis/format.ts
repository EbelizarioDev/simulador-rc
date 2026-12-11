/** Spanish number formatting for the explanations: decimal comma, real minus sign. */
export const fixed = (value: number, digits: number): string => value.toFixed(digits).replace('-', '−').replace('.', ',');

/** A threshold exactly as declared (1.2 reads "1,2", not "1,20"). */
export const plain = (value: number): string => String(value).replace('-', '−').replace('.', ',');

export const degrees = (radians: number): number => (radians * 180) / Math.PI;
