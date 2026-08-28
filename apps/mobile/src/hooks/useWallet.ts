import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { getMyWallet, linkWallet, getMyBalance, getMyTransactions } from '../api/wallet.api';
import { LinkWalletDto } from '@repo/shared';

export const useMyWallet = () => {
  return useQuery({
    queryKey: ['my-wallet'],
    queryFn: getMyWallet,
    retry: false, // Don't retry so we can quickly catch the 404 if they don't have one
  });
};

export const useLinkWallet = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: LinkWalletDto) => linkWallet(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-wallet'] });
    },
  });
};

export const useMyBalance = (enabled: boolean = true) => {
  return useQuery({
    queryKey: ['my-balance'],
    queryFn: getMyBalance,
    enabled,
    staleTime: 1000 * 60 * 2, // Cache for 2 minutes before allowing background refetch
    refetchOnMount: true, // Always fetch fresh data in background when visiting the wallet tab
  });
};

export const useMyTransactions = (query?: { startDate?: string; endDate?: string }, enabled: boolean = true) => {
  return useInfiniteQuery({
    queryKey: ['my-transactions', query],
    queryFn: ({ pageParam = 1 }: { pageParam: number }) => getMyTransactions({ ...query, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (lastPage: any) => {
      if (!lastPage.meta) return undefined;
      const { page, totalPages } = lastPage.meta;
      if (page < totalPages) return page + 1;
      return undefined;
    },
    enabled,
  });
};
