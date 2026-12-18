import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';

export function AssistantEntryCard({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel="Abrir Assistente DocePreço"
      accessibilityHint="Tire dúvidas e prepare cadastros por mensagem"
      activeOpacity={0.85}
      onPress={onPress}
      style={styles.card}
    >
      <View style={styles.icon}><Ionicons name="chatbubbles" size={25} color="#fff" /></View>
      <View style={styles.body}>
        <Text style={styles.title}>Assistente DocePreço</Text>
        <Text style={styles.subtitle}>Tire dúvidas e cadastre ingredientes, receitas e vendas.</Text>
        <View style={styles.action}>
          <Text style={styles.actionText}>Abrir conversa</Text>
          <Ionicons name="arrow-forward" size={16} color={colors.primaryDark} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
    marginHorizontal: 18, marginBottom: 16, padding: 16,
    borderRadius: 18, backgroundColor: colors.primaryDark,
  },
  icon: {
    width: 44, height: 44, borderRadius: 14, alignItems: 'center',
    justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)',
  },
  body: { flex: 1 },
  title: { color: '#fff', fontSize: 19, fontWeight: '700' },
  subtitle: { color: '#fff', fontSize: 14, lineHeight: 20, marginTop: 3 },
  action: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8,
    marginTop: 12, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#fff',
  },
  actionText: { color: colors.primaryDark, fontSize: 14, fontWeight: '700' },
});
