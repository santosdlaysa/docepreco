import { useEffect, useRef, useState } from 'react';
import { Activity, X } from 'lucide-react';
import { ModalOverlay } from '../components';
import { api, type OnlineUsersSnapshot } from '../lib/api';

const timeFormat = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'medium' });

export function OnlineUsersCard() {
  const [snapshot, setSnapshot] = useState<OnlineUsersSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let mounted = true;
    let loading = false;

    const refresh = async () => {
      if (document.visibilityState !== 'visible' || loading) return;
      loading = true;
      try {
        const data = await api.getOnlineUsers();
        if (mounted) {
          setSnapshot(data);
          setFailed(false);
        }
      } catch {
        if (mounted) {
          setSnapshot(null);
          setFailed(true);
        }
      } finally {
        loading = false;
      }
    };

    void refresh();
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  const detail = failed ? 'Consulta indisponível' : snapshot ? 'Ver contas online' : 'Consultando…';

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        disabled={!snapshot}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex min-h-28 flex-col items-start gap-1 rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-sm hover:border-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:cursor-default dark:border-gray-700 dark:bg-gray-800"
      >
        <span className="flex items-center gap-2 text-xs font-medium text-gray-500 dark:text-gray-400">
          <Activity size={15} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          Online agora
        </span>
        <span className="text-2xl font-bold text-gray-900 dark:text-white">{snapshot?.users.length ?? '—'}</span>
        <span className="text-xs text-gray-500 dark:text-gray-400">{detail}</span>
      </button>
      {open && (
        <ModalOverlay onClose={close}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="online-users-title"
            onKeyDown={event => { if (event.key === 'Escape') close(); }}
            className="rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-800"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 id="online-users-title" className="font-bold text-gray-900 dark:text-white">Online agora</h3>
                {snapshot && (
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Contas com sinal do app ou do portal nos últimos {snapshot.windowSeconds} segundos.
                  </p>
                )}
              </div>
              <button type="button" autoFocus aria-label="Fechar" onClick={close} className="rounded p-1 text-gray-500 hover:text-gray-900 dark:hover:text-white">
                <X size={20} />
              </button>
            </div>
            {!snapshot || snapshot.users.length === 0 ? (
              <p className="py-3 text-sm text-gray-500 dark:text-gray-400">
                {snapshot ? 'Nenhuma conta online agora.' : 'Não foi possível atualizar a lista.'}
              </p>
            ) : (
              <ul className="max-h-[55vh] divide-y divide-gray-100 overflow-y-auto dark:divide-gray-700">
                {snapshot.users.map(user => (
                  <li key={user.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{user.companyName}</p>
                      <p className="truncate text-xs text-gray-500 dark:text-gray-400">{user.email}</p>
                    </div>
                    <time dateTime={user.lastSignalAt} className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
                      {timeFormat.format(new Date(user.lastSignalAt))}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </ModalOverlay>
      )}
    </>
  );
}
