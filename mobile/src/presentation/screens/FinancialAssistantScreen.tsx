import React, { useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { apiClient } from '../../data/api/client';
import { isDemoMode } from '../../data/demo/demoMode';
import { useCurrency } from '../../context/CurrencyContext';
import { colors } from '../theme/colors';

type Context = { recipeId?: string; quantity?: number; salePrice?: number; margin?: number; draftName?: string; totalCost?: number; targetProfit?: number };
type Message = { role: 'user' | 'assistant'; text: string };

export function FinancialAssistantScreen() {
  const navigation = useNavigation();
  const { currency } = useCurrency();
  const [messages, setMessages] = useState<Message[]>([]);
  const [context, setContext] = useState<Context>({});
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<string[]>([]);
  const [error, setError] = useState('');
  const scroll = useRef<ScrollView>(null);
  const send = async (value = input) => {
    const message = value.trim();
    if (!message || busy) return;
    if (isDemoMode()) { setError('Entre na sua conta para consultar suas receitas.'); return; }
    setBusy(true); setError(''); setInput(''); setChoices([]);
    setMessages(m => [...m, { role: 'user', text: message }]);
    try {
      const { data } = await apiClient.post('/financial-assistant', { message, context, currency });
      setContext(data.data.context ?? {});
      setChoices(data.data.choices ?? []);
      setMessages(m => [...m, { role: 'assistant', text: data.data.reply }]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível consultar agora.'); }
    finally { setBusy(false); }
  };
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.pinkBg3 }}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ padding: 16, gap: 8 }}>
        <TouchableOpacity onPress={() => navigation.goBack()}><Text style={{ color: colors.primary }}>‹ Voltar</Text></TouchableOpacity>
        <Text style={{ fontSize: 24, fontWeight: '700', color: colors.text }}>Assistente financeiro</Text>
        <Text style={{ color: colors.textSecondary }}>Pergunte sobre custos, preços e ingredientes. Ao enviar, sua pergunta e nomes das receitas podem ser enviados à OpenAI.</Text>
      </View>
      <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        {!messages.length && ['Quanto cobrar por uma receita?', 'Qual o custo para produzir 50 unidades?'].map(p =>
          <TouchableOpacity key={p} onPress={() => void send(p)} style={{ padding: 12, borderRadius: 12, backgroundColor: colors.pinkBg2 }}><Text style={{ color: colors.text }}>{p}</Text></TouchableOpacity>)}
        {messages.map((m, i) => <View key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'stretch', backgroundColor: m.role === 'user' ? colors.pinkBg2 : '#fff', padding: 14, borderRadius: 14 }}>
          <Text selectable style={{ color: colors.text, lineHeight: 22 }}>{m.text}</Text>
        </View>)}
        {choices.map(name => <TouchableOpacity key={name} disabled={busy} onPress={() => void send(name)}><Text style={{ color: colors.primary, padding: 6 }}>{name}</Text></TouchableOpacity>)}
        {busy && <ActivityIndicator color={colors.primary} />}
        {!!error && <Text accessibilityRole="alert" style={{ color: '#b42318' }}>{error}</Text>}
      </ScrollView>
      <View style={{ flexDirection: 'row', padding: 12, gap: 8 }}>
        <TextInput accessibilityLabel="Sua pergunta" placeholder="Escreva sua pergunta" value={input} onChangeText={setInput} maxLength={1000} editable={!busy}
          style={{ flex: 1, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: '#fff', color: colors.text }} />
        <TouchableOpacity disabled={busy || !input.trim()} onPress={() => void send()} style={{ backgroundColor: colors.primary, padding: 12, borderRadius: 10, justifyContent: 'center', opacity: busy || !input.trim() ? 0.6 : 1 }}>
          <Text style={{ color: '#fff', fontWeight: '700' }}>Enviar</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
