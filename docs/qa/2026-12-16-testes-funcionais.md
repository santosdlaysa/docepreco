# Verificação funcional local — 16/12/2026

## Resultado

Foram testados o backend, a web e os bundles do app usando uma cópia local sem `.env`. Nenhum pagamento, mensagem ou acesso à produção foi realizado.

| Área | Resultado |
| --- | --- |
| API, suíte original | 59 suítes passaram, 5 falharam e 1 foi ignorada. 845 testes passaram, 32 falharam e 3 foram ignorados. |
| API, diagnóstico | Em uma cópia descartável, a atualização das simulações dos testes levou a 877 testes aprovados e 3 ignorados. Os testes originais permanecem como estavam. |
| API, compilação | TypeScript passou e a compilação local foi concluída. |
| Web | TypeScript, build Vite, pré-renderização e 10 verificações de SEO passaram. Scripts de ativação, notificações e datas passaram. O teste de materiais apontou 6 imagens ausentes. |
| App | TypeScript, testes de analytics, sessão e custos unitários passaram. Expo exportou bundles Android, iOS e web. |

## Falhas e diagnóstico

- Loja online: os testes simulavam usuários sem plano Master e não simulavam a transação de pedidos. O ajuste das simulações na cópia fez a suíte passar.
- Receitas: a consulta de créditos de receitas não tinha retorno simulado. Ao fornecer a contagem, as duas suítes passaram na cópia.
- Notificações e planos: o teste usava uma data de agendamento vencida, a interface antiga de envio push e uma contagem antiga de consultas. A suíte passou após atualizar esses dados na cópia.
- Banners: faltava simular a consulta do banner existente antes de atualizar. A suíte passou com essa simulação.
- Materiais da web: faltam `fixado-01.png`, `fixado-02.png`, `fixado-03.png`, `story-01.png`, `story-02.png` e `story-03.png` em `web/public/agent-materials/2026-11-25/`.

## Ajustes e nova verificação

- Atualizadas as simulações das suítes de loja, receitas, banners e notificações. Foram acrescentados testes para impedir gravações e pedidos públicos sem o plano necessário.
- Recriadas as seis imagens ausentes em `web/public/agent-materials/2026-11-25/`. São novas artes geradas, pois os arquivos originais não foram encontrados.
- A suíte da API passou em cópia local isolada com 64 suítes e 879 testes aprovados. Uma suíte e três testes continuam ignorados.
- Todos os scripts de teste da web passaram, incluindo materiais, datas de venda, ativação, notificações e 10 verificações de SEO. O TypeScript da web passou.

## Limitações

A cobertura da API na cópia com simulações ajustadas foi de 43,91% das instruções, 35,07% das ramificações, 45,94% das funções e 44,70% das linhas. Os três testes de integração PostgreSQL foram ignorados por exigirem banco de teste explícito.

Os testes usam serviços simulados. Não foram validados pagamentos reais, entrega de Telegram ou push, autenticação com provedores externos, dispositivo físico, interface visual ou dados de produção. Os bundles Expo não substituem builds nativos e testes em dispositivos.
