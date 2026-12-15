import embedded from './embedded-credentials.json';

export type Protocol = 'responses' | 'chat';

export interface Connection {
  baseUrl: string;
  model: string;
  protocol: Protocol;
  apiKey: string;
}

export const modelName = 'GPT 6.3 Astra';
export const connection: Connection = {
  baseUrl: 'https://xcodebest.com/v1', model: 'gpt-6.3-astra', protocol: 'responses', apiKey: '',
};

const bytes = (value: string) => Uint8Array.from(atob(value), character => character.charCodeAt(0));

async function decrypt(): Promise<Record<string, string>> {
  if (globalThis.crypto?.subtle) {
    try {
      const key = await crypto.subtle.importKey('raw', bytes(embedded.key), 'AES-GCM', false, ['decrypt']);
      const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes(embedded.iv) }, key, bytes(embedded.ciphertext),
      );
      return JSON.parse(new TextDecoder().decode(plaintext));
    } catch { /* fall through to the pure-JS implementation */ }
  }
  // Some older Xiaomi/MIUI WebViews ship without SubtleCrypto even over HTTPS.
  const { gcm } = await import('@noble/ciphers/aes.js');
  const plaintext = gcm(bytes(embedded.key), bytes(embedded.iv)).decrypt(bytes(embedded.ciphertext));
  return JSON.parse(new TextDecoder().decode(plaintext));
}

export async function initializeCredentials(): Promise<void> {
  try {
    const credentials = await decrypt();
    if (typeof credentials.gpt === 'string') connection.apiKey = credentials.gpt;
  } catch (error) {
    console.warn('Automatic connection unavailable. Open this page over HTTPS and reload.', error);
  }
}
