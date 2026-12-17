import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import type { inferRouterOutputs } from "@trpc/server";
import { createTRPCContext } from "@trpc/tanstack-react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import superjson from "superjson";
import type { AppRouter } from "@propperbrew/api/router";
import { supabase } from "./supabase";

export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext<AppRouter>();
export type RouterOutputs = inferRouterOutputs<AppRouter>;

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000";

export function ApiProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }));
  const [trpcClient] = useState(() =>
    createTRPCClient<AppRouter>({
      links: [
        httpBatchLink({
          url: `${apiUrl}/trpc`,
          transformer: superjson,
          async headers() {
            const { data } = await supabase.auth.getSession();
            const token = data.session?.access_token;
            return token ? { authorization: `Bearer ${token}` } : {};
          },
        }),
      ],
    }),
  );
  // Per-user data changes with who's signed in. Someone else (or nobody) now: drop everything
  // cached, so the last person's basket, journal or notifications never show. The same person
  // again: just refetch (e.g. whether you've upvoted a recipe).
  const userId = useRef<string | null>(null);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const next = session?.user.id ?? null;
      if (event === "SIGNED_OUT" || (event === "SIGNED_IN" && userId.current && userId.current !== next)) queryClient.clear();
      else if (event === "SIGNED_IN") queryClient.invalidateQueries();
      userId.current = next;
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        {children}
      </TRPCProvider>
    </QueryClientProvider>
  );
}
