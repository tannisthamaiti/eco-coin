import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Alert, ActivityIndicator, TouchableOpacity, ScrollView, ImageBackground, RefreshControl, FlatList, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../components/Text';
import { Button } from '../../../components/Button';
import { Input } from '../../../components/Input';
import { theme } from '../../../styles/theme';
import { ProfileGate } from '../../../components/ProfileGate';
import { useMyWallet, useMyBalance, useMyTransactions } from '../../../hooks/useWallet';
import { TreeTokens } from '../../../components/TreeTokens';
import { TokenBenefits } from '../../../components/TokenBenefits';
import { CURRENCY_NAME, formatCurrency } from '../../../constants/currency';

/**
 * The wallet, read from the database rather than the chain.
 *
 * Privy is gone from this screen. It gated everything behind "Setup Wallet",
 * which meant a household that had earned tokens saw a sign-up prompt instead
 * of their balance -- and because rewards are written PENDING and only marked
 * COMPLETED once a mint succeeds, no wallet anywhere in the system meant every
 * credit stayed PENDING and the chain balance read zero. The ledger had the
 * tokens; nothing displayed them.
 *
 * The chain is not removed from the backend -- minting still runs when a wallet
 * exists, and the address card below still appears for anyone who has one. What
 * changed is that the DATABASE is now the source of truth for what a household
 * is shown, so the screen works with or without web3 behind it.
 */
function WalletContent() {
  // Still fetched, but no longer a gate: it only decides whether the on-chain
  // address card is worth showing. A 404 here is a normal state, not an error.
  const { data: myWallet, isLoading: isLoadingWallet } = useMyWallet();
  const { data: balanceData, isLoading: isLoadingBalance, refetch: refetchBalance, isRefetching: isRefetchingBalance } = useMyBalance(true);

  const [typeFilter, setTypeFilter] = useState<'ALL' | 'RECEIVED' | 'SENT' | 'SWAP'>('ALL');
  
  const [isDateModalVisible, setIsDateModalVisible] = useState(false);
  const [tempStartDate, setTempStartDate] = useState('');
  const [tempEndDate, setTempEndDate] = useState('');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  const getFilterDates = () => {
    const filters: any = {};
    if (customStartDate) filters.startDate = new Date(customStartDate).toISOString();
    if (customEndDate) filters.endDate = new Date(customEndDate).toISOString();
    return filters;
  };

  const applyDateFilters = () => {
    setCustomStartDate(tempStartDate);
    setCustomEndDate(tempEndDate);
    setIsDateModalVisible(false);
  };

  const clearDateFilters = () => {
    setTempStartDate('');
    setTempEndDate('');
    setCustomStartDate('');
    setCustomEndDate('');
    setIsDateModalVisible(false);
  };

  const { 
    data: transactionsData, 
    isLoading: isLoadingTransactions, 
    fetchNextPage, 
    hasNextPage, 
    isFetchingNextPage,
    refetch: refetchTransactions,
    isRefetching: isRefetchingTransactions
  } = useMyTransactions(getFilterDates(), true);

  const allTransactions = (transactionsData?.pages.flatMap((page: any) => page.data) || []).filter((tx: any) => {
    if (typeFilter === 'ALL') return true;
    if (typeFilter === 'RECEIVED') return tx.type === 'CREDIT';
    if (typeFilter === 'SENT') return tx.type === 'DEBIT';
    if (typeFilter === 'SWAP') return tx.type === 'SWAP';
    return true;
  });

  const onRefresh = React.useCallback(() => {
    refetchBalance();
    refetchTransactions();
  }, [refetchBalance, refetchTransactions]);

  if (isLoadingWallet && isLoadingBalance) {
    return (
      <View style={styles.centerContent}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text variant="paragraph" style={{ marginTop: theme.spacing.md }}>
          Loading wallet...
        </Text>
      </View>
    );
  }

  const renderTransaction = ({ item }: { item: any }) => {
    const isCredit = item.type === 'CREDIT';
    const isSwap = item.type === 'SWAP';
    
    // Derived UI based on transaction type
    let iconName: keyof typeof Ionicons.glyphMap = 'arrow-down-outline';
    let iconColor = '#10B981';
    let iconBg = '#ECFDF5';
    let title = 'Received';
    let amountColor = '#10B981';
    let amountPrefix = '+';
    let subtitle = `From ${item.createdByAdminId ? 'Admin' : 'System'}`; // Placeholder logic
    
    if (isSwap) {
      iconName = 'swap-horizontal-outline';
      iconColor = '#8B5CF6';
      iconBg = '#F3E8FF';
      title = 'Swap';
      amountColor = '#EF4444';
      amountPrefix = '-';
      subtitle = `${CURRENCY_NAME} \u2192 USDC`;
    } else if (!isCredit) {
      iconName = 'arrow-up-outline';
      iconColor = '#EF4444';
      iconBg = '#FEF2F2';
      title = 'Sent';
      amountColor = '#EF4444';
      amountPrefix = '-';
      subtitle = `To ${item.referenceType || 'System'}`;
    }

    // Format date like: "25 Aug 2026, 10:21 AM"
    const dateObj = new Date(item.createdAt);
    const dateString = dateObj.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const timeString = dateObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    
    

    return (
      <View style={styles.transactionCard}>
        <View style={styles.txLeft}>
          <View style={[styles.iconContainer, { backgroundColor: iconBg }]}>
            <Ionicons name={iconName} size={20} color={iconColor} />
          </View>
          <View>
            <Text variant="small" weight="bold" style={{ color: '#0A1B3F', marginBottom: 2 }}>{title}</Text>
            <Text variant="small" color="textSecondary" style={{ fontSize: 11 }}>{subtitle}</Text>
            <Text variant="small" color="textSecondary" style={{ fontSize: 11, marginTop: 2 }}>
              {`${dateString}, ${timeString}`}
            </Text>
          </View>
        </View>
        <View style={[styles.txRight, { flexDirection: 'row', alignItems: 'center' }]}>
          <View style={{ alignItems: 'flex-end', marginRight: 12 }}>
            <Text variant="small" style={{ fontWeight: '600', color: amountColor, marginBottom: 2 }}>
              {amountPrefix}{formatCurrency(item.amount)}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color="#C4C4C4" />
        </View>
      </View>
    );
  };

  {
    const renderHeader = () => (
      <View>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text variant="heading" style={styles.headerTitle}>Wallet</Text>
            <Text variant="paragraph" style={styles.headerSubtitle}>
              Manage your {CURRENCY_NAME} balance and wallet details.
            </Text>
          </View>
        </View>

        <ImageBackground
          source={require('../../../../assets/expo.icon/Assets/wallet-card-bg.png')}
          style={styles.gradientCard}
          imageStyle={{ borderRadius: 20 }}
        >
          <View style={styles.cardTopRow}>
            <View style={styles.totalBalanceRow}>
              <Text style={styles.totalBalanceText}>Total Balance</Text>
              <TouchableOpacity onPress={() => refetchBalance()} disabled={isRefetchingBalance || isLoadingBalance}>
                <Ionicons 
                  name={isRefetchingBalance || isLoadingBalance ? "sync-outline" : "eye-outline"} 
                  size={16} 
                  color="rgba(255,255,255,0.7)" 
                  style={{ marginLeft: 8 }} 
                />
              </TouchableOpacity>
            </View>
          </View>

          <Text style={styles.cardBalance}>
            {isLoadingBalance ? "..." : (balanceData?.balance ?? "0")}
          </Text>
          <Text style={styles.cardCurrency}>{CURRENCY_NAME}</Text>

          {/* The address card only when there IS an address. Previously this
              screen refused to render at all without one. */}
          {myWallet?.address ? (
            <>
              <View style={styles.cardDivider} />
              <Text style={styles.walletAddressLabel}>Wallet Address</Text>
              <View style={styles.addressPill}>
                <Text style={styles.addressText} numberOfLines={1} ellipsizeMode="middle">
                  {myWallet.address}
                </Text>
                <TouchableOpacity onPress={() => { /* TODO: copy to clipboard */ }}>
                  <Ionicons name="copy-outline" size={16} color="rgba(255,255,255,0.8)" />
                </TouchableOpacity>
              </View>
            </>
          ) : null}
        </ImageBackground>

        <View style={styles.infoBoxContainer}>
          <View style={styles.shieldCircle}>
            <Ionicons name="server-outline" size={24} color="#0F47D4" />
          </View>
          <View style={styles.infoTextContainer}>
            <Text variant="paragraph" weight="bold" style={styles.infoTitle}>Your record with us</Text>
            <Text variant="small" style={styles.infoDescription}>
              {/* Says where the number comes from. A household reading a
                  balance deserves to know whether it is a promise or a record,
                  and this one is a record of what officers have approved. */}
              Every unit of {CURRENCY_NAME} below was approved by an officer and is recorded against your account.
              {balanceData?.pendingOnChain
                ? ` ${balanceData.pendingOnChain} not yet written to the blockchain — this does not affect what you have earned.`
                : ''}
            </Text>
          </View>
        </View>

        {/* One token per tree, above the ledger.
            The balance answers "how much"; this answers "which trees still
            count, which lapsed, and which are gone" -- and only the second
            tells a household whether to go and photograph something. */}
        <View style={styles.transactionsHeader}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <Text variant="heading" style={{ fontSize: 20 }}>My trees</Text>
          </View>
          <TreeTokens />
        </View>

        {/* What those trees are worth this month. Placed directly under the
            counts, because the first question after "how many" is "and what
            does that get me". */}
        <View style={styles.transactionsHeader}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <Text variant="heading" style={{ fontSize: 20 }}>What they give you</Text>
          </View>
          <TokenBenefits />
        </View>

        <View style={styles.transactionsHeader}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <Text variant="heading" style={{ fontSize: 20 }}>Transactions</Text>
          </View>
          
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={styles.filterBar}>
              {(['ALL', 'RECEIVED', 'SENT', 'SWAP'] as const).map(filter => (
                <TouchableOpacity
                  key={filter}
                  style={[styles.filterChip, typeFilter === filter && styles.filterChipActive]}
                  onPress={() => setTypeFilter(filter)}
                >
                  <Text 
                    variant="small" 
                    style={[styles.filterText, typeFilter === filter && styles.filterTextActive]}
                  >
                    {filter === 'ALL' ? 'All' : filter.charAt(0) + filter.slice(1).toLowerCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity 
              style={[styles.dateFilterIconBtn, (customStartDate || customEndDate) && { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary }]} 
              onPress={() => {
                setTempStartDate(customStartDate);
                setTempEndDate(customEndDate);
                setIsDateModalVisible(true);
              }}
            >
              <Ionicons 
                name="options-outline" 
                size={20} 
                color={(customStartDate || customEndDate) ? '#fff' : theme.colors.textSecondary} 
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );

    return (
      <View style={{ flex: 1 }}>
        <FlatList
          data={allTransactions}
          keyExtractor={(item: any, index: number) => item?.id ? String(item.id) : String(index)}
          renderItem={renderTransaction}
          contentContainerStyle={styles.scrollContent}
          ListHeaderComponent={renderHeader}
          onEndReached={() => {
            if (hasNextPage && !isFetchingNextPage) fetchNextPage();
          }}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={
            isLoadingTransactions ? (
              <ActivityIndicator color={theme.colors.primary} style={{ marginTop: 24 }} />
            ) : (
              <View style={styles.emptyContainer}>
                <Ionicons name="receipt-outline" size={48} color={theme.colors.textSecondary} />
                <Text variant="small" color="textSecondary" style={{ marginTop: 12 }}>
                  No transactions found
                </Text>
              </View>
            )
          }
          ListFooterComponent={
            isFetchingNextPage ? (
              <ActivityIndicator color={theme.colors.primary} style={{ marginVertical: 16 }} />
            ) : null
          }
          refreshControl={
            <RefreshControl 
              refreshing={isRefetchingBalance || isRefetchingTransactions} 
              onRefresh={onRefresh} 
              tintColor={theme.colors.primary}
            />
          }
        />
        
        <Modal
          visible={isDateModalVisible}
          animationType="slide"
          transparent={true}
          onRequestClose={() => setIsDateModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                <Text variant="heading" style={{ fontSize: 18 }}>Filter by Date</Text>
                <TouchableOpacity onPress={() => setIsDateModalVisible(false)}>
                  <Ionicons name="close" size={24} color={theme.colors.textSecondary} />
                </TouchableOpacity>
              </View>
              
              <View style={{ marginBottom: 16 }}>
                <Input
                  label="Start Date (YYYY-MM-DD)"
                  placeholder="e.g. 2026-08-01"
                  value={tempStartDate}
                  onChangeText={setTempStartDate}
                />
              </View>
              
              <View style={{ marginBottom: 24 }}>
                <Input
                  label="End Date (YYYY-MM-DD)"
                  placeholder="e.g. 2026-08-31"
                  value={tempEndDate}
                  onChangeText={setTempEndDate}
                />
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Button 
                  title="Clear" 
                  variant="outline" 
                  onPress={clearDateFilters} 
                  style={{ flex: 1, marginRight: 8 }} 
                />
                <Button 
                  title="Apply" 
                  onPress={applyDateFilters} 
                  style={{ flex: 1, marginLeft: 8 }} 
                />
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }
}

export default function WalletScreen() {
  return (
    <ProfileGate>
      <SafeAreaView style={styles.container}>
        <WalletContent />
      </SafeAreaView>
    </ProfileGate>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    padding: theme.spacing.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: theme.spacing.xl,
  },
  headerTitle: {
    fontSize: 28,
    color: '#0A1A3B',
    marginBottom: 4,
  },
  headerSubtitle: {
    color: theme.colors.textSecondary,
    lineHeight: 20,
  },
  bellIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  bellDot: {
    position: 'absolute',
    top: 10,
    right: 12,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.primary,
    borderWidth: 1.5,
    borderColor: '#F3F4F6',
  },
  gradientCard: {
    borderRadius: 20,
    padding: 24,
    shadowColor: '#0F47D4',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 8,
    marginBottom: theme.spacing.xl,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  totalBalanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  totalBalanceText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 14,
    fontWeight: '500',
  },
  arrowCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardBalance: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: 'bold',
  },
  // The name sits under the figure rather than beside it. "10 Rainbow
  // Currency" on one 34px line wraps on a narrow phone and breaks the card;
  // this also puts the emphasis where it belongs, on the amount.
  cardCurrency: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0.4,
    marginTop: 2,
    marginBottom: 12,
  },
  fiatPill: {
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  fiatText: {
    color: '#E0E7FF',
    fontSize: 12,
    fontWeight: '600',
  },
  cardDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.15)',
    marginVertical: 20,
  },
  walletAddressLabel: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 12,
    marginBottom: 8,
  },
  addressPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0,0,0,0.2)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  addressText: {
    color: '#E0E7FF',
    fontFamily: 'monospace',
    fontSize: 13,
    flex: 1,
    marginRight: 16,
  },
  infoBoxContainer: {
    flexDirection: 'row',
    backgroundColor: '#F7F9FC',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EAF0F6',
  },
  shieldCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#E6EDFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  infoTextContainer: {
    flex: 1,
    marginRight: 8,
  },
  infoTitle: {
    color: '#0A1A3B',
    marginBottom: 4,
  },
  infoDescription: {
    color: '#6B7280',
    lineHeight: 18,
  },
  setupContainer: {
    flex: 1,
    padding: theme.spacing.xl,
    justifyContent: 'center',
  },
  setupHeader: {
    alignItems: 'center',
    marginBottom: 40,
  },
  setupTitle: {
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  formGroup: {
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.lg,
    borderRadius: theme.borderRadius.lg,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  backLink: {
    alignItems: 'center',
    marginTop: theme.spacing.md,
    padding: theme.spacing.sm,
  },
  transactionsHeader: {
    marginTop: theme.spacing.xl,
    marginBottom: theme.spacing.md,
  },
  filterBar: {
    flexDirection: 'row',
  },
  dateFilterIconBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#FAFAFC',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 100,
    backgroundColor: theme.colors.surface,
    marginRight: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterText: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  filterTextActive: {
    color: '#fff',
  },
  transactionCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  txLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  txRight: {
    alignItems: 'flex-end',
  },
  emptyContainer: {
    paddingTop: 40,
    alignItems: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: theme.spacing.xl,
    paddingBottom: theme.spacing.xxl,
  }
});
