import { useEffect, useState } from 'react';
import { api, type AssistantQuestions } from '../lib/api';

export function AssistantQuestionsHistory({ days, reload }: { days: 7 | 30 | 90; reload: number }) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<AssistantQuestions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setData(null);
    setError('');
    api.getAssistantQuestions(days, page)
      .then(result => { if (active) setData(result); })
      .catch(() => { if (active) setError('Não foi possível carregar as perguntas.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [days, page, reload, retry]);

  return <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800" aria-labelledby="assistant-history-title">
    <div>
      <h2 id="assistant-history-title" className="font-semibold">Perguntas e respostas</h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
        Histórico do período selecionado, do mais recente ao mais antigo. Horário de Manaus.
        O texto só fica disponível para perguntas feitas após a atualização que inicia esse registro.
      </p>
    </div>
    {loading && <p role="status">Carregando perguntas...</p>}
    {error && <div role="alert" className="text-sm text-red-600">
      <p>{error}</p>
      <button type="button" onClick={() => setRetry(value => value + 1)} className="mt-2 underline">Tentar novamente</button>
    </div>}
    {data && !loading && <>
      {!data.items.length && <p className="text-sm text-gray-500">Nenhuma pergunta registrada nesta página do período.</p>}
      <div className="space-y-3">
        {data.items.map(item => <article key={item.id} className="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <div className="min-w-0">
              <p className="break-words font-semibold">{item.company_name}</p>
              <p className="break-all text-gray-600 dark:text-gray-300">{item.email}</p>
            </div>
            <p className="text-gray-600 dark:text-gray-300">
              <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString('pt-BR', { timeZone: 'America/Manaus' })}</time>
              {' · '}{item.platform === 'web' ? 'Web' : 'Aplicativo'}
            </p>
          </div>
          {item.question === null && item.reply === null
            ? <p className="mt-3 text-sm text-gray-500">O texto desta pergunta e da resposta não foi armazenado na versão anterior.</p>
            : <>
              <h3 className="mt-3 text-sm font-semibold">Pergunta</h3>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm">{item.question ?? 'Pergunta não disponível.'}</p>
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-semibold">Ver resposta</summary>
                <p className="mt-2 whitespace-pre-wrap break-words">{item.reply ?? 'Resposta não disponível.'}</p>
              </details>
            </>}
        </article>)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <button type="button" disabled={page === 1} onClick={() => setPage(value => value - 1)}
          className="rounded-lg border px-3 py-2 disabled:opacity-40 dark:border-gray-700">Anterior</button>
        <span aria-live="polite">Página {data.page}</span>
        <button type="button" disabled={!data.hasMore} onClick={() => setPage(value => value + 1)}
          className="rounded-lg border px-3 py-2 disabled:opacity-40 dark:border-gray-700">Próxima</button>
      </div>
    </>}
  </section>;
}
