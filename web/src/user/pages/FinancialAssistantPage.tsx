import { useRef, useState } from 'react';
import { req } from '../userApi';
import { getCurrency } from '../format';
import { isDemoMode } from '../demo/demoMode';

type Context = { recipeId?: string; quantity?: number; salePrice?: number; margin?: number; draftName?: string; totalCost?: number; targetProfit?: number };
type Message = { role: 'user' | 'assistant'; text: string };
type Reply = { context: Context; reply: string; choices?: string[] };

export function FinancialAssistantPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [context, setContext] = useState<Context>({});
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [choices, setChoices] = useState<string[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const send = async (value = input) => {
    const message = value.trim();
    if (!message || busy) return;
    if (isDemoMode()) { setError('Entre na sua conta para consultar suas receitas.'); return; }
    setBusy(true); setError(''); setInput(''); setChoices([]);
    setMessages(m => [...m, { role: 'user', text: message }]);
    try {
      const result = await req<Reply>('/financial-assistant', {
        method: 'POST', body: JSON.stringify({ message, context, currency: getCurrency() }),
      });
      setContext(result.context ?? {}); setChoices(result.choices ?? []);
      setMessages(m => [...m, { role: 'assistant', text: result.reply }]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível consultar agora.'); }
    finally { setBusy(false); requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'nearest' })); }
  };
  return <section className="max-w-3xl mx-auto space-y-4">
    <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Assistente financeiro</h1>
    <p className="text-sm text-gray-600 dark:text-gray-300">Pergunte sobre custos, preços e ingredientes. Ao enviar, sua pergunta e nomes das receitas podem ser enviados à OpenAI.</p>
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-3">
      {!messages.length && ['Quanto cobrar por uma receita?', 'Qual o custo para produzir 50 unidades?'].map(p =>
        <button key={p} onClick={() => void send(p)} className="block text-left rounded-lg bg-primary-50 dark:bg-gray-700 px-3 py-2 text-sm">{p}</button>)}
      {messages.map((m, i) => <div key={i} className={`rounded-xl p-4 whitespace-pre-wrap text-sm ${m.role === 'user' ? 'ml-8 bg-primary-50 dark:bg-gray-700' : 'mr-4 bg-gray-50 dark:bg-gray-800'}`}>{m.text}</div>)}
      {choices.map(name => <button key={name} disabled={busy} onClick={() => void send(name)} className="rounded-lg border px-3 py-1 mr-2 text-sm">{name}</button>)}
      {busy && <p role="status">Consultando...</p>}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <div ref={end} />
    </div>
    <form onSubmit={e => { e.preventDefault(); void send(); }} className="flex gap-2">
      <input aria-label="Sua pergunta" maxLength={1000} value={input} onChange={e => setInput(e.target.value)} placeholder="Escreva sua pergunta" className="flex-1 min-w-0 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2" />
      <button disabled={busy || !input.trim()} className="rounded-lg bg-primary-600 text-white px-4 py-2 disabled:opacity-50">Enviar</button>
    </form>
  </section>;
}
