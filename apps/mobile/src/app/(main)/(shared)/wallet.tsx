import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Alert, ActivityIndicator, TouchableOpacity, ScrollView, ImageBackground, RefreshControl, FlatList, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePrivy, useLoginWithEmail, useEmbeddedEthereumWallet } from '@privy-io/expo';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../components/Text';
import { Button } from '../../../components/Button';
import { Input } from '../../../components/Input';
import { theme } from '../../../styles/theme';
import { ProfileGate } from '../../../components/ProfileGate';
import { useMyWallet, useLinkWallet, useMyBalance, useMyTransactions } from '../../../hooks/useWallet';
import { TreeTokens } from '../../../components/TreeTokens';

function WalletContent() {
  const { data: myWallet, isLoading: isLoadingWallet, error: walletError } = useMyWallet();
  const { data: balanceData, isLoading: isLoadingBalance, refetch: refetchBalance, isRefetching: isRefetchingBalance } = useMyBalance(!!myWallet);
  const linkWalletMutation = useLinkWallet();
  const { user, isReady, logout } = usePrivy();
  const { wallets: embeddedWallets, create: createWallet } = useEmbeddedEthereumWallet();
  
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'INITIAL' | 'ENTER_EMAIL' | 'ENTER_OTP'>('INITIAL');
  
  const { state, sendCode, loginWithCode } = useLoginWithEmail({
    onError: (err) => {
      Alert.alert("Error", err.message || "Failed to process OTP");
    }
  });

  // Watch for Privy User creation to link the wallet to our backend
  useEffect(() => {
    if (user && !myWallet && !linkWalletMutation.isPending && !linkWalletMutation.isSuccess) {
      const embeddedWalletAddress = (user.linked_accounts?.find(
        (acc: any) => acc.type === 'wallet' && acc.wallet_client_type === 'privy'
      ) as any)?.address;

      if (!embeddedWalletAddress && embeddedWallets.length === 0) {
        // They logged in, but don't have an embedded wallet yet. 
        // This handles cases where they logged in *before* we added `createOnLogin: 'all-users'`
        createWallet().catch(console.error);
        return;
      }

      if (embeddedWalletAddress) {
        linkWalletMutation.mutate({
          walletAddress: embeddedWalletAddress,
          privyUserId: user.id,
          email: email || undefined
        }, {
          onSuccess: () => {
            Alert.alert("Success", "Wallet successfully linked!");
          },
          onError: (err: any) => {
            Alert.alert("Link Error", err?.response?.data?.message || "Failed to link wallet to your profile.");
            // Log them out of Privy if backend link fails so they can retry
            logout();
            setStep('INITIAL');
          }
        });
      }
    }
  }, [user, myWallet, linkWalletMutation.isPending, embeddedWallets]);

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
  } = useMyTransactions(getFilterDates(), !!myWallet);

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

  if (isLoadingWallet || !isReady || linkWalletMutation.isPending) {
    return (
      <View style={styles.centerContent}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text variant="paragraph" style={{ marginTop: theme.spacing.md }}>
          {!isReady 
            ? "Initializing Privy SDK..." 
            : linkWalletMutation.isPending 
              ? "Linking wallet securely..." 
              : "Loading wallet..."}
        </Text>
      </View>
    );
  }

  // If user is logged into Privy but doesn't have a linked backend wallet yet, show loading
  if (user && !myWallet) {
    return (
      <View style={styles.centerContent}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text variant="paragraph" style={{ marginTop: theme.spacing.md }}>
          Creating your secure Web3 wallet...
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
      subtitle = 'BWFT \u2192 USDC';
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
              {amountPrefix}{item.amount} BWFT
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color="#C4C4C4" />
        </View>
      </View>
    );
  };

  // 1. USER ALREADY HAS A WALLET LINKED IN BACKEND
  if (myWallet) {
    const renderHeader = () => (
      <View>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text variant="heading" style={styles.headerTitle}>Wallet</Text>
            <Text variant="paragraph" style={styles.headerSubtitle}>
              Manage your BWFT balance and wallet details.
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
            {isLoadingBalance ? "..." : (balanceData?.balance || "0.00")} BWFT
          </Text>
          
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
        </ImageBackground>

        <View style={styles.infoBoxContainer}>
          <View style={styles.shieldCircle}>
            <Ionicons name="shield-checkmark-outline" size={24} color="#0F47D4" />
          </View>
          <View style={styles.infoTextContainer}>
            <Text variant="paragraph" weight="bold" style={styles.infoTitle}>Self-Custodial & Secure</Text>
            <Text variant="small" style={styles.infoDescription}>
              This is a self-custodial wallet secured by Privy. Your coins are stored directly on the Linea Sepolia blockchain.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#A0A0A0" />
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

  // 2. USER DOES NOT HAVE A WALLET -> SHOW CREATION FLOW
  const handleSendCode = async () => {
    if (!email || !email.includes('@')) {
      Alert.alert("Invalid Email", "Please enter a valid email address.");
      return;
    }
    await sendCode({ email });
    setStep('ENTER_OTP');
  };

  const handleVerifyCode = async () => {
    if (otp.length < 6) {
      Alert.alert("Invalid OTP", "Please enter the 6-digit code.");
      return;
    }
    await loginWithCode({ code: otp, email });
  };

  return (
    <View style={styles.setupContainer}>
      <View style={styles.setupHeader}>
        <Ionicons name="shield-checkmark" size={60} color={theme.colors.primary} />
        <Text variant="heading" style={styles.setupTitle}>Secure Web3 Wallet</Text>
        <Text variant="paragraph" color="textSecondary" style={{ textAlign: 'center' }}>
          We use Privy to create a self-custodial wallet for you. You fully own your coins.
        </Text>
      </View>

      {step === 'INITIAL' && (
        <Button 
          title="Setup Wallet" 
          onPress={() => setStep('ENTER_EMAIL')}
        />
      )}

      {step === 'ENTER_EMAIL' && (
        <View style={styles.formGroup}>
          <Text variant="small" weight="bold" style={{ marginBottom: 8 }}>Enter your Email</Text>
          <Input 
            placeholder="eco@example.com"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <Button 
            title={state.status === 'sending-code' ? "Sending..." : "Send Verification Code"} 
            onPress={handleSendCode} 
            disabled={state.status === 'sending-code'}
            style={{ marginTop: 16 }}
          />
          <TouchableOpacity onPress={() => setStep('INITIAL')} style={styles.backLink}>
            <Text variant="small" color="primary">Cancel</Text>
          </TouchableOpacity>
        </View>
      )}

      {step === 'ENTER_OTP' && (
        <View style={styles.formGroup}>
          <Text variant="small" weight="bold" style={{ marginBottom: 8 }}>Enter 6-Digit Code</Text>
          <Text variant="small" color="textSecondary" style={{ marginBottom: 16 }}>
            Sent to {email}
          </Text>
          <Input 
            placeholder="123456"
            value={otp}
            onChangeText={setOtp}
            keyboardType="numeric"
            maxLength={6}
          />
          <Button 
            title={state.status === 'submitting-code' ? "Verifying..." : "Verify & Create Wallet"} 
            onPress={handleVerifyCode} 
            disabled={state.status === 'submitting-code'}
            style={{ marginTop: 16 }}
          />
          <TouchableOpacity onPress={() => setStep('ENTER_EMAIL')} style={styles.backLink}>
            <Text variant="small" color="primary">Back to Email</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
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
