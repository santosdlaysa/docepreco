import { colors } from '../theme/colors';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Image,
  ImageSourcePropType,
  TextInput,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as ClipboardModule from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { typography } from '../theme/typography';
import { useToast } from '../context/ToastContext';
import { usePremium } from '../context/PremiumContext';
import { pixApi, LEGACY_MONTHLY_CENTS, PixSubscription } from '../../data/api/pixApi';
import { planConfigApi, PixPlanConfig } from '../../data/api/planConfigApi';
import { analyticsEvents, PlanInfo } from '../../data/analytics/analytics';
import { useTranslation } from 'react-i18next';

type NavProp = NativeStackNavigationProp<RootStackParamList, 'PixPayment'>;
type RouteType = RouteProp<RootStackParamList, 'PixPayment'>;

interface PixPlan {
  label: string;
  price: string;
  priceCents: number;
  pixCopyPaste: string;
  qrImage: ImageSourcePropType;
}

// Plano mensal atual (novos assinantes): R$ 14,90 — usado como fallback se o
// painel web estiver indisponível
const MONTHLY: PixPlan = {
  label: 'Mensal',
  price: 'R$ 14,90',
  priceCents: 1490,
  pixCopyPaste: '00020126330014BR.GOV.BCB.PIX011103381053280520400005303986540514.905802BR5901N6001C62150511mensalidade630450C7',
  qrImage: require('../../../assets/qrcode-pix-monthly.png'),
};

// Plano mensal legado (quem já assinou por R$ 10,00) — mantido na renovação
const MONTHLY_LEGACY: PixPlan = {
  label: 'Mensal',
  price: 'R$ 10,00',
  priceCents: 1000,
  pixCopyPaste: '00020126330014BR.GOV.BCB.PIX011103381053280520400005303986540510.005802BR5901N6001C62100506mensal63041609',
  qrImage: require('../../../assets/qrcode-pix (2).png'),
};

const ANNUAL: PixPlan = {
  label: 'Anual',
  price: 'R$ 120,00',
  priceCents: 12000,
  pixCopyPaste: '00020126330014BR.GOV.BCB.PIX0111033810532805204000053039865406120.005802BR5901N6001C62090505ANUAL6304F5D2',
  qrImage: require('../../../assets/qrcode-pix-annual.png'),
};

// Master mensal: QR e código próprios embutidos (R$ 30,00). O anual ainda não
// tem QR/código — vem do painel web quando o admin configurar.
const MASTER_QR_MONTHLY = require('../../../assets/qrcode-pix-master-monthly.png');
const MASTER_MONTHLY: PixPlan = {
  label: 'Mensal',
  price: 'R$ 30,00',
  priceCents: 3000,
  pixCopyPaste: '00020126330014BR.GOV.BCB.PIX011103381053280520400005303986540530.005802BR5901N6001C62070503***630448C1',
  qrImage: MASTER_QR_MONTHLY,
};
const MASTER_ANNUAL: PixPlan = { label: 'Anual', price: 'R$ 300,00', priceCents: 30000, pixCopyPaste: '', qrImage: ANNUAL.qrImage };

const MASTER_PURPLE = colors.purple;

// Converte a config vinda do painel web no formato usado pela tela.
// Mantém o QR embutido quando o admin não enviou uma imagem própria.
const toPlan = (label: string, cfg: PixPlanConfig, fallbackQr: ImageSourcePropType): PixPlan => ({
  label,
  price: cfg.priceLabel,
  priceCents: cfg.amountCents,
  pixCopyPaste: cfg.copyPaste,
  qrImage: cfg.qrImage ? { uri: cfg.qrImage } : fallbackQr,
});

type PlanType = 'monthly' | 'annual';

export const PixPaymentScreen: React.FC = () => {
  const { t } = useTranslation();
  const navigation = useNavigation<NavProp>();
  const route = useRoute<RouteType>();
  const { showToast } = useToast();
  const { refresh } = usePremium();

  const tier: 'premium' | 'master' = route.params?.tier === 'master' ? 'master' : 'premium';
  const isMaster = tier === 'master';
  const accent = isMaster ? MASTER_PURPLE : colors.primary;
  // Upgrade Premium → Master pagando só a diferença: a cobrança já foi criada no
  // backend antes de navegar. Aqui só mostramos o QR (o getStatus abaixo o carrega).
  const isUpgrade = route.params?.upgrade === true;
  const upgradeDiffCents = route.params?.diffCents;
  const fmtCents = (c?: number) => (typeof c === 'number' ? `R$ ${(c / 100).toFixed(2).replace('.', ',')}` : '');

  const [selectedPlan, setSelectedPlan] = useState<PlanType>(route.params?.plan === 'annual' ? 'annual' : 'monthly');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [expired, setExpired] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  // QR dinâmico retornado pelo Mercado Pago
  const [dynamicQr, setDynamicQr] = useState<{ copyPaste: string; base64: string } | null>(null);
  // Assinante legado: já pagou o mensal de R$ 10,00 — mantém esse preço na renovação
  const [legacyMonthly, setLegacyMonthly] = useState(false);
  // Config de PIX vinda do painel web (valor, código e QR). Null → usa embutido.
  const [serverMonthly, setServerMonthly] = useState<PixPlan | null>(null);
  const [serverAnnual, setServerAnnual] = useState<PixPlan | null>(null);
  const [serverMasterMonthly, setServerMasterMonthly] = useState<PixPlan | null>(null);
  const [serverMasterAnnual, setServerMasterAnnual] = useState<PixPlan | null>(null);
  // Renovação automática (Pix Automático): 'auto' assina; 'once' gera o QR avulso
  const [mode, setMode] = useState<'auto' | 'once'>('auto');
  const [subscription, setSubscription] = useState<PixSubscription | null>(null);
  // Link de autorização aberto no navegador — aguardando o usuário confirmar
  const [subWaiting, setSubWaiting] = useState(false);
  // Cupom de desconto (só no Pix comum). O desconto real é reaplicado no servidor.
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountPercent: number } | null>(null);
  const [couponChecking, setCouponChecking] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  // Desconto automático (Black Friday / win-back) — aplicado pelo servidor no PIX avulso
  const [autoOffer, setAutoOffer] = useState<{ title: string; discountPercent: number; expiresAt: string | null } | null>(null);

  const monthlyPlan = isMaster
    ? (serverMasterMonthly ?? MASTER_MONTHLY)
    : (legacyMonthly ? MONTHLY_LEGACY : (serverMonthly ?? MONTHLY));
  const annualPlan = isMaster ? (serverMasterAnnual ?? MASTER_ANNUAL) : (serverAnnual ?? ANNUAL);
  // Master é só mensal — sem aba anual.
  const showAnnual = !isMaster;
  const plan = selectedPlan === 'annual' && showAnnual ? annualPlan : monthlyPlan;
  // Plano atual para o evento de assinatura confirmada (lido dentro dos pollings)
  const analyticsPlan = useRef<PlanInfo>({ tier, period: 'monthly', method: 'pix' });
  analyticsPlan.current = { tier, period: isUpgrade ? 'upgrade' : selectedPlan, method: 'pix' };

  // Check if there's already a pending request
  useEffect(() => {
    (async () => {
      try {
        const status = await pixApi.getStatus();
        // Última cobrança PIX de R$ 10,00 → usuário tem direito ao preço antigo
        if (status?.amount_cents === LEGACY_MONTHLY_CENTS) {
          setLegacyMonthly(true);
        }
        if (status?.status === 'expired') {
          setMode('once');
          setExpired(true);
        } else if (status?.status === 'pending') {
          setSent(true);
          // Recupera QR dinâmico salvo (se existir)
          if (status.mp_qr_code && status.mp_qr_code_base64) {
            setDynamicQr({ copyPaste: status.mp_qr_code, base64: status.mp_qr_code_base64 });
          }
        }
      } catch {}
    })();
  }, []);

  // Promoção/oferta vigente: abre direto no PIX avulso, onde o desconto vale
  useEffect(() => {
    if (isUpgrade) return;
    (async () => {
      const offer = await pixApi.getDiscountOffer();
      if (offer) {
        setAutoOffer({
          title: offer.kind === 'promo' && offer.title ? offer.title : 'Oferta especial',
          discountPercent: offer.discountPercent,
          expiresAt: offer.expiresAt,
        });
        setMode('once');
      }
    })();
  }, [isUpgrade]);

  // Assinatura recorrente existente (ativa ou aguardando autorização)
  useEffect(() => {
    (async () => {
      try {
        const sub = await pixApi.getSubscription();
        if (sub && (sub.status === 'authorized' || sub.status === 'pending')) {
          setSubscription(sub);
        }
      } catch {}
    })();
  }, []);

  // Carrega valores/QR gerenciados pelo painel web
  useEffect(() => {
    (async () => {
      const cfg = await planConfigApi.getPixConfig();
      if (cfg) {
        setServerMonthly(toPlan('Mensal', cfg.monthly, MONTHLY.qrImage));
        setServerAnnual(toPlan('Anual', cfg.annual, ANNUAL.qrImage));
        if (cfg.masterMonthly) setServerMasterMonthly(toPlan('Mensal', cfg.masterMonthly, MASTER_QR_MONTHLY));
        if (cfg.masterAnnual) setServerMasterAnnual(toPlan('Anual', cfg.masterAnnual, ANNUAL.qrImage));
      }
    })();
  }, []);

  const activeCopyPaste = dynamicQr?.copyPaste || plan.pixCopyPaste;

  const handleCopyPix = async () => {
    await ClipboardModule.setStringAsync(activeCopyPaste);
    setCopied(true);
    showToast(t('pix.pixCopied'), 'success');
    setTimeout(() => setCopied(false), 3000);
  };

  // Preço final considerando o cupom aplicado (o servidor reaplica o desconto).
  // Não empilha: vale o maior entre cupom e promoção (mesma regra do servidor).
  const bestPercent = Math.max(appliedCoupon?.discountPercent ?? 0, autoOffer?.discountPercent ?? 0);
  const promoWins = !!autoOffer && autoOffer.discountPercent >= (appliedCoupon?.discountPercent ?? 0);
  const discountedCents = bestPercent > 0
    ? Math.max(0, Math.round(plan.priceCents * (100 - bestPercent) / 100))
    : plan.priceCents;

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponChecking(true);
    setCouponError(null);
    try {
      const result = await pixApi.validateCoupon(code);
      if (result) {
        setAppliedCoupon({ code, discountPercent: result.discountPercent });
        setCouponInput(code);
        showToast(`Cupom aplicado — ${result.discountPercent}% de desconto!`, 'success');
      } else {
        setAppliedCoupon(null);
        setCouponError('Cupom inválido, expirado ou esgotado.');
      }
    } catch {
      setCouponError('Não foi possível validar o cupom. Tente novamente.');
    } finally {
      setCouponChecking(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
  };

  // Gera o QR de pagamento no Mercado Pago e exibe para o usuário pagar
  const handleGenerateQr = async () => {
    setSending(true);
    try {
      const result = isUpgrade
        ? await pixApi.upgradeToMaster()
        : await pixApi.createRequest(plan.label, plan.priceCents, tier, appliedCoupon?.code);
      setDynamicQr(result.mp_qr_code && result.mp_qr_code_base64
        ? { copyPaste: result.mp_qr_code, base64: result.mp_qr_code_base64 }
        : null);
      setExpired(false);
      setSent(true);
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('pix.requestError');
      showToast(msg, 'error');
    } finally {
      setSending(false);
    }
  };

  // Cria a assinatura e abre o link do Mercado Pago onde o usuário autoriza
  // o Pix Automático uma única vez — depois disso renova sozinho.
  const handleSubscribe = async () => {
    setSending(true);
    try {
      const frequencyMonths = selectedPlan === 'annual' && showAnnual ? 12 : 1;
      const sub = await pixApi.subscribe(plan.label, plan.priceCents, tier, frequencyMonths);
      setSubscription(sub);
      if (sub.status === 'authorized') {
        showToast('Sua renovação automática já está ativa!', 'success');
        return;
      }
      if (sub.initPoint) {
        setSubWaiting(true);
        // Browser embutido: o checkout do MP abre por cima do app e, ao fechar,
        // o usuário volta direto para a tela de "aguardando autorização"
        await WebBrowser.openBrowserAsync(sub.initPoint);
      } else {
        showToast('Não foi possível gerar o link de autorização. Tente novamente.', 'error');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('pix.requestError');
      showToast(msg, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleOpenAuthorization = async () => {
    if (subscription?.initPoint) {
      await WebBrowser.openBrowserAsync(subscription.initPoint);
    }
  };

  const handleCheckSubscription = useCallback(async () => {
    setChecking(true);
    try {
      const sub = await pixApi.getSubscription();
      if (sub) setSubscription(sub);
      if (sub?.status === 'authorized') {
        analyticsEvents.subscriptionConfirmed({ ...analyticsPlan.current, method: 'pix_automatic' }, `pix_automatic:${sub.id}`);
        showToast('Renovação automática ativada! 🎉', 'success');
        await refresh();
        setSubWaiting(false);
      } else {
        showToast('Autorização ainda não confirmada. Conclua no site do Mercado Pago ou no app do seu banco.', 'info');
      }
    } catch {
      showToast(t('pix.checkError'), 'error');
    } finally {
      setChecking(false);
    }
  }, [refresh, showToast, t]);

  const handleCancelSubscription = () => {
    Alert.alert(
      'Cancelar renovação automática',
      'Seu plano continua ativo até o fim do período já pago. Deseja mesmo cancelar a renovação automática?',
      [
        { text: 'Manter', style: 'cancel' },
        {
          text: 'Cancelar renovação',
          style: 'destructive',
          onPress: async () => {
            try {
              await pixApi.cancelSubscription();
              setSubscription(null);
              setSubWaiting(false);
              showToast('Renovação automática cancelada.', 'success');
            } catch {
              showToast('Não foi possível cancelar. Tente novamente.', 'error');
            }
          },
        },
      ]
    );
  };

  const handleExpired = useCallback(() => {
    setDynamicQr(null);
    setCopied(false);
    setSent(false);
    setMode('once');
    setExpired(true);
    showToast(t('pix.expired'), 'info');
  }, [showToast, t]);

  const handleCheckStatus = useCallback(async () => {
    setChecking(true);
    try {
      const status = await pixApi.getStatus();
      if (status?.status === 'approved') {
        analyticsEvents.subscriptionConfirmed(analyticsPlan.current, `pix:${status.id}`);
        showToast(t('pix.approved'), 'success');
        await refresh();
        navigation.goBack();
        navigation.goBack();
      } else if (status?.status === 'expired') {
        handleExpired();
      } else if (status?.status === 'rejected') {
        showToast(t('pix.rejected'), 'error');
        setDynamicQr(null);
        setSent(false);
      } else {
        showToast(t('pix.stillPending'), 'info');
      }
    } catch {
      showToast(t('pix.checkError'), 'error');
    } finally {
      setChecking(false);
    }
  }, [handleExpired, refresh, navigation, showToast, t]);

  // Poll status every 15s when request is sent
  useEffect(() => {
    if (!sent) return;
    const interval = setInterval(async () => {
      try {
        const status = await pixApi.getStatus();
        if (status?.status === 'approved') {
          clearInterval(interval);
          analyticsEvents.subscriptionConfirmed(analyticsPlan.current, `pix:${status.id}`);
          showToast(t('pix.approved'), 'success');
          await refresh();
          navigation.goBack();
          navigation.goBack();
        } else if (status?.status === 'expired') {
          clearInterval(interval);
          handleExpired();
        }
      } catch {}
    }, 5000);
    return () => clearInterval(interval);
  }, [sent, handleExpired, refresh, navigation, showToast, t]);

  // Poll da autorização do Pix Automático a cada 5s enquanto o link está aberto
  useEffect(() => {
    if (!subWaiting) return;
    const interval = setInterval(async () => {
      try {
        const sub = await pixApi.getSubscription();
        if (sub?.status === 'authorized') {
          clearInterval(interval);
          setSubscription(sub);
          setSubWaiting(false);
          analyticsEvents.subscriptionConfirmed({ ...analyticsPlan.current, method: 'pix_automatic' }, `pix_automatic:${sub.id}`);
          showToast('Renovação automática ativada! 🎉', 'success');
          await refresh();
        }
      } catch {}
    }, 5000);
    return () => clearInterval(interval);
  }, [subWaiting, refresh, showToast]);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.headerBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.closeBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('pix.title')}</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {expired && <Text style={[styles.waitingSubtitle, { margin: 16 }]}>{t('pix.expired')}</Text>}
        {isUpgrade && !sent && expired ? (
          <View style={styles.waitingContainer}>
            <TouchableOpacity style={[styles.cta, { backgroundColor: accent }]} onPress={handleGenerateQr} disabled={sending}>
              {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.ctaText}>{t('pix.generateNew')}</Text>}
            </TouchableOpacity>
          </View>
        ) : isUpgrade && !sent ? (
          /* Upgrade: cobrança sendo carregada (criada no backend antes de navegar) */
          <View style={styles.waitingContainer}>
            <ActivityIndicator size="large" color={accent} />
            <Text style={[styles.waitingSubtitle, { marginTop: 16 }]}>Gerando a cobrança da diferença…</Text>
          </View>
        ) : !isUpgrade && subscription?.status === 'authorized' ? (
          /* Renovação automática ativa — painel de gestão */
          <View style={styles.waitingContainer}>
            <View style={[styles.waitingIcon, { backgroundColor: colors.greenBgSoft }]}>
              <Ionicons name="sync-circle" size={52} color={colors.success} />
            </View>
            <Text style={styles.waitingTitle}>Renovação automática ativa</Text>
            <Text style={styles.waitingSubtitle}>
              Sua assinatura {subscription.planLabel.toLowerCase()} renova sozinha via Pix Automático
              {subscription.nextPaymentDate
                ? ` — próxima cobrança em ${new Date(subscription.nextPaymentDate).toLocaleDateString('pt-BR')}`
                : ''}.
            </Text>
            <View style={styles.waitingSteps}>
              <View style={styles.waitingStep}>
                <Ionicons name="checkmark-circle" size={24} color={colors.success} />
                <Text style={styles.waitingStepText}>Autorização confirmada no seu banco</Text>
              </View>
              <View style={styles.waitingStep}>
                <Ionicons name="sync" size={24} color={colors.success} />
                <Text style={styles.waitingStepText}>Cobrança automática — sem esquecer o pagamento</Text>
              </View>
            </View>
            <TouchableOpacity style={styles.cancelSubBtn} onPress={handleCancelSubscription} activeOpacity={0.7}>
              <Text style={styles.cancelSubText}>Cancelar renovação automática</Text>
            </TouchableOpacity>
          </View>
        ) : subWaiting ? (
          /* Link de autorização aberto — aguardando o usuário confirmar */
          <View style={styles.waitingContainer}>
            <View style={styles.waitingIcon}>
              <Ionicons name="phone-portrait-outline" size={44} color={accent} />
            </View>
            <Text style={styles.waitingTitle}>Autorize o Pix Automático</Text>
            <Text style={styles.waitingSubtitle}>
              Conclua a autorização na página que abrimos. Você autoriza uma única vez — depois a assinatura renova sozinha.
            </Text>
            <View style={styles.waitingSteps}>
              <View style={styles.waitingStep}>
                <Ionicons name="checkmark-circle" size={24} color={colors.success} />
                <Text style={styles.waitingStepText}>Link de autorização gerado</Text>
              </View>
              <View style={styles.waitingStep}>
                <ActivityIndicator size="small" color={accent} style={{ width: 24 }} />
                <Text style={styles.waitingStepText}>Aguardando autorização...</Text>
              </View>
            </View>
            <TouchableOpacity
              style={[styles.cta, { marginTop: 24, alignSelf: 'stretch', backgroundColor: accent, shadowColor: accent }]}
              onPress={handleCheckSubscription}
              disabled={checking}
              activeOpacity={0.85}
            >
              {checking ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="refresh" size={20} color="#fff" />
                  <Text style={styles.ctaText}>Já autorizei — verificar</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity style={styles.linkBtn} onPress={handleOpenAuthorization} activeOpacity={0.7}>
              <Text style={[styles.linkBtnText, { color: accent }]}>Abrir link de autorização novamente</Text>
            </TouchableOpacity>
          </View>
        ) : !sent ? (
          <>
            {/* Tier banner */}
            {isMaster && (
              <View style={styles.tierBanner}>
                <Ionicons name="diamond" size={15} color={MASTER_PURPLE} />
                <Text style={styles.tierBannerText}>Plano Master</Text>
              </View>
            )}

            {/* Plan selector */}
            <View style={styles.planSelector}>
              <TouchableOpacity
                style={[styles.planTab, selectedPlan === 'monthly' && [styles.planTabActive, { borderColor: accent }]]}
                onPress={() => setSelectedPlan('monthly')}
              >
                <Text style={[styles.planTabText, selectedPlan === 'monthly' && styles.planTabTextActive]}>
                  Mensal
                </Text>
                <Text style={[styles.planTabPrice, selectedPlan === 'monthly' && [styles.planTabPriceActive, { color: accent }]]}>
                  {monthlyPlan.price}
                </Text>
              </TouchableOpacity>
              {showAnnual && (
                <TouchableOpacity
                  style={[styles.planTab, selectedPlan === 'annual' && [styles.planTabActive, { borderColor: accent }]]}
                  onPress={() => setSelectedPlan('annual')}
                >
                  <View style={styles.saveBadge}>
                    <Text style={styles.saveBadgeText}>{t('pix.save33')}</Text>
                  </View>
                  <Text style={[styles.planTabText, selectedPlan === 'annual' && styles.planTabTextActive]}>
                    Anual
                  </Text>
                  <Text style={[styles.planTabPrice, selectedPlan === 'annual' && [styles.planTabPriceActive, { color: accent }]]}>
                    {annualPlan.price}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Modo de pagamento: renovação automática (Pix Automático) ou avulso */}
            <View style={styles.modeSelector}>
              <TouchableOpacity
                style={[styles.modeCard, mode === 'auto' && [styles.modeCardActive, { borderColor: accent }]]}
                onPress={() => setMode('auto')}
                activeOpacity={0.8}
              >
                <View style={styles.modeHeader}>
                  <Ionicons name="sync" size={18} color={mode === 'auto' ? accent : colors.textMuted} />
                  <Text style={[styles.modeTitle, mode === 'auto' && { color: colors.text }]}>Pix Automático</Text>
                  <View style={[styles.recommendBadge, { backgroundColor: accent }]}>
                    <Text style={styles.recommendBadgeText}>Recomendado</Text>
                  </View>
                </View>
                <Text style={styles.modeDesc}>
                  Autorize uma única vez e a assinatura renova sozinha — sem risco de esquecer o pagamento.
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeCard, mode === 'once' && [styles.modeCardActive, { borderColor: accent }]]}
                onPress={() => setMode('once')}
                activeOpacity={0.8}
              >
                <View style={styles.modeHeader}>
                  <Ionicons name="qr-code-outline" size={18} color={mode === 'once' ? accent : colors.textMuted} />
                  <Text style={[styles.modeTitle, mode === 'once' && { color: colors.text }]}>Pix comum</Text>
                </View>
                <Text style={styles.modeDesc}>Pague com QR agora e renove manualmente a cada período.</Text>
              </TouchableOpacity>
            </View>

            {/* Instrução breve */}
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>{t('pix.howToPay')}</Text>
              {mode === 'auto' ? (
                <>
                  <View style={styles.step}>
                    <View style={styles.stepNumber}><Text style={styles.stepNumberText}>1</Text></View>
                    <Text style={styles.stepText}>Clique em "Ativar renovação automática" abaixo</Text>
                  </View>
                  <View style={styles.step}>
                    <View style={styles.stepNumber}><Text style={styles.stepNumberText}>2</Text></View>
                    <Text style={styles.stepText}>Autorize o Pix Automático na página do Mercado Pago</Text>
                  </View>
                  <View style={styles.step}>
                    <View style={styles.stepNumber}><Text style={styles.stepNumberText}>3</Text></View>
                    <Text style={styles.stepText}>Pronto — o acesso é liberado e renova sozinho todo período</Text>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.step}>
                    <View style={styles.stepNumber}><Text style={styles.stepNumberText}>1</Text></View>
                    <Text style={styles.stepText}>Clique em "Gerar QR de Pagamento" abaixo</Text>
                  </View>
                  <View style={styles.step}>
                    <View style={styles.stepNumber}><Text style={styles.stepNumberText}>2</Text></View>
                    <Text style={styles.stepText}>Escaneie o QR ou copie o código no seu banco</Text>
                  </View>
                  <View style={styles.step}>
                    <View style={styles.stepNumber}><Text style={styles.stepNumberText}>3</Text></View>
                    <Text style={styles.stepText}>Confirme o pagamento — o acesso é liberado automaticamente</Text>
                  </View>
                </>
              )}
            </View>

            {/* Promoção automática (ex.: Black Friday) — sem cupom, desconto no QR avulso */}
            {autoOffer && (
              <View style={[styles.couponCard, { borderColor: accent, borderWidth: 1.5 }]}>
                <View style={styles.couponApplied}>
                  <Ionicons name="flash" size={18} color={accent} />
                  <Text style={styles.couponAppliedText}>
                    {autoOffer.title} • {autoOffer.discountPercent}% OFF no PIX
                  </Text>
                </View>
                {mode === 'once' ? (
                  promoWins && (
                    <View style={styles.couponPriceRow}>
                      <Text style={styles.couponOldPrice}>{fmtCents(plan.priceCents)}</Text>
                      <Text style={[styles.couponNewPrice, { color: accent }]}>{fmtCents(discountedCents)}</Text>
                    </View>
                  )
                ) : (
                  <TouchableOpacity onPress={() => setMode('once')} activeOpacity={0.7}>
                    <Text style={[styles.couponLabel, { color: accent }]}>
                      O desconto vale no PIX à vista — toque para usar
                    </Text>
                  </TouchableOpacity>
                )}
                {autoOffer.expiresAt && (
                  <Text style={styles.couponLabel}>
                    Válido até {new Date(autoOffer.expiresAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                )}
              </View>
            )}

            {/* Cupom de desconto — apenas no Pix comum (o QR avulso cobra o valor final) */}
            {mode === 'once' && (
              <View style={styles.couponCard}>
                {appliedCoupon ? (
                  <>
                    <View style={styles.couponApplied}>
                      <Ionicons name="pricetag" size={18} color={colors.success} />
                      <Text style={styles.couponAppliedText}>
                        Cupom {appliedCoupon.code} • {appliedCoupon.discountPercent}% OFF
                      </Text>
                      <TouchableOpacity onPress={handleRemoveCoupon} hitSlop={8}>
                        <Ionicons name="close-circle" size={20} color={colors.textMuted} />
                      </TouchableOpacity>
                    </View>
                    <View style={styles.couponPriceRow}>
                      <Text style={styles.couponOldPrice}>{fmtCents(plan.priceCents)}</Text>
                      <Text style={[styles.couponNewPrice, { color: accent }]}>{fmtCents(discountedCents)}</Text>
                    </View>
                  </>
                ) : (
                  <>
                    <Text style={styles.couponLabel}>Tem um cupom de desconto?</Text>
                    <View style={styles.couponInputRow}>
                      <TextInput
                        value={couponInput}
                        onChangeText={(v) => { setCouponInput(v); setCouponError(null); }}
                        placeholder="Digite o código"
                        placeholderTextColor={colors.textMuted}
                        autoCapitalize="characters"
                        autoCorrect={false}
                        style={styles.couponInput}
                        onSubmitEditing={handleApplyCoupon}
                        returnKeyType="done"
                      />
                      <TouchableOpacity
                        style={[styles.couponApplyBtn, { backgroundColor: accent }, (!couponInput.trim() || couponChecking) && styles.couponApplyBtnDisabled]}
                        onPress={handleApplyCoupon}
                        disabled={!couponInput.trim() || couponChecking}
                        activeOpacity={0.85}
                      >
                        {couponChecking ? (
                          <ActivityIndicator color="#fff" size="small" />
                        ) : (
                          <Text style={styles.couponApplyText}>Aplicar</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                    {couponError && <Text style={styles.couponError}>{couponError}</Text>}
                  </>
                )}
              </View>
            )}

            {/* CTA — assina (Pix Automático) ou gera QR avulso no Mercado Pago */}
            <TouchableOpacity
              style={[styles.cta, { backgroundColor: accent, shadowColor: accent }]}
              onPress={mode === 'auto' ? handleSubscribe : handleGenerateQr}
              disabled={sending}
              activeOpacity={0.85}
            >
              {sending ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name={mode === 'auto' ? 'sync' : 'qr-code-outline'} size={20} color="#fff" />
                  <Text style={styles.ctaText}>
                    {mode === 'auto' ? 'Ativar renovação automática' : 'Gerar QR de Pagamento'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </>
        ) : (
          /* QR gerado — aguardando pagamento */
          <View style={styles.waitingContainer}>
            {dynamicQr ? (
              <>
                <Text style={[styles.waitingTitle, { marginBottom: 4 }]}>
                  {isUpgrade ? 'Falta só a diferença' : 'Pague com PIX'}
                </Text>
                {isUpgrade && (
                  <View style={[styles.tierBanner, { marginBottom: 12 }]}>
                    <Ionicons name="diamond" size={15} color={MASTER_PURPLE} />
                    <Text style={styles.tierBannerText}>
                      Upgrade para Master{upgradeDiffCents ? ` · ${fmtCents(upgradeDiffCents)}` : ''}
                    </Text>
                  </View>
                )}
                <Text style={[styles.waitingSubtitle, { marginBottom: 16 }]}>
                  {isUpgrade
                    ? 'Pague a diferença abaixo e seu plano vira Master automaticamente após a confirmação.'
                    : 'Escaneie o QR ou copie o código abaixo. O acesso é liberado automaticamente após o pagamento.'}
                </Text>

                {/* QR dinâmico do Mercado Pago */}
                <View style={styles.qrContainer}>
                  <View style={[styles.qrBorder, { borderColor: accent, shadowColor: accent }]}>
                    <Image
                      source={{ uri: `data:image/png;base64,${dynamicQr.base64}` }}
                      style={styles.qrImage}
                      resizeMode="contain"
                    />
                  </View>
                </View>

                {/* Copiar copia-e-cola */}
                <TouchableOpacity style={styles.copyCard} onPress={handleCopyPix} activeOpacity={0.7}>
                  <Ionicons name={copied ? 'checkmark-circle' : 'copy-outline'} size={22} color={copied ? colors.success : colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.copyLabel}>{t('pix.copyPaste')}</Text>
                    <Text style={styles.copyValue} numberOfLines={1} ellipsizeMode="middle">
                      {dynamicQr.copyPaste}
                    </Text>
                  </View>
                  <View style={[styles.copyBtnSmall, copied && { backgroundColor: colors.greenBgSoft }]}>
                    <Text style={[styles.copyBtnText, copied && { color: colors.success }]}>
                      {copied ? t('pix.copied') : t('pix.copy')}
                    </Text>
                  </View>
                </TouchableOpacity>

                <View style={styles.waitingSteps}>
                  <View style={styles.waitingStep}>
                    <Ionicons name="checkmark-circle" size={24} color={colors.success} />
                    <Text style={styles.waitingStepText}>QR de pagamento gerado</Text>
                  </View>
                  <View style={styles.waitingStep}>
                    <ActivityIndicator size="small" color={colors.primary} style={{ width: 24 }} />
                    <Text style={styles.waitingStepText}>Aguardando confirmação do pagamento...</Text>
                  </View>
                </View>
              </>
            ) : (
              /* Fallback: MP indisponível — exibe QR estático */
              <>
                <Text style={[styles.waitingTitle, { marginBottom: 4 }]}>Pague com PIX</Text>
                <Text style={[styles.waitingSubtitle, { marginBottom: 16 }]}>
                  Escaneie o QR ou copie o código abaixo e confirme o pagamento no seu banco.
                </Text>

                <View style={styles.qrContainer}>
                  <View style={[styles.qrBorder, { borderColor: accent, shadowColor: accent }]}>
                    <Image
                      source={plan.qrImage}
                      style={styles.qrImage}
                      resizeMode="contain"
                    />
                  </View>
                </View>

                <TouchableOpacity style={styles.copyCard} onPress={handleCopyPix} activeOpacity={0.7}>
                  <Ionicons name={copied ? 'checkmark-circle' : 'copy-outline'} size={22} color={copied ? colors.success : colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.copyLabel}>{t('pix.copyPaste')}</Text>
                    <Text style={styles.copyValue} numberOfLines={1} ellipsizeMode="middle">
                      {plan.pixCopyPaste}
                    </Text>
                  </View>
                  <View style={[styles.copyBtnSmall, copied && { backgroundColor: colors.greenBgSoft }]}>
                    <Text style={[styles.copyBtnText, copied && { color: colors.success }]}>
                      {copied ? t('pix.copied') : t('pix.copy')}
                    </Text>
                  </View>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              style={[styles.cta, { marginTop: 24 }]}
              onPress={handleCheckStatus}
              disabled={checking}
              activeOpacity={0.85}
            >
              {checking ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="refresh" size={20} color="#fff" />
                  <Text style={styles.ctaText}>{t('pix.checkStatus')}</Text>
                </>
              )}
            </TouchableOpacity>

            <Text style={styles.autoCheckNote}>{t('pix.autoCheckNote')}</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { ...typography.h3, color: colors.text },
  scroll: { padding: 20, paddingBottom: 40 },

  // Tier banner
  tierBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F4EEFD',
    borderRadius: 12,
    paddingVertical: 8,
    marginBottom: 16,
  },
  tierBannerText: { ...typography.body, color: colors.purple, fontWeight: '800' },

  // Plan selector
  planSelector: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 24,
  },
  planTab: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    position: 'relative',
  },
  planTabActive: {
    borderColor: colors.primary,
    backgroundColor: colors.cream,
  },
  planTabText: { ...typography.body, color: colors.textSecondary, fontWeight: '600' },
  planTabTextActive: { color: colors.text },
  planTabPrice: { ...typography.h3, color: colors.textMuted, fontWeight: '800', marginTop: 4 },
  planTabPriceActive: { color: colors.primary },
  saveBadge: {
    position: 'absolute',
    top: -10,
    right: 8,
    backgroundColor: colors.success,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  saveBadgeText: { ...typography.caption, color: '#fff', fontWeight: '800', fontSize: 10 },

  // Mode selector (Pix Automático × Pix comum)
  modeSelector: { gap: 10, marginBottom: 24 },
  modeCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 2,
    borderColor: colors.border,
  },
  modeCardActive: { backgroundColor: colors.cream },
  modeHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  modeTitle: { ...typography.body, color: colors.textSecondary, fontWeight: '700' },
  modeDesc: { ...typography.bodySmall, color: colors.textMuted, marginTop: 6 },
  recommendBadge: {
    marginLeft: 'auto',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  recommendBadgeText: { ...typography.caption, color: '#fff', fontWeight: '800', fontSize: 10 },

  // Subscription management
  cancelSubBtn: { marginTop: 24, paddingVertical: 12, paddingHorizontal: 16 },
  cancelSubText: { ...typography.body, color: colors.error, fontWeight: '600' },
  linkBtn: { marginTop: 14, paddingVertical: 8 },
  linkBtnText: { ...typography.body, fontWeight: '600' },

  // QR Code
  qrContainer: { alignItems: 'center', marginBottom: 16 },
  qrBorder: {
    padding: 12,
    backgroundColor: '#fff',
    borderRadius: 20,
    borderWidth: 2,
    borderColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 4,
  },
  qrImage: { width: 220, height: 220 },

  // Copy card
  copyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  copyLabel: { ...typography.caption, color: colors.textMuted },
  copyValue: { ...typography.bodySmall, color: colors.text, fontWeight: '500', marginTop: 2 },
  copyBtnSmall: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  copyBtnText: { ...typography.caption, color: colors.primary, fontWeight: '700' },

  // Info
  infoCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 20,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: colors.border,
  },
  infoTitle: { ...typography.h3, color: colors.text, marginBottom: 16 },
  step: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  stepNumberText: { ...typography.bodySmall, color: colors.primary, fontWeight: '800' },
  stepText: { ...typography.body, color: colors.textSecondary, flex: 1 },

  // Coupon
  couponCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  couponLabel: { ...typography.body, color: colors.text, fontWeight: '600', marginBottom: 10 },
  couponInputRow: { flexDirection: 'row', gap: 10 },
  couponInput: {
    flex: 1,
    height: 44,
    backgroundColor: colors.background,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    ...typography.body,
    color: colors.text,
  },
  couponApplyBtn: {
    paddingHorizontal: 20,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  couponApplyBtnDisabled: { opacity: 0.5 },
  couponApplyText: { ...typography.button, color: '#fff', fontSize: 15 },
  couponError: { ...typography.caption, color: colors.error, marginTop: 8 },
  couponApplied: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  couponAppliedText: { ...typography.body, color: colors.success, fontWeight: '700', flex: 1 },
  couponPriceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  couponOldPrice: { ...typography.body, color: colors.textMuted, textDecorationLine: 'line-through' },
  couponNewPrice: { ...typography.h3, fontWeight: '800' },

  // CTA
  cta: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 4,
  },
  ctaText: { ...typography.button, color: '#fff', fontSize: 17 },

  // Waiting
  waitingContainer: { alignItems: 'center', paddingTop: 40 },
  waitingIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  waitingTitle: { ...typography.h2, color: colors.text, textAlign: 'center', marginBottom: 8 },
  waitingSubtitle: { ...typography.body, color: colors.textSecondary, textAlign: 'center', paddingHorizontal: 20, marginBottom: 32 },
  waitingSteps: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 16,
  },
  waitingStep: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  waitingStepText: { ...typography.body, color: colors.text, flex: 1 },
  autoCheckNote: { ...typography.caption, color: colors.textMuted, textAlign: 'center', marginTop: 12 },
});
