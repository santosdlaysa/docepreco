import { useEffect } from 'react';
import { AppState } from 'react-native';
import { apiClient } from '../../data/api/client';

const PRESENCE_INTERVAL_MS = 20_000;

export function useOnlinePresence(enabled: boolean, sessionKey: number) {
  useEffect(() => {
    if (!enabled) return;

    let request: AbortController | undefined;

    const sendPresence = () => {
      if (AppState.currentState !== 'active' || request) return;

      const controller = new AbortController();
      request = controller;
      void apiClient.post('/auth/presence', undefined, {
        signal: controller.signal,
        timeout: 10_000,
      }).catch(() => {
        // Se a sessão continuar aberta, a próxima tentativa ocorrerá no intervalo regular.
      }).finally(() => {
        if (request === controller) request = undefined;
      });
    };

    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') sendPresence();
      else {
        request?.abort();
        request = undefined;
      }
    });
    sendPresence();
    const timer = setInterval(sendPresence, PRESENCE_INTERVAL_MS);

    return () => {
      clearInterval(timer);
      subscription.remove();
      request?.abort();
    };
  }, [enabled, sessionKey]);
}
