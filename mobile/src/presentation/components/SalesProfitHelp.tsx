import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ProfitSummary } from '../../domain/services/dailyProfit';
import { colors } from '../theme/colors';

export function SalesProfitHelp({ summary, onHero = false }: { summary: ProfitSummary | null; onHero?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.container}>
      {!!summary?.missingCostCount && (
        <Text style={[styles.note, onHero && styles.lightText]}>
          {summary.amount === null
            ? 'Lucro indisponível. Nenhuma venda do período tem custo disponível.'
            : 'Lucro parcial. Apenas as vendas com custo disponível entram no cálculo do lucro.'}
          {` ${summary.missingCostCount} ${summary.missingCostCount === 1 ? 'venda sem custo disponível' : 'vendas sem custo disponível'}`}
          {summary.customSaleCount ? `, incluindo ${summary.customSaleCount} ${summary.customSaleCount === 1 ? 'avulsa' : 'avulsas'}` : ''}.
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Entenda o lucro das vendas"
        onPress={() => setOpen(true)}
        style={styles.trigger}
      >
        <Ionicons name="information-circle-outline" size={17} color={onHero ? '#fff' : colors.primary} />
        <Text style={[styles.triggerText, onHero && styles.lightText]}>Entenda o lucro das vendas</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessible={false} />
          <View style={styles.panel} accessibilityViewIsModal>
            <View style={styles.header}>
              <Text style={styles.title}>Como funciona o lucro?</Text>
              <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Fechar explicação" hitSlop={10}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.content}>
              <Text style={styles.heading}>Faturamento</Text>
              <Text style={styles.body}>Soma o valor das vendas registradas no período, incluindo as avulsas e considerando os descontos.</Text>
              <Text style={styles.heading}>Lucro estimado</Text>
              <Text style={styles.body}>Para cada venda com receita e custo disponíveis, subtraímos do valor da venda após descontos o custo unitário atual da receita multiplicado pela quantidade vendida. Depois descontamos as despesas lançadas no período.</Text>
              <Text style={styles.heading}>Vendas avulsas</Text>
              <Text style={styles.body}>Uma venda avulsa sem custo informado entra no faturamento. Seu lucro não pode ser calculado e ela fica fora do lucro parcial. Para estimar o lucro de um produto, cadastre uma receita com os custos dos ingredientes e selecione-a ao vender.</Text>
              <Text style={styles.heading}>Exemplo</Text>
              <Text style={styles.body}>Uma receita vendida por R$ 100 com custo de R$ 40 gera R$ 60 antes das despesas. Uma venda avulsa de R$ 50 aumenta o faturamento para R$ 150. O lucro parcial continua em R$ 60 se não houver despesas.</Text>
            </ScrollView>
            <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={styles.closeButton}>
              <Text style={styles.closeText}>Entendi</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 5, marginBottom: 8 },
  note: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  lightText: { color: '#fff' },
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingVertical: 5 },
  triggerText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.45)' },
  panel: { width: '100%', maxWidth: 480, maxHeight: '85%', backgroundColor: colors.surface, borderRadius: 20, padding: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flex: 1, color: colors.text, fontSize: 20, fontWeight: '800' },
  content: { gap: 7, paddingVertical: 14 },
  heading: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 4 },
  body: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  closeButton: { backgroundColor: colors.primary, borderRadius: 12, alignItems: 'center', padding: 12 },
  closeText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
