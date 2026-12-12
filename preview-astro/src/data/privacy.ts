import { readFileSync } from 'node:fs';
import seed from '../../../config/site-privacy.json';

// Production builds pin the inline fallback to the same CMS edition as the legal pages.
const snapshot = process.env.ELEGSO_PUBLISHED_PRIVACY_CONFIG;
export const policy: typeof seed = snapshot ? JSON.parse(readFileSync(snapshot, 'utf8')) : seed;
