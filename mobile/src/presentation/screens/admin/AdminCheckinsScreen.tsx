import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { adminApi } from '../../../data/api/adminApi';
import type { AdminCheckinDay } from '../../../data/api/adminApi';
import { colors } from '../../theme/colors';
import type { AdminStackParamList } from './types';

function shiftDay(day: string, offset: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function formatDay(day: string): string {
  return day.split('-').reverse().join('/');
}

export const AdminCheckinsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<AdminStackParamList>>();
  const [query, setQuery] = useState<{ day?: string; page: number }>({ page: 1 });
  const [result, setResult] = useState<AdminCheckinDay | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    adminApi.listCheckins(query.day, query.page).then(
      data => { if (active) setResult(data); },
      () => { if (active) setError(true); },
    );
    return () => { active = false; };
  }, [query]);

  const load = (day: string | undefined, page = 1) => {
    setResult(null);
    setError(false);
    setQuery({ day, page });
  };

  const isToday = result?.day === result?.today;
  const hasPreviousPage = !!result && result.page > 1;
  const hasNextPage = !!result && result.page * result.pageSize < result.total;

  const changeDay = (offset: number) => {
    if (!result) return;
    const day = shiftDay(result.day, offset);
    load(day === result.today ? undefined : day);
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Voltar" style={styles.iconButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Check-in diário</Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Atualizar check-ins"
          style={styles.iconButton}
          onPress={() => load(query.day, query.page)}
        >
          <Ionicons name="refresh" size={22} color={colors.text} />
        </TouchableOpacity>
      </View>

      {result ? (
        <>
          <View style={styles.dateBar}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Dia anterior" style={styles.iconButton} onPress={() => changeDay(-1)}>
              <Ionicons name="chevron-back" size={22} color={colors.primary} />
            </TouchableOpacity>
            <View style={styles.dateSummary}>
              <Text style={styles.date}>
                {isToday ? 'Hoje, ' : ''}{formatDay(result.day)}
              </Text>
              <Text style={styles.secondary}>
                {result.total} {result.total === 1 ? 'check-in' : 'check-ins'}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Dia seguinte"
              accessibilityState={{ disabled: isToday }}
              disabled={isToday}
              style={styles.iconButton}
              onPress={() => changeDay(1)}
            >
              <Ionicons name="chevron-forward" size={22} color={isToday ? colors.textMuted : colors.primary} />
            </TouchableOpacity>
          </View>
          {!isToday && (
            <TouchableOpacity accessibilityRole="button" onPress={() => load(undefined)} style={styles.todayButton}>
              <Text style={styles.actionText}>Voltar para hoje</Text>
            </TouchableOpacity>
          )}

          <FlatList
            data={result.checkins}
            keyExtractor={item => item.userId}
            contentContainerStyle={styles.list}
            ListEmptyComponent={<Text style={styles.empty}>{result.total ? 'Nenhum check-in nesta página.' : 'Nenhum check-in nesse dia.'}</Text>}
            renderItem={({ item }) => (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => navigation.navigate('AdminUserDetail', { userId: item.userId })}
                style={styles.card}
              >
                <View style={styles.person}>
                  <Text style={styles.company}>{item.companyName || item.email}</Text>
                  {!!item.companyName && <Text style={styles.secondary}>{item.email}</Text>}
                  {item.rewarded && <Text style={styles.reward}>Prêmio recebido nesse dia</Text>}
                </View>
                <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
              </TouchableOpacity>
            )}
            ListFooterComponent={hasPreviousPage || hasNextPage ? (
              <View style={styles.pagination}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !hasPreviousPage }}
                  disabled={!hasPreviousPage}
                  style={styles.pageButton}
                  onPress={() => load(result.day, result.page - 1)}
                >
                  <Text style={!hasPreviousPage ? styles.secondary : styles.actionText}>Anterior</Text>
                </TouchableOpacity>
                <Text style={styles.secondary}>Página {result.page}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !hasNextPage }}
                  disabled={!hasNextPage}
                  style={styles.pageButton}
                  onPress={() => load(result.day, result.page + 1)}
                >
                  <Text style={!hasNextPage ? styles.secondary : styles.actionText}>Próxima</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          />
        </>
      ) : error ? (
        <View style={styles.message}>
          <Text style={styles.secondary}>Não foi possível carregar os check-ins.</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => load(query.day, query.page)} style={styles.pageButton}>
            <Text style={styles.actionText}>Tentar novamente</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ActivityIndicator accessibilityLabel="Carregando check-ins" color={colors.primary} style={styles.message} />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 8, gap: 8 },
  title: { flex: 1, fontSize: 22, fontWeight: '800', color: colors.text },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dateBar: {
    flexDirection: 'row', alignItems: 'center', margin: 16, marginBottom: 0, padding: 8,
    borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  dateSummary: { flex: 1, alignItems: 'center', gap: 2 },
  date: { fontSize: 16, fontWeight: '700', color: colors.text },
  todayButton: { minHeight: 44, alignSelf: 'center', justifyContent: 'center' },
  list: { padding: 16, gap: 8 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14,
    borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  person: { flex: 1, gap: 3 },
  company: { fontSize: 15, fontWeight: '700', color: colors.text },
  secondary: { fontSize: 13, color: colors.textSecondary },
  reward: { fontSize: 12, fontWeight: '600', color: colors.greenDark },
  empty: { textAlign: 'center', marginVertical: 28, color: colors.textSecondary },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, gap: 12 },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  pageButton: { minHeight: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 14, fontWeight: '700', color: colors.primary },
});
