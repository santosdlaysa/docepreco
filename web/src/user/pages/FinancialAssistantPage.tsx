import { useEffect, useRef, useState } from 'react';
import { Send, Tag, Calculator, TrendingUp, CircleHelp, MessagesSquare, ChevronRight } from 'lucide-react';
import { req } from '../userApi';
import { getCurrency } from '../format';
import { isDemoMode } from '../demo/demoMode';

type Context = { recipeId?: string; quantity?: number; salePrice?: number; margin?: number; draftName?: string; totalCost?: number; targetProfit?: number; helpTopic?: string };
type Message = { role: 'user' | 'assistant'; text: string };
type Reply = { context: Context; reply: string; choices?: string[] };

const suggestions = [
  { title: 'Quanto cobrar?', detail: 'Encontre um preço de venda', icon: Tag, question: 'Quanto cobrar por uma receita?' },
  { title: 'Calcular custos', detail: 'Veja o custo por unidade', icon: Calculator, question: 'Qual é o custo por unidade de uma receita?' },
  { title: 'Simular lucro', detail: 'Compare preço e resultado', icon: TrendingUp, question: 'Como posso simular o lucro de uma receita?' },
  { title: 'Ajuda no app', detail: 'Aprenda a cadastrar e vender', icon: CircleHelp, question: 'Como cadastrar uma receita?' },
];

export function FinancialAssistantPage() {
  useEffect(() => {
    if (!isDemoMode()) {
      void req('/financial-assistant/visit', { method: 'POST', body: JSON.stringify({ platform: 'web' }) }).catch(() => {});
    }
  }, []);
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
        method: 'POST', body: JSON.stringify({ message, context, currency: getCurrency(), platform: 'web' }),
      });
      setContext(result.context ?? {}); setChoices(result.choices ?? []);
      setMessages(m => [...m, { role: 'assistant', text: result.reply }]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível consultar agora.'); setInput(message); }
    finally { setBusy(false); requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'nearest' })); }
  };
  return <section className="max-w-3xl mx-auto space-y-4">
    <header className="flex items-center gap-3 rounded-2xl bg-primary-700 p-5 text-white">
      <span className="rounded-xl bg-white/20 p-3"><MessagesSquare size={25} /></span>
      <div><h1 className="text-2xl font-bold">Assistente DocePreço</h1><p className="text-sm text-white/90">Receitas, custos e preços</p></div>
    </header>
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-3" aria-live="polite">
      {!messages.length && <>
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">Como posso ajudar?</h2>
        <p className="text-sm text-gray-600 dark:text-gray-300">Escolha uma conversa para começar ou escreva sua pergunta abaixo.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {suggestions.map(({ title, detail, icon: Icon, question }) => <button key={title} onClick={() => void send(question)}
            className="flex items-center gap-3 rounded-xl border border-primary-200 dark:border-gray-600 p-4 text-left hover:bg-primary-50 dark:hover:bg-gray-700 focus-visible:ring-2 focus-visible:ring-primary-500">
            <span className="rounded-xl bg-primary-50 dark:bg-gray-700 p-3 text-primary-700 dark:text-primary-300"><Icon size={22} /></span>
            <span className="flex-1"><strong className="block text-gray-900 dark:text-white">{title}</strong>
              <span className="text-sm text-gray-600 dark:text-gray-300">{detail}</span></span>
            <ChevronRight size={18} className="text-primary-700 dark:text-primary-300" />
          </button>)}
        </div>
      </>}
      {messages.map((m, i) => <div key={i} className={`rounded-xl p-4 whitespace-pre-wrap text-sm text-gray-900 dark:text-white ${m.role === 'user' ? 'ml-8 bg-primary-50 dark:bg-gray-700' : 'mr-4 bg-gray-50 dark:bg-gray-800'}`}>
        <strong className="mb-1 block text-xs text-primary-700 dark:text-primary-300">{m.role === 'user' ? 'Você' : 'Assistente'}</strong>{m.text}
      </div>)}
      {choices.map(name => <button key={name} disabled={busy} onClick={() => void send(name)} className="rounded-full border border-primary-500 text-primary-700 dark:text-primary-300 px-4 py-2 mr-2 text-sm">{name}</button>)}
      {busy && <p role="status">Consultando...</p>}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <div ref={end} />
    </div>
    <form onSubmit={e => { e.preventDefault(); void send(); }} className="space-y-2 rounded-xl border border-primary-200 dark:border-gray-600 bg-white dark:bg-gray-800 p-4">
      <label htmlFor="assistant-question" className="block font-semibold text-gray-900 dark:text-white">Sua pergunta</label>
      <textarea id="assistant-question" maxLength={1000} rows={3} value={input} onChange={e => setInput(e.target.value)}
        placeholder="Ex.: Quanto cobrar por 50 geladinhos?" disabled={busy}
        className="w-full rounded-lg border border-primary-500 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-500" />
      <button disabled={busy || !input.trim()} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary-700 hover:bg-primary-800 text-white font-semibold px-5 py-3 disabled:opacity-50">
        <Send size={18} /> {busy ? 'Consultando...' : 'Enviar pergunta'}
      </button>
    </form>
  </section>;
}
