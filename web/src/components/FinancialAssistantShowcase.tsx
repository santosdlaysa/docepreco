import { useEffect, useRef, useState } from "react";
import { ArrowRight, Calculator, ChefHat, Sparkles, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";

const examples = [
  {
    label: "Calcular custo",
    icon: Calculator,
    question: "Quanto custa fazer 50 brigadeiros?",
    answer: "Pelos custos cadastrados, cada brigadeiro sai por R$ 2,40. Para 50 unidades, o custo estimado é de R$ 120,00.",
  },
  {
    label: "Simular lucro",
    icon: TrendingUp,
    question: "Se eu vender 50 brigadeiros a R$ 4,00 cada, quanto sobra?",
    answer: "A venda renderia R$ 200,00. Com um custo total de R$ 120,00, o lucro estimado é de R$ 80,00.",
  },
  {
    label: "Cadastrar receita",
    icon: ChefHat,
    question: "Como cadastro uma receita no DocePreço?",
    answer: "Na tela inicial, toque em Nova receita. Informe o nome, o rendimento e os ingredientes com suas quantidades. Depois, salve a receita.",
  },
];

export function FinancialAssistantShowcase() {
  const [exampleIndex, setExampleIndex] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const example = examples[exampleIndex];

  useEffect(() => {
    if (window.location.hash === "#assistente-financeiro") {
      sectionRef.current?.scrollIntoView();
    }
  }, []);

  return (
    <section ref={sectionRef} id="assistente-financeiro" aria-labelledby="assistant-showcase-title" className="scroll-mt-24 px-5 pt-10 sm:px-8 sm:pt-16">
      <div className="mx-auto grid max-w-7xl min-w-0 gap-8 rounded-[2rem] border border-primary-100 bg-gradient-to-br from-primary-50 to-white p-5 sm:p-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-12 lg:p-12 dark:border-primary-900 dark:from-[#291721] dark:to-gray-900">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-bold text-primary-700 dark:text-primary-300">
            <Sparkles size={18} aria-hidden="true" /> IA integrada ao DocePreço
          </p>
          <h2 id="assistant-showcase-title" className="mt-3 text-balance text-3xl font-black leading-tight tracking-tight sm:text-4xl lg:text-5xl">
            Assistente Financeiro para sua confeitaria
          </h2>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-gray-700 dark:text-gray-300">
            Pergunte sobre suas receitas, descubra quanto custa produzir e simule preços de venda e lucro com base nos custos que você cadastrou. O assistente também orienta você a usar o app.
          </p>
          <Link to="/app" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-md bg-primary-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500">
            Entrar no DocePreço <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">
            No app, abra Assistente financeiro na tela inicial.
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-primary-100 bg-white p-4 shadow-sm sm:p-6 dark:border-gray-700 dark:bg-gray-900">
          <h3 className="font-bold">Exemplos de conversa</h3>
          <div role="group" aria-label="Escolha um exemplo" className="mt-3 flex flex-wrap gap-2">
            {examples.map(({ label, icon: Icon }, index) => (
              <button
                key={label}
                type="button"
                onClick={() => setExampleIndex(index)}
                aria-pressed={index === exampleIndex}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 py-1 text-sm font-semibold text-gray-700 hover:bg-primary-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 aria-pressed:border-primary-300 aria-pressed:bg-primary-50 aria-pressed:text-primary-800 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800 dark:aria-pressed:border-primary-700 dark:aria-pressed:bg-primary-900/40 dark:aria-pressed:text-primary-200"
              >
                <Icon size={16} aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
          <div aria-live="polite" aria-atomic="true" className="mt-5 space-y-2 text-sm leading-relaxed">
            <div className="ml-4 rounded-2xl rounded-br-sm bg-primary-50 px-4 py-3 text-primary-900 dark:bg-primary-900/30 dark:text-primary-100">
              <p className="font-bold">Você</p>
              <p>{example.question}</p>
            </div>
            <div className="mr-4 rounded-2xl rounded-bl-sm bg-gray-100 px-4 py-3 text-gray-800 dark:bg-gray-800 dark:text-gray-100">
              <p className="font-bold">Assistente DocePreço</p>
              <p>{example.answer}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
