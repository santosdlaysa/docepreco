import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { api } from '../lib/api';

export function ReportsPage() {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  async function downloadReport() {
    setDownloading(true);
    setError('');

    try {
      const file = await api.downloadRegistrationSubscriptionReport();
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'docepreco-cadastros-e-assinaturas.xlsx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível baixar a planilha.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="space-y-5" aria-labelledby="reports-title">
      <h1 id="reports-title" className="text-xl font-bold text-gray-900 dark:text-white">Relatórios</h1>
      <div className="max-w-2xl rounded-2xl border border-gray-100 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800">
        <div className="flex items-start gap-3">
          <FileSpreadsheet size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-primary-600 dark:text-primary-400" />
          <div>
            <h2 className="font-semibold text-gray-900 dark:text-white">Cadastros e assinaturas</h2>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
              Baixe os cadastros, o histórico de assinaturas e os registros de Pix disponíveis no banco.
              O resumo mostra cadastros por Android, iOS e Web e indica quando a plataforma não foi informada.
            </p>
            <button
              type="button"
              onClick={downloadReport}
              disabled={downloading}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:cursor-wait disabled:opacity-60"
            >
              <Download size={16} aria-hidden="true" />
              <span aria-live="polite">{downloading ? 'Gerando planilha…' : 'Baixar planilha (.xlsx)'}</span>
            </button>
            {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
