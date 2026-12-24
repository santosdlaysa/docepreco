import { useEffect, useState } from 'react';
import { AssistantQuestionsHistory } from '../components/AssistantQuestionsHistory';
import { api, type AssistantUsage } from '../lib/api';

export function AssistantUsagePage() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<AssistantUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setData(null);
    api.getAssistantUsage(days)
      .then(result => { if (active) setData(result); })
      .catch(() => { if (active) setError('Não foi possível carregar os dados do assistente.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [days, reload]);

  const cards = data ? [
    ['Pessoas que acessaram', data.totals.visitors],
    ['Pessoas que perguntaram', data.totals.users],
    ['Acessos', data.totals.opens],
    ['Perguntas respondidas', data.totals.questions],
  ] as const : [];

  return <section className="space-y-6 text-gray-900 dark:text-gray-100">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold">Uso do assistente</h1>
        <p className="text-sm text-gray-600 dark:text-gray-300">Pessoas distintas, acessos e perguntas nos últimos dias.</p>
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor="assistant-usage-days" className="text-sm font-medium">Período</label>
        <select id="assistant-usage-days" value={days} onChange={event => setDays(Number(event.target.value) as 7 | 30 | 90)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800">
          <option value={7}>7 dias</option>
          <option value={30}>30 dias</option>
          <option value={90}>90 dias</option>
        </select>
        <button type="button" onClick={() => setReload(value => value + 1)} className="rounded-lg border px-3 py-2 text-sm dark:border-gray-700">Atualizar</button>
      </div>
    </div>
    <p className="rounded-xl bg-blue-50 p-4 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100">
      A contagem começa quando o registro desta função entra em produção. Os dias seguem o horário de Manaus. Pessoas que usaram no celular e na web podem aparecer nas duas plataformas.
    </p>
    <AssistantQuestionsHistory key={days + ':' + reload} days={days} reload={reload} />
    {loading && <p role="status">Carregando dados...</p>}
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {data && !loading && <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value]) => <div key={label} className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
          <p className="text-sm text-gray-600 dark:text-gray-300">{label}</p>
          <p className="mt-2 text-3xl font-bold">{value.toLocaleString('pt-BR')}</p>
        </div>)}
      </div>
      <div className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
        <h2 className="font-semibold">Quem fez perguntas por plataforma</h2>
        <div className="mt-3 flex gap-8 text-sm">
          <p>Aplicativo <strong>{data.totals.mobile_users.toLocaleString('pt-BR')}</strong></p>
          <p>Web <strong>{data.totals.web_users.toLocaleString('pt-BR')}</strong></p>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-gray-50 dark:bg-gray-900"><tr>
            <th className="px-4 py-3">Dia</th><th className="px-4 py-3">Pessoas que acessaram</th>
            <th className="px-4 py-3">Pessoas que perguntaram</th><th className="px-4 py-3">Acessos</th><th className="px-4 py-3">Perguntas</th>
          </tr></thead>
          <tbody>
            {data.daily.map(row => <tr key={row.day} className="border-t border-gray-100 dark:border-gray-700">
              <td className="px-4 py-3">{row.day.split('-').reverse().join('/')}</td>
              <td className="px-4 py-3">{row.visitors}</td><td className="px-4 py-3">{row.users}</td>
              <td className="px-4 py-3">{row.opens}</td><td className="px-4 py-3">{row.questions}</td>
            </tr>)}
            {!data.daily.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-500">Nenhum uso registrado no período.</td></tr>}
          </tbody>
        </table>
      </div>
    </>}
  </section>;
}
