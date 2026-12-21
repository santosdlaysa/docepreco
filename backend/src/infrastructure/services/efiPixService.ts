import { Agent, request } from 'node:https';
import { readFileSync } from 'node:fs';

type EfiCharge = {
  txid: string;
  status: 'ATIVA' | 'CONCLUIDA' | 'REMOVIDA_PELO_USUARIO_RECEBEDOR' | 'REMOVIDA_PELO_PSP';
  calendario: { criacao: string; expiracao: number };
  pixCopiaECola?: string;
  pix?: Array<{ txid?: string; valor: string; horario: string }>;
};

class EfiApiError extends Error {
  constructor(readonly status: number, readonly providerCode?: string) {
    super(`A API Pix da Efí retornou HTTP ${status}.`);
  }
}

let agent: Agent | undefined;
let accessToken: Promise<{ value: string; expiresAt: number }> | undefined;

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Configuração da Efí ausente: ${name}.`);
  return value;
}

async function callEfi<T>(method: string, path: string, authorization: string, body?: object): Promise<T> {
  const mode = requiredEnv('EFI_PIX_ENVIRONMENT');
  if (mode !== 'production' && mode !== 'sandbox') throw new Error('Ambiente da Efí inválido.');
  const host = mode === 'production' ? 'pix.api.efipay.com.br' : 'pix-h.api.efipay.com.br';
  const certificateBase64 = process.env.EFI_PIX_CERTIFICATE_BASE64;
  agent ??= new Agent({
    keepAlive: true,
    pfx: certificateBase64 ? Buffer.from(certificateBase64, 'base64') : readFileSync(requiredEnv('EFI_PIX_CERTIFICATE_PATH')),
  });
  const payload = body === undefined ? undefined : JSON.stringify(body);

  return new Promise((resolve, reject) => {
    const req = request({
      host,
      path,
      method,
      agent,
      signal: AbortSignal.timeout(7000),
      headers: {
        Authorization: authorization,
        Accept: 'application/json',
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    }, (res) => {
      res.setEncoding('utf8');
      let responseBody = '';
      res.on('data', (chunk) => { responseBody += chunk; });
      res.on('error', reject);
      res.on('end', () => {
        const status = res.statusCode ?? 500;
        if (status < 200 || status >= 300) {
          let providerCode: string | undefined;
          try {
            const error = JSON.parse(responseBody) as { nome?: unknown } | null;
            if (typeof error?.nome === 'string') providerCode = error.nome;
          } catch {
            // Proxies may return a non-JSON response on errors.
          }
          reject(new EfiApiError(status, providerCode));
          return;
        }
        try {
          resolve(JSON.parse(responseBody) as T);
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

async function getAccessToken(): Promise<string> {
  if (accessToken && (await accessToken).expiresAt <= Date.now()) accessToken = undefined;
  if (!accessToken) {
    const credentials = Buffer.from(`${requiredEnv('EFI_PIX_CLIENT_ID')}:${requiredEnv('EFI_PIX_CLIENT_SECRET')}`).toString('base64');
    accessToken = callEfi<{ access_token: string; expires_in: number }>(
      'POST', '/oauth/token', `Basic ${credentials}`, { grant_type: 'client_credentials' },
    ).then((response) => ({ value: response.access_token, expiresAt: Date.now() + (response.expires_in - 30) * 1000 }))
      .catch((error) => {
        accessToken = undefined;
        throw error;
      });
  }
  return (await accessToken).value;
}

export async function createEfiPixCharge(txid: string, amountCents: number, expirationSeconds: number, description = 'Assinatura DocePreço') {
  return callEfi<EfiCharge>('PUT', `/v2/cob/${txid}`, `Bearer ${await getAccessToken()}`, {
    calendario: { expiracao: expirationSeconds },
    valor: { original: (amountCents / 100).toFixed(2) },
    chave: requiredEnv('EFI_PIX_KEY'),
    solicitacaoPagador: description,
  });
}

export async function getEfiPixCharge(txid: string): Promise<EfiCharge | null> {
  try {
    return await callEfi<EfiCharge>('GET', `/v2/cob/${txid}`, `Bearer ${await getAccessToken()}`);
  } catch (error) {
    if (error instanceof EfiApiError && (error.status === 404 ||
      (error.status === 400 && error.providerCode === 'cobranca_nao_encontrada'))) return null;
    throw error;
  }
}

export async function cancelEfiPixCharge(txid: string) {
  return callEfi<EfiCharge>('PATCH', `/v2/cob/${txid}`, `Bearer ${await getAccessToken()}`, {
    status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR',
  });
}
