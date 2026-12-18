const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const mobile = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const config = JSON.parse(fs.readFileSync(path.join(mobile, 'app.json'), 'utf8')).expo;
const metadata = JSON.parse(fs.readFileSync(path.join(mobile, 'dist/metadata.json'), 'utf8'));
const home = fs.readFileSync(path.join(mobile, 'src/presentation/screens/HomeScreen.tsx'), 'utf8');
assert.equal((home.match(/<AssistantEntryCard\b/g) || []).length, 1, 'Assistant entry appears once');
assert(/<AssistantEntryCard[^\n]+\/>\s*<View style=\{s.qaGrid\}>/.test(home), 'Assistant entry must be directly above the quick actions');
for (const platform of ['ios', 'android']) {
  const bundle = fs.readFileSync(path.join(mobile, 'dist', metadata.fileMetadata[platform].bundle));
  for (const phrase of [
    'Filtrar vendas por data', 'Lucro parcial', 'Entenda o lucro',
    'Venda avulsa', 'Confirmar e salvar', 'assistant-mascot', 'whats_new_ai_assistant_2026_12',
  ]) assert(bundle.includes(Buffer.from(phrase)) || bundle.includes(Buffer.from(phrase, 'utf16le')), `${platform}: missing ${phrase}`);
  console.log(`PASS ${config.runtimeVersion} ${platform}: sales, partial profit, assistant actions, mascot and news are included.`);
}
