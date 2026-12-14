import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Resend } from 'resend';

interface WinbackEmailOffer {
  discountPercent: number;
  validUntilLabel: string;
}

interface ResendResponse<T> {
  data: T | null;
  error: { message: string; name: string; statusCode: number | null } | null;
  headers: Record<string, string> | null;
}

const segmentPrefix = 'Doce Preço · Reativação · ';
const completedBroadcastStatuses = new Set(['sent', 'canceled', 'cancelled']);

export function normalizeMarketingEmail(email: string): string {
  return email.trim().toLowerCase();
}

class ResendWinbackError extends Error {
  constructor(message: string, readonly statusCode: number | null) {
    super(message);
  }
}

async function resendRequest<T>(request: () => Promise<ResendResponse<T>>): Promise<T> {
  let result = await request();
  for (let attempt = 0; attempt < 2 && result.error?.name === 'rate_limit_exceeded'; attempt++) {
    const retryAfter = Number(result.headers?.['retry-after']);
    await delay((retryAfter > 0 ? retryAfter : 1) * 1000);
    result = await request();
  }
  if (result.error) {
    const { name, statusCode, message } = result.error;
    if (name === 'restricted_api_key' && statusCode === 401) {
      throw new ResendWinbackError('A chave do Resend tem permissão apenas para envio. Configure RESEND_MARKETING_API_KEY com acesso completo para usar segmentos e Broadcasts.', statusCode);
    }
    throw new ResendWinbackError(message, statusCode);
  }
  if (!result.data) throw new Error('O Resend retornou uma resposta vazia.');
  return result.data;
}

async function listPages<T extends { id: string }>(request: (after?: string) => Promise<ResendResponse<{
  data: T[];
  has_more: boolean;
}>>): Promise<T[]> {
  const items: T[] = [];
  let after: string | undefined;
  for (;;) {
    const page = await resendRequest(() => request(after));
    items.push(...page.data);
    if (!page.has_more) return items;
    const next = page.data[page.data.length - 1]?.id;
    if (!next || next === after) throw new Error('O Resend retornou uma página incompleta.');
    after = next;
  }
}

async function removeCampaignSegment(resend: Resend, segmentId: string): Promise<void> {
  try {
    await resendRequest(() => resend.segments.remove(segmentId));
  } catch (error) {
    if (!(error instanceof ResendWinbackError && error.statusCode === 404)) {
      console.warn('[Winback] Não foi possível limpar o segmento de envio:', segmentId, error);
    }
  }
}

async function cleanCompletedSegments(resend: Resend, optInSegmentId: string): Promise<void> {
  const segments = await listPages(after => resend.segments.list({ limit: 100, after }));
  const campaignSegments = segments.filter(segment => segment.id !== optInSegmentId && segment.name.startsWith(segmentPrefix));
  if (!campaignSegments.length) return;

  const broadcasts = await listPages(after => resend.broadcasts.list({ limit: 100, after }));
  for (const segment of campaignSegments) {
    const uses = broadcasts.filter(broadcast => (broadcast.segment_id ?? broadcast.audience_id) === segment.id);
    if (uses.some(broadcast => broadcast.name === segment.name) && uses.every(broadcast => completedBroadcastStatuses.has(broadcast.status))) {
      await removeCampaignSegment(resend, segment.id);
    }
  }
}

function renderOffer(offer: WinbackEmailOffer, mailingAddress: string): string {
  const safeAddress = mailingAddress.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);

  return `<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:24px 12px;background:#FFF0F3;font-family:Arial,Helvetica,sans-serif;color:#2D1B14">
  <div style="max-width:480px;margin:auto;background:#FFFFFF;border-radius:20px;overflow:hidden">
    <div style="background:#E91E8C;color:#FFFFFF;text-align:center;padding:24px">
      <h1 style="margin:0;font-size:22px">Doce Preço</h1>
    </div>
    <div style="padding:28px">
      <h2 style="margin:0 0 12px;font-size:20px">Sentimos sua falta! 💖</h2>
      <p style="line-height:1.6">Suas receitas continuam salvas. Volte com <strong>${offer.discountPercent}% de desconto no primeiro mês pelo Pix</strong>.</p>
      <p style="line-height:1.6">Entre com seu e-mail de cadastro, escolha o plano mensal e gere o Pix. O desconto aparece no pagamento, sem cupom. Oferta válida até <strong>${offer.validUntilLabel}</strong>.</p>
      <a href="https://www.doceprecoapp.com.br/app" style="display:inline-block;margin:8px 0 20px;border-radius:12px;background:#E91E8C;color:#FFFFFF;padding:12px 20px;font-weight:bold;text-decoration:none">Ver minha oferta</a>
      <p style="font-size:13px;line-height:1.5;color:#654E58">Você recebeu este e-mail porque aceitou receber ofertas do Doce Preço.<br>
        Doce Preço · ${safeAddress}<br>
        <a href="{{{RESEND_UNSUBSCRIBE_URL}}}">Cancelar inscrição</a>
      </p>
    </div>
  </div>
</body>
</html>`;
}

export async function sendWinbackBroadcast(
  emailAddresses: string[],
  offer: WinbackEmailOffer,
  verifyOffers: (emails: ReadonlySet<string>) => Promise<void>,
): Promise<{
  broadcastId: string | null;
  queuedEmails: Set<string>;
}> {
  const empty = { broadcastId: null, queuedEmails: new Set<string>() };
  if (!emailAddresses.length) return empty;

  const optInSegmentId = process.env.RESEND_WINBACK_OPT_IN_SEGMENT_ID?.trim();
  const mailingAddress = process.env.RESEND_MARKETING_POSTAL_ADDRESS?.trim();
  const apiKey = process.env.RESEND_MARKETING_API_KEY?.trim() || process.env.RESEND_API_KEY?.trim();
  if (!optInSegmentId || !mailingAddress || !apiKey) {
    const missing = [
      !optInSegmentId && 'RESEND_WINBACK_OPT_IN_SEGMENT_ID',
      !mailingAddress && 'RESEND_MARKETING_POSTAL_ADDRESS',
      !apiKey && 'RESEND_MARKETING_API_KEY',
    ].filter(Boolean);
    throw new Error(`Falta configurar ${missing.join(', ')} no servidor para os e-mails da campanha.`);
  }

  const resend = new Resend(apiKey);
  const selected = new Set(emailAddresses.map(normalizeMarketingEmail));
  const contacts = await listPages(after => resend.contacts.list({ segmentId: optInSegmentId, limit: 100, after }));
  const recipients = contacts.filter(contact => contact.unsubscribed === false && selected.has(normalizeMarketingEmail(contact.email)));
  if (!recipients.length) return empty;
  const recipientEmails = new Set(recipients.map(contact => normalizeMarketingEmail(contact.email)));

  await cleanCompletedSegments(resend, optInSegmentId);
  const name = `${segmentPrefix}${randomUUID()}`;
  // A seleção do painel tem seu próprio segmento para evitar que a campanha alcance outros contatos.
  const segment = await resendRequest(() => resend.segments.create({ name }));

  try {
    for (const contact of recipients) {
      await resendRequest(() => resend.contacts.segments.add({ contactId: contact.id, segmentId: segment.id }));
      await delay(200);
    }
    await verifyOffers(recipientEmails);
  } catch (error) {
    await removeCampaignSegment(resend, segment.id);
    throw error;
  }

  try {
    const broadcast = await resendRequest(() => resend.broadcasts.create({
      name,
      segmentId: segment.id,
      from: 'Precifica Doces <noreply@docepreco.site>',
      subject: `Sentimos sua falta! Volte com ${offer.discountPercent}% de desconto`,
      html: renderOffer(offer, mailingAddress),
      send: true,
    }));
    return { broadcastId: broadcast.id, queuedEmails: recipientEmails };
  } catch (error) {
    if (error instanceof ResendWinbackError && error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      await removeCampaignSegment(resend, segment.id);
      throw error;
    }

    // A requisição pode ter chegado ao Resend mesmo quando a resposta se perdeu.
    try {
      const { data } = await resendRequest(() => resend.broadcasts.list({ limit: 100 }));
      const accepted = data.find(broadcast => broadcast.name === name && broadcast.segment_id === segment.id
        && (broadcast.status === 'queued' || broadcast.status === 'sent'));
      if (accepted) return { broadcastId: accepted.id, queuedEmails: recipientEmails };
    } catch (lookupError) {
      console.warn('[Winback] Não foi possível confirmar o Broadcast:', segment.id, lookupError);
    }
    const unconfirmed = new Error('O Resend não confirmou se recebeu o Broadcast. Confira a lista de Broadcasts antes de repetir o envio.');
    throw Object.assign(unconfirmed, { cause: error });
  }
}
