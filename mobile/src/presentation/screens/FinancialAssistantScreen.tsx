import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { apiClient } from '../../data/api/client';
import { isDemoMode } from '../../data/demo/demoMode';
import { useCurrency } from '../../context/CurrencyContext';
import { colors } from '../theme/colors';
import { AssistantAction, isAssistantAction, saveAssistantAction } from '../../data/api/assistantActions';
import { localSalesDate } from '../../domain/services/todaySales';

type Context = { recipeId?: string; quantity?: number; salePrice?: number; margin?: number; draftName?: string; totalCost?: number; targetProfit?: number; helpTopic?: string };
type Message = { role: 'user' | 'assistant'; text: string };

const suggestions = [
  { title: 'Quanto cobrar?', detail: 'Encontre um preço de venda', icon: 'pricetag-outline', question: 'Quanto cobrar por uma receita?' },
  { title: 'Calcular custos', detail: 'Veja o custo por unidade', icon: 'calculator-outline', question: 'Qual é o custo por unidade de uma receita?' },
  { title: 'Simular lucro', detail: 'Compare preço e resultado', icon: 'trending-up-outline', question: 'Como posso simular o lucro de uma receita?' },
  { title: 'Ajuda no app', detail: 'Aprenda a cadastrar e vender', icon: 'help-circle-outline', question: 'Como cadastrar uma receita?' },
  { title: 'Cadastrar pela conversa', detail: 'Ingredientes, receitas e vendas', icon: 'create-outline', question: 'Quero cadastrar ingredientes pela conversa' },
] as const;

const assistantMascot = require('../../../assets/assistant-mascot.png');

export function FinancialAssistantScreen() {
  const navigation = useNavigation();
  const { currency } = useCurrency();
  useEffect(() => {
    if (!isDemoMode()) {
      void apiClient.post('/financial-assistant/visit', { platform: 'mobile' }).catch(() => {});
    }
  }, []);
  const [messages, setMessages] = useState<Message[]>([]);
  const [context, setContext] = useState<Context>({});
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [actions, setActions] = useState<AssistantAction[]>([]);
  const requestActive = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const send = async (value = input) => {
    const message = value.trim();
    if (!message || requestActive.current) return;
    if (isDemoMode()) { setError('Entre na sua conta para consultar suas receitas.'); return; }
    requestActive.current = true;
    setBusy(true); setError(''); setInput(''); setChoices([]); setActions([]);
    setMessages(m => [...m, { role: 'user', text: message }]);
    try {
      const { data } = await apiClient.post('/financial-assistant', { message, context, currency, localDate: localSalesDate(), platform: 'mobile' });
      setContext(data.data.context ?? {});
      setChoices(data.data.choices ?? []);
      setActions(Array.isArray(data.data.actions) ? data.data.actions.filter(isAssistantAction).slice(0, 15) : []);
      setMessages(m => [...m, { role: 'assistant', text: data.data.reply }]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível consultar agora.'); setInput(message); }
    finally { requestActive.current = false; setBusy(false); }
  };
  const confirmActions = async () => {
    if (requestActive.current || !actions.length || isDemoMode()) return;
    requestActive.current = true;
    setBusy(true); setError('');
    const pending = [...actions];
    setActions([]);
    let completed = 0;
    try {
      for (const action of pending) {
        await saveAssistantAction(action);
        completed++;
      }
      setContext({});
      setMessages(m => [...m, { role: 'assistant', text: `${completed === 1 ? 'Cadastro salvo' : completed + ' cadastros salvos'} com sucesso. Você pode conferir os dados nas respectivas listas do app.` }]);
    } catch (e: any) {
      setContext({});
      const reason = e instanceof Error ? e.message : '';
      setMessages(m => [...m, { role: 'assistant', text: `${completed ? completed + ' cadastro(s) confirmado(s). ' : ''}Não consegui confirmar todos os cadastros. ${reason} Confira as listas do app antes de tentar novamente, pois uma falha de conexão pode ocorrer após o salvamento.` }]);
    } finally { requestActive.current = false; setBusy(false); }
  };
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.pinkBg3 }}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" onPress={() => navigation.goBack()} style={styles.back}>
          <Ionicons name="chevron-back" size={20} color={colors.primaryDark} />
          <Text style={styles.backText}>Voltar</Text>
        </TouchableOpacity>
        <View style={styles.heading}>
          <Image source={assistantMascot} style={styles.headerMascot} resizeMode="contain" accessible={false} />
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Assistente DocePreço</Text>
            <Text style={styles.subtitle}>Cadastre ingredientes, receitas e vendas por mensagem</Text>
          </View>
        </View>
      </View>
      <ScrollView ref={scroll} onContentSizeChange={() => { if (messages.length) scroll.current?.scrollToEnd({ animated: true }); }}
        style={{ flex: 1 }} contentContainerStyle={styles.conversation} keyboardShouldPersistTaps="handled">
        {!messages.length && <>
          <View style={styles.welcomeRow}>
            <View style={styles.welcomeCopy}>
              <Text style={styles.welcome}>Como posso ajudar?</Text>
              <Text style={styles.subtitle}>Escolha uma conversa para começar ou escreva sua pergunta abaixo.</Text>
            </View>
            <Image source={assistantMascot} style={styles.welcomeMascot} resizeMode="contain" accessibilityLabel="Mascote do DocePreço" />
          </View>
          {suggestions.map(item => <TouchableOpacity key={item.title} accessibilityRole="button"
            accessibilityLabel={item.title + '. ' + item.detail} onPress={() => void send(item.question)}
            activeOpacity={0.8} style={styles.suggestion}>
            <View style={styles.suggestionIcon}><Ionicons name={item.icon} size={23} color={colors.primaryDark} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.suggestionTitle}>{item.title}</Text>
              <Text style={styles.suggestionDetail}>{item.detail}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.primaryDark} />
          </TouchableOpacity>)}
        </>}
        {messages.map((m, i) => <View key={i} style={[styles.bubble, m.role === 'user' ? styles.userBubble : styles.assistantBubble]}>
          <Text style={styles.bubbleLabel}>{m.role === 'user' ? 'Você' : 'Assistente'}</Text>
          <Text selectable style={{ color: colors.text, lineHeight: 22 }}>{m.text}</Text>
        </View>)}
        {choices.map(name => <TouchableOpacity key={name} accessibilityRole="button" disabled={busy} onPress={() => void send(name)}
          style={styles.choice}><Text style={styles.backText}>{name}</Text></TouchableOpacity>)}
        {!!actions.length && <View style={styles.suggestion}>
          <View style={{ flex: 1, gap: 10 }}>
            <Text style={styles.suggestionTitle}>Revise antes de salvar</Text>
            {actions.map((a, i) => <Text key={i} style={styles.subtitle}>{a.summary}</Text>)}
            <Text style={styles.subtitle}>Para corrigir algo, escreva uma nova mensagem. Ao confirmar, estes dados serão salvos na sua conta.</Text>
            <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => void confirmActions()} style={styles.send}>
              <Text style={styles.sendText}>Confirmar e salvar</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => { setActions([]); setContext({}); setMessages(m => [...m, { role: 'assistant', text: 'Rascunho descartado. Nada foi salvo.' }]); }}>
              <Text style={styles.backText}>Descartar rascunho</Text>
            </TouchableOpacity>
          </View>
        </View>}
        {busy && <ActivityIndicator color={colors.primary} />}
        {!!error && <Text accessibilityRole="alert" style={{ color: '#b42318' }}>{error}</Text>}
      </ScrollView>
      <View style={styles.composer}>
        <Text style={styles.label}>Sua pergunta</Text>
        <TextInput accessibilityLabel="Sua pergunta" placeholder="Ex.: Quanto cobrar por 50 geladinhos?" placeholderTextColor={colors.textSecondary}
          value={input} onChangeText={setInput} maxLength={1000} editable={!busy} multiline
          textAlignVertical="top" style={styles.input} />
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Enviar pergunta" disabled={busy || !input.trim()}
          onPress={() => void send()} style={[styles.send, (busy || !input.trim()) && styles.sendDisabled]}>
          {busy ? <ActivityIndicator color="#fff" /> : <>
            <Ionicons name="send" size={18} color="#fff" />
            <Text style={styles.sendText}>Enviar pergunta</Text>
          </>}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingBottom: 14, gap: 10, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: colors.border },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 40 },
  backText: { color: colors.primaryDark, fontSize: 15, fontWeight: '700' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerMascot: { width: 54, height: 54 },
  title: { fontSize: 23, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  conversation: { padding: 16, gap: 12 },
  welcome: { fontSize: 22, fontWeight: '700', color: colors.text, marginTop: 4 },
  welcomeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 112 },
  welcomeCopy: { flex: 1, gap: 5 },
  welcomeMascot: { width: 105, height: 112 },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 76,
    borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff' },
  suggestionIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: colors.pinkBg2, alignItems: 'center', justifyContent: 'center' },
  suggestionTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  suggestionDetail: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  bubble: { padding: 14, borderRadius: 16, gap: 5 },
  userBubble: { alignSelf: 'flex-end', maxWidth: '90%', backgroundColor: colors.pinkBg2 },
  assistantBubble: { alignSelf: 'stretch', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  bubbleLabel: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
  choice: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, borderWidth: 1, borderColor: colors.primaryDark, backgroundColor: '#fff' },
  composer: { padding: 14, gap: 8, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.border },
  label: { color: colors.text, fontSize: 15, fontWeight: '700' },
  input: {
    minHeight: 64, maxHeight: 140, padding: 12, borderWidth: 1.5, borderColor: colors.primaryDark,
    borderRadius: 12, backgroundColor: '#fff', color: colors.text, fontSize: 16,
  },
  send: {
    minHeight: 48, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8,
    backgroundColor: colors.primaryDark, borderRadius: 12,
  },
  sendDisabled: { backgroundColor: '#8B6475' },
  sendText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
