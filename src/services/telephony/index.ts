import { PlivoProvider } from './plivoProvider.ts';
import type { TelephonyProvider } from './types.ts';

let singletonProvider: TelephonyProvider | null = null;

/**
 * Returns the active TelephonyProvider instance (Plivo).
 */
export function getTelephonyProvider(): TelephonyProvider {
  if (!singletonProvider) {
    singletonProvider = new PlivoProvider();
  }
  return singletonProvider;
}

export * from './types.ts';
export {
  PlivoProvider,
  PLIVO_API_HOST,
  explainPlivoError,
  inspectPlivoCredentialFormat,
  parsePlivoSampleRate,
  serializePlivoExtraHeaders,
} from './plivoProvider.ts';
