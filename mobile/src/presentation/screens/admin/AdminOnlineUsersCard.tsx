import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useState } from 'react';
import { AppState, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { adminApi, type AdminOnlineUsersSnapshot } from '../../../data/api/adminApi';
import { colors } from '../../theme/colors';

type PresenceState =
  | { status: 'loading' | 'unavailable' }
  | { status: 'ready'; snapshot: AdminOnlineUsersSnapshot };

const REFRESH_INTERVAL_MS = 15_000;

export function AdminOnlineUsersCard() {
  const [presence, setPresence] = useState<PresenceState>({ status: 'loading' });
  const [open, setOpen] = useState(false);

  useFocusEffect(useCallback(() => {
    let request: AbortController | undefined;

    const cancelRequest = () => {
      request?.abort();
      request = undefined;
    };

    const refresh = async () => {
      if (AppState.currentState !== 'active' || request) return;

      const controller = new AbortController();
      request = controller;
      try {
        const snapshot = await adminApi.getOnlineUsers(controller.signal);
        if (!controller.signal.aborted) setPresence({ status: 'ready', snapshot });
      } catch {
        if (!controller.signal.aborted) setPresence({ status: 'unavailable' });
      } finally {
        if (request === controller) request = undefined;
      }
    };

    setPresence({ status: 'loading' });
    void refresh();
    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void refresh();
      } else {
        cancelRequest();
        setPresence({ status: 'loading' });
      }
    });

    return () => {
      clearInterval(timer);
      subscription.remove();
      cancelRequest();
    };
  }, []));

  const snapshot = presence.status === 'ready' ? presence.snapshot : null;
  const count = snapshot?.users.length;
  const description = snapshot ? 'Toque para ver a lista' : presence.status === 'unavailable' ? 'Consulta indisponível' : 'Consultando…';
  const close = () => setOpen(false);

  return (
    <>
      <Pressable
        style={styles.card}
        onPress={() => setOpen(true)}
        disabled={!snapshot}
        accessibilityRole="button"
        accessibilityLabel={count === undefined ? 'Online agora' : `Online agora, ${count} contas`}
        accessibilityHint="Abre a lista de contas online"
      >
        <View style={styles.icon}>
          <Ionicons name="pulse-outline" color={colors.green} size={22} />
        </View>
        <View style={styles.cardText}>
          <Text style={styles.title}>Online agora</Text>
          <Text style={styles.description}>{description}</Text>
        </View>
        <Text style={styles.count}>{count ?? '—'}</Text>
        <Ionicons name="chevron-forward" color={colors.textMuted} size={18} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
          <View style={styles.panel} accessibilityViewIsModal>
            <View style={styles.panelHeader}>
              <View style={styles.cardText}>
                <Text style={styles.title}>Online agora</Text>
                {snapshot && (
                  <Text style={styles.description}>
                    Contas com atividade nos últimos {snapshot.windowSeconds} segundos.
                  </Text>
                )}
              </View>
              <Pressable onPress={close} hitSlop={12} accessibilityRole="button" accessibilityLabel="Fechar">
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>
            <FlatList
              style={styles.list}
              data={snapshot?.users ?? []}
              keyExtractor={user => user.id}
              ListEmptyComponent={(
                <Text style={styles.empty}>
                  {snapshot
                    ? 'Nenhuma conta online agora.'
                    : presence.status === 'unavailable'
                      ? 'Não foi possível atualizar a lista.'
                      : 'Consultando…'}
                </Text>
              )}
              renderItem={({ item }) => (
                <View style={styles.row}>
                  <View style={styles.cardText}>
                    <Text style={styles.userName} numberOfLines={1}>{item.companyName}</Text>
                    <Text style={styles.description} numberOfLines={1}>{item.email}</Text>
                  </View>
                  <Text style={styles.description}>{new Date(item.lastSignalAt).toLocaleTimeString('pt-BR')}</Text>
                </View>
              )}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 16, padding: 14, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  icon: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center', backgroundColor: '#DCFCE7' },
  cardText: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontSize: 15, fontWeight: '700', color: colors.text },
  description: { fontSize: 12, color: colors.textSecondary },
  count: { fontSize: 23, fontWeight: '800', color: colors.text },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.45)' },
  panel: { width: '100%', maxWidth: 500, maxHeight: '82%', backgroundColor: colors.surface, borderRadius: 18, overflow: 'hidden' },
  panelHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  list: { flexGrow: 0, flexShrink: 1 },
  empty: { paddingHorizontal: 16, paddingBottom: 18, fontSize: 13, color: colors.textSecondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  userName: { fontSize: 14, fontWeight: '700', color: colors.text },
});
