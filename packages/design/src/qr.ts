// QR matrix encoder wrapper so both Svelte components and knip trace the uqr dependency cleanly.
import { encode } from 'uqr';

export const qrMatrix = (value: string) => encode(value, { ecc: 'M', border: 2 });
