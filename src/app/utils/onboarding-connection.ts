import type { EasyPostEnvironment } from '../types/easypost.model';

export async function checkEasyPostConnection(
  environment: EasyPostEnvironment,
  suppliedKey: string,
  request: typeof fetch = fetch,
): Promise<'valid' | 'invalid' | 'timeout' | 'unavailable'> {
  const key = suppliedKey.trim();
  const prefix = environment === 'TEST' ? 'EZTK' : 'EZAK';
  if (!key.startsWith(prefix) || key.length < 12 || key.length > 256 || /\s/.test(key)) return 'invalid';
  try {
    const response = await request('https://api.easypost.com/v2/addresses?page_size=1', {
      method: 'GET',
      headers: { Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}` },
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });
    if (response.ok) return 'valid';
    if (response.status === 401 || response.status === 403) return 'invalid';
    return 'unavailable';
  } catch (error) {
    return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
      ? 'timeout'
      : 'unavailable';
  }
}
