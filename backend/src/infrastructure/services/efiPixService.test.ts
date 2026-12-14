import { EventEmitter } from 'node:events';
import { request } from 'node:https';
import { Readable } from 'node:stream';
import { createEfiPixCharge, getEfiPixCharge } from './efiPixService';

jest.mock('node:https', () => ({ Agent: jest.fn(), request: jest.fn() }));

test('sends the immediate charge amount in the format accepted by Efí', async () => {
  const previousEnv = process.env;
  process.env = {
    ...previousEnv,
    EFI_PIX_ENVIRONMENT: 'sandbox',
    EFI_PIX_CLIENT_ID: 'test-id',
    EFI_PIX_CLIENT_SECRET: 'test-secret',
    EFI_PIX_CERTIFICATE_BASE64: 'dGVzdA==',
    EFI_PIX_KEY: 'test@example.invalid',
  };
  const sent: { path: string; payload: object }[] = [];
  jest.mocked(request).mockImplementation(((options: { method: string; path: string }, callback: (response: Readable) => void) => {
    const req = new EventEmitter();
    return Object.assign(req, {
      end(body?: string) {
        if (body) sent.push({ path: options.path, payload: JSON.parse(body) });
        const auth = options.path === '/oauth/token';
        const missing = options.method === 'GET';
        const payload = auth ? { access_token: 'test-token', expires_in: 3600 }
          : missing ? { nome: options.path.endsWith('/invalid') ? 'json_invalido' : 'cobranca_nao_encontrada' }
            : { status: 'ATIVA' };
        callback(Object.assign(Readable.from([JSON.stringify(payload)]), { statusCode: auth ? 200 : missing ? 400 : 201 }));
      },
    });
  }) as typeof request);

  try {
    await expect(getEfiPixCharge('f6db23b2ecc646cbbea0d5de9ae255bf')).resolves.toBeNull();
    await expect(getEfiPixCharge('invalid')).rejects.toThrow('HTTP 400');
    await createEfiPixCharge('f6db23b2ecc646cbbea0d5de9ae255bf', 1, 1500);
    expect(sent[1]).toEqual({
      path: '/v2/cob/f6db23b2ecc646cbbea0d5de9ae255bf',
      payload: {
        calendario: { expiracao: 1500 },
        valor: { original: '0.01' },
        chave: 'test@example.invalid',
        solicitacaoPagador: 'Assinatura DocePreço',
      },
    });
  } finally {
    process.env = previousEnv;
  }
});
