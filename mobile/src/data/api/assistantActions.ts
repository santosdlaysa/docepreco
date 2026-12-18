import { apiClient } from './client';

export type AssistantAction = { method: 'POST' | 'PUT'; path: string; payload: Record<string, unknown>; summary: string };

export function isAssistantAction(value: unknown): value is AssistantAction {
  if (!value || typeof value !== 'object') return false;
  const a = value as AssistantAction;
  const allowed = a.method === 'POST' ? /^\/(ingredients|recipes|sales)$/.test(a.path)
    : a.method === 'PUT' && /^\/ingredients\/[a-zA-Z0-9-]+$/.test(a.path);
  return allowed && typeof a.summary === 'string' && !!a.payload && typeof a.payload === 'object' && !Array.isArray(a.payload);
}

// Each request uses the app's existing authenticated and validated create/update route.
export async function saveAssistantAction(action: AssistantAction): Promise<void> {
  if (!isAssistantAction(action)) throw new Error('Cadastro inválido. Prepare o resumo novamente.');
  await apiClient.request({ method: action.method, url: action.path, data: action.payload });
}
